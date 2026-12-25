/**
 * A Bluetooth link from this page to a printer, joined to the tab's Iroh
 * endpoint (ADR 0032 D3; KAN-435, KAN-436).
 *
 * The radio is driven here, in TypeScript, and every segment goes to the
 * `BleLink` that muon-link-web's `MuonEndpoint.addLink` returns, so QUIC runs
 * over the link with the page's own key (Iroh_BLE `docs/INTEGRATION.md` §3):
 *
 *   TX notification        -> link.onSegment
 *   link.nextSegment()     -> write RX, in order, once each
 *   every second, until HELLO completes: link.retryHandshake()
 *
 * Once the link is up, `endpoint.connect(printerId)` reaches the printer over
 * it: muon-link-web adds a connected link to the printer's address. This is a
 * port of the parts of Iroh_BLE's `blelink-web.js` that muon-link-web's link
 * object supports.
 */
import Vue, { shallowRef } from 'vue'
import { onEndpointReplacing, relaySessionUp, relaySessionUpSince } from '@/services/muon-cloud/endpoint-hooks'
import { ConnectTiming } from './timing'
import { GattGaveUp, noteHungUp, overGatt } from './gatt'
import { noteLinkUp } from './opening'
import { bluetoothStep, bluetoothTimed } from './trace'
import { dropBluetoothHold, holdBluetooth, releaseBluetoothHold, saidTaken } from './nearby'
import { letGoAfterStops } from '@/services/control/after-stops'
import {
  decodeInfo,
  gattDroppedMessage,
  MUON_BLE_INFO,
  MUON_BLE_RX,
  MUON_BLE_SERVICE,
  MUON_BLE_TX,
  shortName,
  takeConnection,
  type BleDevice,
  type BleInfo,
  type GattCharacteristic
} from './webBluetooth'

/** The largest segment this page writes to a printer, whatever INFO says. */
export const MAX_WRITE_SEGMENT = 244

/**
 * The segment size to join a link with: the printer's INFO value, capped at
 * {@link MAX_WRITE_SEGMENT}. `0` (the printer did not say) stays `undefined`, so
 * the endpoint keeps its own default.
 */
export function cappedSegment (infoSegment: number): number | undefined {
  if (!infoSegment) return undefined
  return Math.min(infoSegment, MAX_WRITE_SEGMENT)
}

/** muon-link-web's `BleLink`, as far as this driver uses it. */
export interface WasmBleLink {
  onSegment (segment: Uint8Array): void;
  nextSegment (): Promise<Uint8Array | undefined>;
  connected (): Promise<string>;
  retryHandshake (): boolean;
  isClosed (): boolean;
  close (): void;
  onDisconnected (): void;
}

/** An endpoint that takes Bluetooth links: muon-link-web from muon-link#31 on. */
export interface BleCapableEndpoint {
  addLink (role: 'central', maxSegment?: number): WasmBleLink;
  /**
   * Keeps the connection to `printerId` on Bluetooth while a link is up,
   * instead of moving it to the relay (D-080; muon-link-web from muon-link#128
   * on). Absent on an older muon-link-web, where the radio stays a standby.
   */
  pinBluetooth? (printerId: string, pinned: boolean): void;
  /**
   * Chooses the route to `printerId` (Jack's path rule, KAN-1913): `ble`,
   * `lan` or `cloud` is the only route the session uses, on the page and on
   * the printer; `auto` ranks Wi-Fi/LAN, then Muon3D, then Bluetooth.
   * muon-link-web from muon-link#135 on; `pinBluetooth` before it.
   */
  chooseRoute? (printerId: string, route: 'auto' | 'ble' | 'lan' | 'cloud'): void;
  /** True once the chosen route had no path when iroh last selected one (muon-link#135 on). */
  routeUnavailable? (printerId: string): boolean;
}

/**
 * Pins or unpins `id` on `endpoint`, where its muon-link-web can. Never throws. Unpinning need not wait for a running
 * stop that keeps the radio: the stop's own post names Bluetooth as its route (`postOnce`, stop-ways.ts).
 */
function pinOn (endpoint: BleCapableEndpoint | undefined, id: string, pinned: boolean) {
  try {
    if (endpoint?.chooseRoute) endpoint.chooseRoute(id, pinned ? 'ble' : 'auto')
    else endpoint?.pinBluetooth?.(id, pinned)
  } catch { /* an older or closed endpoint: the default path ranking stays */ }
}

export function takesBleLinks (endpoint: unknown): endpoint is BleCapableEndpoint {
  return typeof (endpoint as { addLink?: unknown } | null)?.addLink === 'function'
}

export interface BleLinkHandle {
  /** The printer's EndpointId, as `HELLO` and `INFO` both claimed it. */
  printerId: string;
  info: BleInfo;
  /** Send a link-level heartbeat while QUIC runs elsewhere. */
  ping (): void;
  /** Hangs up: `BYE`, then the GATT connection. Safe to call more than once. */
  disconnect (): Promise<void>;
  /** Resolves once the GATT connection is gone, whoever ended it. */
  closed: Promise<void>;
  /** True until `closed` resolves. */
  isOpen (): boolean;
  /** When a segment last crossed the radio, either way (ms since the epoch; 0 for never). */
  lastTrafficAt (): number;
  /** When the printer last sent a segment (ms since the epoch; 0 for never): writes alone do not show a live path. */
  lastHeardAt? (): number;
  /** How many bytes the radio has taken from this page since the link came up. */
  bytesOut? (): number;
  /** Once closed: the printer said goodbye before the radio went. */
  saidGoodbye? (): boolean;
}

export interface OpenLinkOptions {
  connectTimeoutMs?: number;
  helloTimeoutMs?: number;
  /** For tests: the pause before a second try at a printer that hung up before `HELLO`. */
  takenRetryMs?: number;
  log?: (line: string) => void;
}

/** The most setting up the radio connection takes, every try counted: gatt.ts gives up before this. */
const CONNECT_TIMEOUT_MS = 45_000
/** Iroh_BLE's own driver gives `HELLO` 10 s. */
const HELLO_TIMEOUT_MS = 10_000
const HELLO_RETRY_MS = 1_000
/** How long an orderly hang-up gets to write `BYE` before the radio drops. */
const DRAIN_MS = 2_000
/** Failed writes in a row after which the link is given up. */
const MAX_WRITE_FAILURES = 16
/** The printer by its short name, as its Bluetooth name gives it; for a message. */
const calledBy = (device: BleDevice): string => shortName(device.name) ?? 'the printer'

/**
 * The printer hung up between its `INFO` and its `HELLO`, twice (KAN-12957). It serves one device at a time: it lets a
 * second one connect and read `INFO`, and hangs up on the first thing it writes (Iroh_BLE's compatibility mode; KAN-6090
 * is several at once). A weak radio can look the same, so only a printer whose advertisement said it is taken (`said`,
 * where the browser passes those on) is called taken; else that is named as what it may be.
 */
export class BluetoothHungUp extends Error {
  readonly kind = 'bluetooth-hung-up'
  readonly said: boolean
  constructor (printer: string, said: boolean) {
    super(said
      ? `Another device is connected to ${printer} over Bluetooth, and only one can be at a time. Disconnect it there, then try again.`
      : `The Bluetooth connection to ${printer} dropped. Another device may be connected to it, and only one can be at a time. Check that, then try again.`)
    this.name = 'BluetoothHungUp'
    this.said = said
  }
}

export const bluetoothHungUp = (error: unknown): error is BluetoothHungUp => (error as { kind?: unknown } | null)?.kind === 'bluetooth-hung-up'

/**
 * The printer is near and its radio answers, but its program does not finish the handshake (KAN-12957): it is still
 * starting, as after a restart or an update. Distance has nothing to do with it.
 */
export class PrinterNotReady extends Error {
  readonly kind = 'bluetooth-not-ready'
  /** What went wrong, for the log. */
  readonly detail: string
  constructor (printer: string, detail: string) {
    super(`${printer === 'the printer' ? 'The printer' : printer} is near, but it isn't answering yet. It may still be starting. Wait a minute, then try again.`)
    this.name = 'PrinterNotReady'
    this.detail = detail
  }
}

export const printerNotReady = (error: unknown): error is PrinterNotReady => (error as { kind?: unknown } | null)?.kind === 'bluetooth-not-ready'

/** The printer hung up between its `INFO` and its `HELLO`: taken, or a weak radio. The next try tells the two apart. */
class DroppedBeforeHello extends Error {
  constructor () { super('The printer went away while connecting.') }
}

/**
 * The pause before asking again after that. This computer's own last connection may still hold the place: Windows keeps
 * it about 3.3 s after the page lets go (btmon on Boxwood, 5 Nov 2026; gatt.ts).
 */
export const TAKEN_RETRY_MS = 3_500

/** One link per device: two would share its GATT connection and every TX notification. */
const owners = new WeakMap<BleDevice, BleLinkHandle | 'opening'>()

function withTimeout<T> (p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out`)), ms)
    p.then(
      v => { clearTimeout(t); resolve(v) },
      e => { clearTimeout(t); reject(e) }
    )
  })
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** A plain `Uint8Array` over an `ArrayBuffer`, as the DOM typings want it spelled. */
const source = (bytes: Uint8Array) => bytes as unknown as BufferSource

async function write (rx: GattCharacteristic, segment: Uint8Array, withResponse: boolean) {
  if (!withResponse && typeof rx.writeValueWithoutResponse === 'function') {
    await rx.writeValueWithoutResponse(source(segment))
  } else if (typeof rx.writeValueWithResponse === 'function') {
    await rx.writeValueWithResponse(source(segment))
  } else {
    throw new Error('RX takes no writes')
  }
}

/**
 * Connects to `device` over GATT and brings up a link on `endpoint`. Needs
 * no click once the page has the device. Rejects if the printer does not
 * answer, or if its `INFO` and `HELLO` name different printers.
 */
export async function openBleLink (
  endpoint: BleCapableEndpoint,
  device: BleDevice,
  options: OpenLinkOptions = {}
): Promise<BleLinkHandle> {
  try {
    return await openLinkOnce(endpoint, device, options)
  } catch (error) {
    if (!(error instanceof DroppedBeforeHello)) throw error
    options.log?.('bluetooth: the printer hung up before HELLO; asking once more')
    bluetoothStep('it hung up before the handshake', `asking once more in ${(options.takenRetryMs ?? TAKEN_RETRY_MS) / 1000} s`)
    await sleep(options.takenRetryMs ?? TAKEN_RETRY_MS)
    try {
      return await openLinkOnce(endpoint, device, options)
    } catch (again) {
      throw again instanceof DroppedBeforeHello ? new BluetoothHungUp(calledBy(device), saidTaken(device)) : again
    }
  }
}

async function openLinkOnce (
  endpoint: BleCapableEndpoint,
  device: BleDevice,
  options: OpenLinkOptions
): Promise<BleLinkHandle> {
  const log = options.log ?? (() => {})
  const gatt = device.gatt
  if (!gatt) throw new Error('The printer offered no GATT connection.')
  const current = owners.get(device)
  if (current === 'opening' || (current && current.isOpen())) {
    throw new Error('This page is already connected to that printer over Bluetooth.')
  }
  owners.set(device, 'opening')
  takeConnection(device)
  const timing = ConnectTiming.opening(device)

  let link: WasmBleLink | null = null
  let tx: GattCharacteristic | null = null
  let radioUp = true
  /** This page hung up: the drop that follows is not the printer's doing. */
  let hungUp = false
  let wrote = false
  let met = false
  /** The printer read out its `INFO`: it is near, and on. */
  let near = false
  /** It said `BYE` before the radio went: it chose to hang up, and that is not how it turns a second device away. */
  let farewell = false
  const early: Uint8Array[] = []
  let resolveClosed: () => void = () => {}
  const closed = new Promise<void>(resolve => { resolveClosed = resolve })
  let resolveDrained: () => void = () => {}
  const drained = new Promise<void>(resolve => { resolveDrained = resolve })

  let lastTraffic = 0
  let out = 0
  let lastHeard = 0
  const onNotification = (event: Event) => {
    if (!radioUp) return
    const value = (event.target as GattCharacteristic).value
    if (!value) return
    lastTraffic = lastHeard = Date.now()
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    if (link) link.onSegment(bytes)
    else early.push(bytes.slice())
  }

  const onGone = () => {
    if (!radioUp) return
    radioUp = false
    device.removeEventListener('gattserverdisconnected', onGone)
    tx?.removeEventListener('characteristicvaluechanged', onNotification)
    farewell = link?.isClosed() === true
    link?.onDisconnected()
    if (owners.get(device) === handle || owners.get(device) === 'opening') owners.delete(device)
    log('bluetooth: GATT disconnected')
    bluetoothStep('radio connection ended', hungUp ? 'by this page' : farewell ? 'by the printer, which said so' : 'by the printer or the radio')
    resolveClosed()
  }

  const dropGatt = () => {
    if (!radioUp) return
    hungUp = true
    noteHungUp(device)
    try {
      gatt.disconnect()
    } catch { /* already gone */ }
    // Some platforms fire no gattserverdisconnected for a local disconnect().
    onGone()
  }

  let disconnecting: Promise<void> | null = null
  const handle: BleLinkHandle = {
    printerId: '',
    ping () {},
    info: null as unknown as BleInfo,
    disconnect () {
      disconnecting ??= (async () => {
        if (!radioUp) return
        link?.close()
        await Promise.race([drained, sleep(DRAIN_MS)])
        dropGatt()
      })()
      return disconnecting
    },
    closed,
    isOpen: () => radioUp,
    lastTrafficAt: () => lastTraffic,
    lastHeardAt: () => lastHeard,
    bytesOut: () => out,
    saidGoodbye: () => farewell && !hungUp
  }

  // Each try looks everything up again on its own connection; a drop during it fails only that try (onGone is not armed yet).
  let abandoned = false
  let listening: GattCharacteristic | null = null
  const setUpWithRetries = () => overGatt({
    device,
    timing,
    name: shortName(device.name),
    stopped: () => abandoned,
    undo: () => {
      listening?.removeEventListener('characteristicvaluechanged', onNotification)
      listening = null
      early.splice(0)
    },
    use: async (server, step) => {
      const service = await step('its service', server.getPrimaryService(MUON_BLE_SERVICE))
      // One at a time: some platforms refuse concurrent GATT operations.
      const infoChar = await step('who it is, looked up', service.getCharacteristic(MUON_BLE_INFO))
      const rxChar = await step('the way to it', service.getCharacteristic(MUON_BLE_RX))
      const txChar = await step('the way back', service.getCharacteristic(MUON_BLE_TX))
      const value = await step('who it is, read', infoChar.readValue())
      const decoded = decodeInfo(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
      if (!decoded) throw new Error('The printer answered with an INFO value this page does not understand.')
      // Listen before subscribing, so no notification is missed.
      listening = txChar
      txChar.addEventListener('characteristicvaluechanged', onNotification)
      if (typeof txChar.startNotifications === 'function') await step('listening to it', txChar.startNotifications())
      return { info: decoded, rx: rxChar, tx: txChar }
    }
  }).catch(error => { throw error instanceof GattGaveUp ? new Error(gattDroppedMessage(device.name)) : error })

  try {
    const { info, rx, tx: txChar } = await withTimeout(setUpWithRetries(), options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS, 'Connecting over Bluetooth')
      .catch(error => { abandoned = true; throw error })
    tx = txChar
    near = true
    device.addEventListener('gattserverdisconnected', onGone)
    if (gatt.connected === false) onGone()
    if (!radioUp) throw new Error('The printer went away while connecting.')

    // Web Bluetooth cannot read the MTU: the printer's INFO value is what counts,
    // up to a cap. A printer with a 517-byte ATT MTU says 512, and BlueZ on the
    // M1 silently drops 512-byte Write Commands (D-Bus capture, 20 Oct 2026: 14
    // WriteValue calls for 45 ATT writes; only the short segments arrived), so a
    // QUIC Initial never completes. 244 fits one link-layer PDU (244 + 3 ATT +
    // 4 L2CAP = 251) and was the first size to complete a handshake on hardware.
    const l = endpoint.addLink('central', cappedSegment(info.maxSegment))
    link = l
    for (const segment of early.splice(0)) l.onSegment(segment)

    const canWithoutResponse = typeof rx.writeValueWithoutResponse === 'function' &&
      rx.properties?.writeWithoutResponse !== false
    let withResponse = !canWithoutResponse
    // The bundled BleLink exposes no ping method. blelink-proto v1 (segment.rs,
    // control.rs) defines a single control segment with BEGIN and END, a
    // five-byte payload, type PING and a little-endian u32 nonce.
    let seq = 0
    let writing = false
    let pingWrite: Promise<void> | null = null
    handle.ping = () => {
      if (writing || pingWrite || !radioUp || disconnecting || l.isClosed()) return
      const frame = new Uint8Array([0x70, seq++, 5, 0, 2, 0, 0, 0, 0])
      new DataView(frame.buffer).setUint32(5, Date.now(), true)
      pingWrite = write(rx, frame, withResponse)
        .then(() => { lastTraffic = Date.now() })
        .catch(() => { if (gatt.connected === false) onGone() })
        .finally(() => { pingWrite = null })
    }
    ;(async () => {
      let failures = 0
      for (;;) {
        const segment = await l.nextSegment()
        if (segment === undefined) break
        if (pingWrite) await pingWrite
        if (!radioUp) continue
        // Don't interleave a control message with a fragmented datagram.
        writing = true
        wrote = true
        try {
          await write(rx, segment, withResponse)
          lastTraffic = Date.now()
          out += segment.length
          failures = 0
        } catch (error) {
          // Never re-send: a failed write may still have arrived. QUIC recovers.
          failures += 1
          if ((error as { name?: string })?.name === 'NotSupportedError' && info.writeWithResponse) withResponse = true
          log(`bluetooth: RX write failed (${failures}): ${(error as Error)?.message ?? error}`)
          if (gatt.connected === false) onGone()
          else if (failures >= MAX_WRITE_FAILURES) l.onDisconnected()
        } finally {
          if (segment.length >= 2) seq = segment[1] + 1
          writing = segment.length >= 2 && (segment[0] & 0x10) === 0
        }
      }
      resolveDrained()
      dropGatt()
    })().catch(error => {
      log(`bluetooth: write loop failed: ${(error as Error)?.message ?? error}`)
      resolveDrained()
      l.onDisconnected()
      dropGatt()
    })

    const retry = setInterval(() => { l.retryHandshake() }, HELLO_RETRY_MS)
    let printerId: string
    try {
      l.retryHandshake()
      printerId = await bluetoothTimed('handshake on the radio', withTimeout(l.connected(), options.helloTimeoutMs ?? HELLO_TIMEOUT_MS, 'The Bluetooth handshake'))
    } finally {
      clearInterval(retry)
    }
    met = true
    if (printerId.toLowerCase() !== info.endpointId) {
      throw new Error("The printer's INFO and HELLO name different printers.")
    }
    handle.printerId = info.endpointId
    handle.info = info
    timing?.linked(handle)
    owners.set(device, handle)
    log(`bluetooth: link up to ${printerId.slice(0, 10)}`)
    return handle
  } catch (error) {
    // The printer's own hang-up with no BYE, before this page gave up: what a second device meets.
    const turnedAway = near && !met && wrote && !radioUp && !hungUp && !farewell
    const notReady = near && !met && (radioUp || farewell || link?.isClosed() === true)
    if (link?.isClosed()) {
      // The link closed itself (a BYE from the printer): let its BYE go out.
      await Promise.race([drained, sleep(DRAIN_MS)])
    }
    link?.onDisconnected()
    // dropGatt frees the device for another attempt.
    dropGatt()
    if (turnedAway) throw new DroppedBeforeHello()
    throw notReady ? new PrinterNotReady(calledBy(device), (error as Error)?.message ?? String(error)) : error
  }
}

/**
 * Printers the person asked to open over Bluetooth, by EndpointId: the
 * device to link, and the link once it is up. `iroh.ts` reads this when it
 * dials a printer, so a printer with no Wi-Fi opens over the radio and one
 * that is online keeps its one Bluetooth slot free.
 */
const routes = new Map<string, { device: BleDevice, link: BleLinkHandle | null, pinnedOn?: BleCapableEndpoint }>()

/** Links whose endpoint is being replaced: their closing is not a drop of their printer's route (#370). */
const replacedLinks = new WeakSet<object>()
onEndpointReplacing(() => {
  closeBackgroundBluetooth()
  for (const route of routes.values()) if (route.link) replacedLinks.add(route.link)
})

/**
 * What is true of each printer's Bluetooth route, reactive so a badge can
 * follow it (KAN-1396). `wantsBluetoothFor` is only the person's choice; this
 * is what happened: whether the radio link is up, and why not if the open
 * went on through Muon3D without it.
 */
const routeState = Vue.observable({
  up: {} as Record<string, boolean>,
  carrying: {} as Record<string, boolean>,
  opening: {} as Record<string, boolean>,
  fellBack: {} as Record<string, string>,
  dropped: {} as Record<string, string>
})

function forgetRouteState (id: string) {
  Vue.delete(routeState.up, id)
  Vue.delete(routeState.carrying, id)
  Vue.delete(routeState.opening, id)
  Vue.delete(routeState.fellBack, id)
  Vue.delete(routeState.dropped, id)
  // Lost under a hold that is over: it allows nothing under the next one.
  lostLinks.delete(id)
}

/** How recent the printer's last packet over the radio must be for the session to count as carried by it (KAN-2531). */
export const CARRYING_WINDOW_MS = 8_000
const CARRYING_TICK_MS = 1_000

/**
 * How long a chosen Bluetooth link may carry nothing before it counts as
 * dropped (KAN-1913 review). A live path carries QUIC's keep-alive every 5 s,
 * so an idle session never trips this. The link can stay "connected" while
 * carrying nothing: on the bench (12 Nov) Chrome unsubscribed from the TX
 * notifications about 580 s into a session with the radio still up, and iroh
 * then moved the session to the relay under a "Via Bluetooth" label. So this
 * reads the bytes, not the radio.
 */
export const SILENT_DROP_MS = 15_000

/** When each held Bluetooth route last dropped, so "Bluetooth is back" can be told apart from before. */
const droppedAt = new Map<string, number>()

/** True while the session to `printerId` really travels over Bluetooth: the one truth for every label. */
export function bluetoothCarrying (printerId: string): boolean {
  const id = printerId.toLowerCase()
  return routeState.carrying[id] === true && radioState.heard[id] === true && !routeState.dropped[id]
}

/**
 * Whether the printer itself has spoken over the radio since the link came up
 * (KAN-2531). The handshake crosses the radio whatever route the session ends
 * up on, and the page writes to a link whatever the printer answers on, so
 * neither says the session is on Bluetooth: only the printer sending QUIC
 * packets over the radio does. `bluetoothCarrying` needs this, so "Via
 * Bluetooth" is never shown before the real path is Bluetooth.
 */
const radioState = Vue.observable({ heard: {} as Record<string, boolean> })

/** How long after the link comes up the printer may stay silent on it before the session is called "not on Bluetooth". */
export const NOT_ON_BLUETOOTH_MS = 10_000

export const NOT_ON_BLUETOOTH_REASON = 'The printer answered over the cloud, not over Bluetooth. Connect over Bluetooth again to retry.'

/**
 * Watches `link` for the printer's own packets after it came up. Sets
 * `radioState.heard` once they arrive and clears it when they stop; if none
 * arrive within {@link NOT_ON_BLUETOOTH_MS} the session is on another path
 * (the relay answered), and that is said, not switched to quietly.
 */
function watchRadioPath (id: string, link: BleLinkHandle) {
  const upAt = Date.now()
  Vue.set(radioState.heard, id, false)
  const tick = setInterval(() => {
    if (routes.get(id)?.link !== link || !link.isOpen()) {
      clearInterval(tick)
      Vue.set(radioState.heard, id, false)
      return
    }
    const heardAt = link.lastHeardAt?.() ?? link.lastTrafficAt()
    const heard = heardAt > upAt && Date.now() - heardAt < CARRYING_WINDOW_MS
    if (radioState.heard[id] !== heard) {
      Vue.set(radioState.heard, id, heard)
      if (bluetoothCarrying(id)) ConnectTiming.confirmRadio(id)
    }
    if (heard) {
      if (routeState.fellBack[id] === NOT_ON_BLUETOOTH_REASON) Vue.delete(routeState.fellBack, id)
    } else if (heardAt <= upAt && Date.now() - upAt > NOT_ON_BLUETOOTH_MS && !routeState.fellBack[id]) {
      Vue.set(routeState.fellBack, id, NOT_ON_BLUETOOTH_REASON)
    }
  }, CARRYING_TICK_MS)
}

/** True while this page is bringing a Bluetooth link to `printerId` up: the wait after Connect over Bluetooth. */
export function bluetoothOpening (printerId: string): boolean {
  return routeState.opening[printerId.toLowerCase()] === true
}

/** True while a Bluetooth link to `printerId` is up, carrying or on standby behind the relay. */
export function bluetoothLinkUp (printerId: string): boolean {
  return routeState.up[printerId.toLowerCase()] === true
}

/** True while this page holds, or is bringing up, a Bluetooth link to any printer: leaving the page would end it. */
export function anyBluetoothLink (): boolean {
  return [routeState.up, routeState.opening].some(printers => Object.values(printers).includes(true))
}

/**
 * Whether what the page asks of `printerId` goes over the radio, as soon as that is decided: Bluetooth was chosen, its link is
 * up, and nothing says that another way answered. `bluetoothCarrying` is the proof, and comes up to a second later: on Jack's
 * laptop the page had asked for everything by then, 382 kB of settings among it, and the printer's state waited 7 s behind
 * them (KAN-13765, 24 Dec 2026). What is asked must be small from the first question on.
 */
export function overTheRadio (printerId: string): boolean {
  return bluetoothCarrying(printerId) ||
    (wantsBluetoothFor(printerId) && bluetoothLinkUp(printerId) && !bluetoothFellBack(printerId) && !bluetoothDropped(printerId))
}

/** Route label for a printer reached through a managed session (KAN-1566, KAN-7832, SPEC 21.12). */
export type RemoteRouteLabel =
  | 'Via Bluetooth'
  | 'Over the cloud'
  | 'Bluetooth dropped'
  | 'Not connected'
  | 'Bluetooth not connected'
  | 'Bluetooth, waiting for the printer…'
  | 'Over the cloud, Bluetooth not answering'

/**
 * How the open printer is reached when it came through Muon3D's session: the
 * one label for every place that names the route (title, rail, reconnect
 * screen, menus), from the same truth as the Bluetooth badge (KAN-1566, SPEC 21.12).
 */
export function remoteRouteLabel (printerId: string | null | undefined): RemoteRouteLabel {
  if (!printerId) return 'Not connected'
  // Radio truth (KAN-2531, SPEC 21.12): "Via Bluetooth" only while the printer is heard over the radio.
  if (bluetoothCarrying(printerId)) return 'Via Bluetooth'
  // SPEC 21.12 rule 2 vs 3: a drop with no other route up says "Bluetooth dropped"; only a relay answer after the drop falls to rule 3.
  if (bluetoothDropped(printerId)) return relaySessionUpSince(printerId, bluetoothDroppedAt(printerId)) ? 'Over the cloud' : 'Bluetooth dropped'
  if (!wantsBluetoothFor(printerId)) return relaySessionUp(printerId) ? 'Over the cloud' : 'Not connected'
  // Bluetooth is the held route (KAN-7832, D-080), but the held choice is not the carrier: when the relay really answers
  // (the fall-back note is set) the session is on Muon3D, and that is said. Otherwise nothing carries yet, and it is Bluetooth's.
  if (bluetoothFellBack(printerId)) return 'Over the cloud, Bluetooth not answering'
  return bluetoothLinkUp(printerId) ? 'Bluetooth, waiting for the printer…' : 'Bluetooth not connected'
}

/** The route's icon name, from the same truth as its label: Bluetooth while it carries, dropped with no relay up, or is held with nothing else carrying, else the cloud (KAN-7833, SPEC 21.12). */
export function remoteRouteIcon (printerId: string | null | undefined): 'bluetooth' | 'cloud' {
  if (!printerId) return 'cloud'
  if (bluetoothCarrying(printerId)) return 'bluetooth'
  if (bluetoothDropped(printerId)) return relaySessionUpSince(printerId, bluetoothDroppedAt(printerId)) ? 'cloud' : 'bluetooth'
  return wantsBluetoothFor(printerId) && !bluetoothFellBack(printerId) ? 'bluetooth' : 'cloud'
}

/** Which transport a managed session is on: 'ble' while Bluetooth carries or is held with nothing else carrying, else 'cloud'. One truth for every surface. */
export function remoteRouteKind (printerId: string | null | undefined): 'ble' | 'cloud' {
  return remoteRouteIcon(printerId) === 'bluetooth' ? 'ble' : 'cloud'
}

/** Why the open went on through Muon3D though Bluetooth was chosen, or null. */
export function bluetoothFellBack (printerId: string): string | null {
  return routeState.fellBack[printerId.toLowerCase()] ?? null
}

/** The Bluetooth link failed, and the open goes on through Muon3D: say so (KAN-1396). */
export function noteBluetoothFellBack (printerId: string, reason: string) {
  const id = printerId.toLowerCase()
  if (!routes.has(id)) return
  Vue.set(routeState.fellBack, id, reason)
  Vue.set(routeState.up, id, false)
}

/**
 * Why the chosen Bluetooth route dropped during the session, or null. The
 * session does not move to another route on its own (KAN-1913): the person
 * reconnects or chooses another.
 */
export function bluetoothDropped (printerId: string): string | null {
  return routeState.dropped[printerId.toLowerCase()] ?? null
}

/** The printers that ended their link themselves, and said so: they restart, or have given the place to another device. */
const saidGoodbye = new Set<string>()

/** Whether the printer itself hung up: it is not called back at once, as that place may be somebody else's by now. */
export const printerHungUp = (printerId: string): boolean => saidGoodbye.has(printerId.toLowerCase())

/** The printers whose link ended under this page, until there is one again. */
const lostLinks = new Set<string>()

/**
 * Whether the link to `printerId` was lost, which is what may be made again with no press (KAN-13413). One that stayed up and
 * carried nothing is not: this page hung it up, and that is said with the choices, with nothing dialled until the person asks.
 */
export const bluetoothLinkLost = (printerId: string): boolean => lostLinks.has(printerId.toLowerCase())

/** Only a deliberate retry clears the held route's drop. */
export function reconnectBluetooth (printerId: string) {
  Vue.delete(routeState.dropped, printerId.toLowerCase())
}

/** The chosen Bluetooth route dropped: say so, and let the person choose (KAN-1913). */
export function noteBluetoothDropped (printerId: string, reason: string) {
  const id = printerId.toLowerCase()
  if (!routes.has(id)) return
  if (!routeState.dropped[id]) droppedAt.set(id, Date.now())
  Vue.set(routeState.dropped, id, reason)
  // The link is gone: Control stops claiming the printer is reachable over Bluetooth (KAN-5974).
  const device = routes.get(id)?.device
  if (device) dropBluetoothHold(device)
}

/**
 * Forgets that `printerId`'s Bluetooth route dropped (the person went to another printer, so its sheet
 * and its automatic retries end). The choice of Bluetooth for it stays; only the drop is cleared.
 */
export function clearBluetoothDropped (printerId: string) {
  const id = printerId.toLowerCase()
  Vue.delete(routeState.dropped, id)
  droppedAt.delete(id)
  lostLinks.delete(id)
}

/** When the held Bluetooth route to `printerId` last dropped (ms since the epoch), or 0. */
export function bluetoothDroppedAt (printerId: string): number {
  return droppedAt.get(printerId.toLowerCase()) ?? 0
}

/** Every printer whose chosen Bluetooth route has dropped: the sheet outlives the open printer. */
export function droppedBluetoothPrinters (): string[] {
  return Object.keys(routeState.dropped)
}

/** The bytes the radio has taken for `printerId` on the link that is up, or null with none. */
export function bluetoothBytesOut (printerId: string): number | null {
  const link = routes.get(printerId.toLowerCase())?.link
  return link?.isOpen() ? link.bytesOut?.() ?? null : null
}

/** The device the person chose for `printerId`, or null. */
export function bluetoothDeviceFor (printerId: string): BleDevice | null {
  return routes.get(printerId.toLowerCase())?.device ?? null
}

function routeUnavailableOn (endpoint: BleCapableEndpoint | undefined, id: string): boolean {
  try {
    return endpoint?.routeUnavailable?.(id) === true
  } catch {
    return false
  }
}

export function useBluetoothFor (printerId: string, device: BleDevice) {
  const id = printerId.toLowerCase()
  const existing = routes.get(id)
  if (existing?.device === device) return
  existing?.link?.disconnect()
  // A new device for the same printer keeps the person's choice, and its pin.
  routes.set(id, { device, link: null, pinnedOn: existing?.pinnedOn })
  forgetRouteState(id)
}

/** True once the person asked to open `printerId` over Bluetooth and has not stopped. */
export function wantsBluetoothFor (printerId: string): boolean {
  return routes.has(printerId.toLowerCase())
}

/**
 * Hangs up the live link to `printerId` and keeps the person's Bluetooth
 * choice, so the next open or a retry brings the link up again.
 */
export function releaseBluetoothLink (printerId: string): Promise<void> {
  if (backgroundBluetoothFor(printerId)) return closeBackgroundBluetooth()
  const route = routes.get(printerId.toLowerCase())
  if (!route?.link) return Promise.resolve()
  const hangingUp = route.link.disconnect().catch(() => {})
  route.link = null
  // Not connected any more, but reconnectable for a while: nearby, not "connected" (KAN-5974).
  releaseBluetoothHold(route.device)
  Vue.set(routeState.up, printerId.toLowerCase(), false)
  Vue.set(routeState.carrying, printerId.toLowerCase(), false)
  return hangingUp
}

// KAN-10442: the page can move to LAN or cloud while the same printer's
// radio link continues exchanging PING/PONG independently of QUIC.
const HEARTBEAT_MS = 5000
// Observe ownership changes without making the radio handle itself reactive.
const background = shallowRef<BleLinkHandle | null>(null)

export function backgroundBluetoothFor (printerId: string): boolean {
  return background.value?.printerId === printerId.toLowerCase() && background.value.isOpen()
}

export function closeBackgroundBluetooth (except?: string): Promise<void> {
  if (!background.value || background.value.printerId === except?.toLowerCase()) return Promise.resolve()
  const link = background.value
  background.value = null
  return link.disconnect().catch(() => {})
}

/** Remove the route choice and pin without disconnecting a healthy link. */
export function leaveBluetoothRoute (printerId: string) {
  const id = printerId.toLowerCase()
  const route = routes.get(id)
  if (!route) return
  const link = route.link
  if (!link?.isOpen() || bluetoothDropped(id) || bluetoothFellBack(id)) {
    stopUsingBluetoothFor(id)
    return
  }
  closeBackgroundBluetooth()
  background.value = link
  pinOn(route.pinnedOn, id, false)
  routes.delete(id)
  forgetRouteState(id)
  const since = Date.now()
  const heartbeat = setInterval(() => {
    if (background.value !== link) return
    const heard = link.lastHeardAt?.() ?? 0
    if (Date.now() - Math.max(since, heard) > SILENT_DROP_MS) closeBackgroundBluetooth()
    else link.ping()
  }, HEARTBEAT_MS)
  link.closed.then(() => {
    clearInterval(heartbeat)
    if (background.value === link) background.value = null
    if (routes.get(id)?.device !== route.device) dropBluetoothHold(route.device)
  })
}

/** A hang-up still to come, by device, of a link whose choice went off: the next link on that device waits for it. */
const leaving = new Map<BleDevice, Promise<unknown>>()

export function stopUsingBluetoothFor (printerId: string) {
  const id = printerId.toLowerCase()
  const route = routes.get(id)
  const behind = backgroundBluetoothFor(id) ? background.value : null
  // The choice is off at once, so nothing connects again meanwhile. Only the radio's close waits for a running stop.
  pinOn(route?.pinnedOn, id, false)
  routes.delete(id)
  forgetRouteState(id)
  const old = route?.link
  const gone = letGoAfterStops(() => {
    if (behind && background.value === behind) closeBackgroundBluetooth()
    if (!route) return
    // Chosen again meanwhile, on the same device: the old link still goes, and the device stays held for the newer choice.
    if (routes.get(id)?.device !== route.device) dropBluetoothHold(route.device)
    return old?.disconnect()
  }).catch(error => { console.error('The Bluetooth link could not be closed', error) })
  if (route && old) {
    leaving.set(route.device, gone)
    gone.finally(() => { if (leaving.get(route.device) === gone) leaving.delete(route.device) })
  }
}

/**
 * The live link to `printerId`, opened on `endpoint` if the person asked for
 * Bluetooth and it is not up yet. `null` when they did not, or the endpoint
 * takes no Bluetooth links.
 */
export async function bluetoothRouteFor (endpoint: unknown, printerId: string, options?: OpenLinkOptions): Promise<BleLinkHandle | null> {
  const route = routes.get(printerId.toLowerCase())
  if (!route || !takesBleLinks(endpoint)) return null
  const id = printerId.toLowerCase()
  if (backgroundBluetoothFor(id)) await closeBackgroundBluetooth()
  // The person chose Bluetooth: keep the session on the radio while it is up,
  // not only as a fallback behind the relay (D-080, Jack 5 Nov 2026).
  if (route.pinnedOn !== endpoint) {
    // A link joined to another endpoint (the tab rebinds one for an explicit
    // Bluetooth connect, KAN-2531) goes with it: hang it up, and bring a new
    // one up on this endpoint.
    if (route.pinnedOn && route.link) {
      const old = route.link
      route.link = null
      await old.disconnect().catch(() => {})
    }
    pinOn(route.pinnedOn, id, false)
    pinOn(endpoint, id, true)
    route.pinnedOn = endpoint
  }
  if (route.link?.isOpen()) return route.link
  const before = leaving.get(route.device)
  if (before) await before
  Vue.set(routeState.opening, id, true)
  let link: BleLinkHandle
  try {
    link = route.link = await openBleLink(endpoint, route.device, options)
  } catch (error) {
    dropBluetoothHold(route.device)
    throw error
  } finally {
    Vue.set(routeState.opening, id, false)
  }
  if (link.printerId !== id) {
    await link.disconnect()
    route.link = null
    throw new Error('The printer nearby is not the one asked for.')
  }
  // Held from here until the link drops (KAN-5974): a connected printer stops advertising, and the Printers page
  // must still say it can be reconnected, with no chooser.
  holdBluetooth(route.device, { endpointId: id })
  saidGoodbye.delete(id)
  lostLinks.delete(id)
  const gone = noteLinkUp(id, () => link.lastHeardAt?.() ?? 0)
  link.closed.then(gone)
  Vue.set(routeState.up, id, true)
  Vue.delete(routeState.fellBack, id)
  Vue.delete(routeState.dropped, id)
  Vue.set(routeState.carrying, id, true)
  const openedAt = Date.now()
  watchRadioPath(id, link)
  const tick = setInterval(() => {
    if (routes.get(id)?.link !== link) return
    const heard = link.lastHeardAt?.() ?? link.lastTrafficAt()
    // Quiet after the printer spoke over the radio is a dead path behind a live radio. A printer that
    // never spoke on it was never on Bluetooth: that is `fellBack` (watchRadioPath), said once, not a drop.
    const silent = link.isOpen() && heard > openedAt && Date.now() - heard > SILENT_DROP_MS
    const carrying = link.isOpen() && !silent
    if (routeState.carrying[id] !== carrying) Vue.set(routeState.carrying, id, carrying)
    if (routeState.dropped[id]) return
    if (routeUnavailableOn(routes.get(id)?.pinnedOn, id)) {
      noteBluetoothDropped(id, 'Bluetooth has no path to the printer.')
    } else if (silent) {
      // A dead path behind a live radio: say so, and hang up, so the session
      // ends here instead of going on quietly through the relay.
      noteBluetoothDropped(id, `Nothing came over Bluetooth for ${SILENT_DROP_MS / 1000} seconds.`)
      link.disconnect().catch(() => {})
    }
  }, CARRYING_TICK_MS)
  // The printer or the radio ending the link ends the claim, whoever hung up.
  link.closed.then(() => {
    clearInterval(tick)
    const route = routes.get(id)
    if (route?.link === link) {
      Vue.set(routeState.up, id, false)
      Vue.set(routeState.carrying, id, false)
      // A link closed because the tab replaced its endpoint (an explicit Bluetooth
      // connect for another printer, KAN-2531) was not dropped by the radio or the
      // printer: it is simply gone, and the next open brings a new one up.
      if (replacedLinks.has(link)) {
        route.link = null
      } else if (!routeState.dropped[id]) {
        if (link.saidGoodbye?.()) saidGoodbye.add(id)
        lostLinks.add(id)
        noteBluetoothDropped(id, 'The Bluetooth link dropped.')
      }
    }
  })
  return link
}
