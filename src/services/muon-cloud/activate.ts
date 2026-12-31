/**
 * Switching Fluidd between printers: a local one over the LAN, or a cloud one
 * over Iroh.
 *
 * A cloud printer reuses Fluidd's own machinery end to end. Axios is routed
 * through the Iroh transport, `appInit` loads the printer's own database (its
 * dashboard layout lives there), and the socket client adopts a WebSocket that
 * runs through the gateway. Nothing above that layer knows the difference.
 */
import Vue from 'vue'
import store from '@/store'
import { spokenName } from '@/services/control/real-name'
import { setupHolds } from '@/services/muon-setup/connection'
import { saidNotSetUp } from '@/services/muon-setup/waiting'
import { appInit } from '@/init'
import type { InstanceConfig } from '@/store/config/types'
import { cancelNearbyRetry, slugForInstance } from '@/services/printer-pages'
import { localSession } from './local-session'
import { noteAnotherThere, noteSeen } from '@/services/control/connection-proof'
import { stopRunning } from '@/services/control/stop-running'
import { STOP_STILL_SENT, letGoAfterStops, stopsOver } from '@/services/control/after-stops'
import { browserEndpoint, IrohPrinter } from './iroh'
import { cloudRouteOpen } from './endpoint-hooks'
import { deferred } from './deferred-open'
import { Globals } from '@/globals'
import { bindHttpClientToPrinterTransport } from '@/services/managed-session/httpTransportBinding'
import { type PrinterTransport } from '@/services/managed-transport'
import { borrowCloudPrinter, cloudState, dropCloudConnection, requestAccess, printerName, reachablePrinters, setActiveCloudPrinter } from './state'
import { MANAGED_API_URL, MANAGED_SOCKET_URL, WT_API_URL, WT_SOCKET_URL } from './origin'
import { type AutoMove, chooseRouteMode, noteRelayLost, noteUserOpen } from './route-choice'
import { policyRefusal, PrinterAccessRefused, requestRefused } from '@/services/managed-transport/refusal'
import { discoverPrinters, isOwnHotspot, lookingAgain, pageReach } from './discovery'
import { compareIdentity, mismatchLine, verifyLocalIdentity, wantedIds } from './identity-check'
import { forgetAddress, rememberAddresses } from './known-addresses'
import { connectedByAddress, rememberByAddress } from './direct-address-state'
import { followGrantedRole, forgetGrantedRole, grantedRoleFor, type FollowedRights } from '@/services/muon-ble/granted-role'
import { carriedByBluetooth } from '@/services/muon-ble/carried'
import { bluetoothDropped, bluetoothLinkUp, closeBackgroundBluetooth, leaveBluetoothRoute, reconnectBluetooth, releaseBluetoothLink, stopUsingBluetoothFor, useBluetoothFor, wantsBluetoothFor } from '@/services/muon-ble/link'
import { askFirstState } from '@/services/muon-ble/first-state'
import { openingFailed, openUntilShown, settled, whileHeard } from '@/services/muon-ble/opening'
import { askOwnName } from '@/services/muon-ble/own-name'
import { bluetoothStep, bluetoothTimed, errorWords } from '@/services/muon-ble/trace'
import { permittedPrinterFor } from '@/services/muon-ble/nearby'
import { pairableRefusal, type PairableRefusal } from '@/services/muon-ble/refusal'
import { deviceOffline, offlineLine } from '@/services/connection/network'
import { onApprovalWatch, type ApprovalWatch } from './approval'
import { isBackOnOpen, noteBackOnOpen, noteOpenStarted } from '@/services/printer-pages/generation'
import { holdLanSession, plainBarred } from './wt-route'
import { hostName, plainKey } from './plain-choice'
import { lnaSupported } from './ways-in'
import { LEVEL_PROTECTED } from '@/store/protection/types'

export { MANAGED_API_URL, MANAGED_SOCKET_URL }

const state = Vue.observable({
  switching: null as string | null,
  /** `activationState.error`, which is written there and never here. */
  errorLine: null as string | null,
  /**
   * The words of `error` while they are not to be shown: an open nobody asked for that failed on a printer not set up
   * yet, whose card says so. For the places that draw the line only: what opens or asks again reads `error`.
   */
  quietError: null as string | null,
  /**
   * The printer that refused this browser's key over Bluetooth as a stranger
   * (KAN-1253). Set only by that refusal, never by the console, so the offer
   * to pair this browser appears for nothing else.
   */
  pairing: null as string | null,
  /** The printer let this browser's connection in and has not said yet what it may do there (KAN-12957). */
  checking: null as string | null,
  /** The wait for the printer's owner to accept this browser (I-170), when the printer is holding it. */
  approval: null as ApprovalWatch | null,
  /** The printer that wait is for, so Try again dials the same one. */
  approvalFor: null as string | null,
  /** The printer that opens only once the person has chosen it in the browser's Bluetooth list again (KAN-13413). */
  choose: null as string | null,
  /**
   * The printer that answered at an address was not the one asked for (KAN-9809): who was wanted, who answered, where.
   * Set only by that check; the next open clears it.
   */
  mismatch: null as null | { wanted: string, foundId: string, foundName: string | null, host: string }
})

/**
 * Every write of `error` takes `quietError` off, the same words again included: the mark is for the one line written just
 * before it. Defined over the observed object, as Vue's own setter drops a write of an equal value.
 */
export const activationState = Object.defineProperty(state, 'error', {
  enumerable: true,
  get: () => state.errorLine,
  set: (line: string | null) => {
    state.errorLine = line
    state.quietError = null
  }
}) as typeof state & { error: string | null }

let panelCodePairingOverride: boolean | null = null

/** For tests and the e2e fakes: forces the pairing switch on or off. `null` goes back to the build's own setting. */
export function setPanelCodePairing (on: boolean | null) {
  panelCodePairingOverride = on
}

/**
 * THE SWITCH for pairing this browser by the printer's panel code (KAN-1374).
 *
 * It decides whether Control offers pairing at all: both the always-there
 * "Pair this browser" item in a printer's options menu and on its page menu,
 * and the offer made after a printer refuses this browser over Bluetooth.
 * Off, none of those appear and the "coming soon" line is shown instead.
 *
 * On by default: the printer side (the pairing code, I-170) is live
 * (muon-link #126, in MuonOS f50aa4b9, with the panel proxying /muon-link/pairing).
 * Build with VUE_MUON_PANEL_CODE_PAIRING=0 to turn it off again. Read at call
 * time so a test can set it (setPanelCodePairing).
 */
export function panelCodePairing (): boolean {
  if (panelCodePairingOverride !== null) return panelCodePairingOverride
  return import.meta.env.VUE_MUON_PANEL_CODE_PAIRING !== '0'
}

export const PAIRING_COMING_SOON = "Pairing from the printer is coming soon. For now, this printer can't be added from here."

const LOCKED_HELP = 'Ask its owner to share it with you, or enter the code shown on the printer.'

const NOT_PAIRED_REASONS: Record<PairableRefusal, string> = {
  unknown: "This printer is locked, so it won't let Control in over Bluetooth.",
  expired: "This browser's access expired, so the printer won't let Control in over Bluetooth.",
  revoked: "This browser was removed from the printer, so it won't let Control in over Bluetooth."
}

/** What Control says when the printer will not let this browser in over Bluetooth, by reason. */
export function notPairedMessage (refusal: PairableRefusal): string {
  return `${NOT_PAIRED_REASONS[refusal]} ${panelCodePairing() ? LOCKED_HELP : PAIRING_COMING_SOON}`
}

let current: { printerId: string, transport: PrinterTransport, release: () => void } | null = null
/**
 * What the printer open over Bluetooth lets this browser do, followed while its session lasts (KAN-12957). An account's
 * own printer has its role from the console; the printer is asked only while no account of this person's holds it.
 */
const rights: Record<string, () => void> = {}

function endRights (printerId: string) {
  rights[printerId]?.()
  delete rights[printerId]
  forgetGrantedRole(printerId)
}

function followRights (printerId: string, transport: PrinterTransport) {
  endRights(printerId)
  let followed: FollowedRights | null = null
  const watcher = new Vue()
  const held = () => cloudState.printers.some(p => p.id === printerId)
  // The account's list can arrive, or lose the printer, while the session is open.
  watcher.$watch(held, now => {
    if (now) {
      followed?.stop()
      followed = null
    } else {
      followed = followGrantedRole(printerId, path => transport.fetch(path), { admitted: () => carriedByBluetooth(printerId) })
    }
  }, { immediate: true })
  // The level as the open session hears it: the printer tells every connected page when it changes.
  const level = () => cloudState.activePrinterId === printerId ? store.state.protection?.status?.level ?? null : null
  watcher.$watch(level, now => { if (now !== null) followed?.ask(now === LEVEL_PROTECTED) })
  const end = () => {
    watcher.$destroy()
    followed?.stop()
    followed = null
  }
  rights[printerId] = end
  return {
    ask: () => { if (!grantedRoleFor(printerId)) followed?.ask() },
    /** Ends this one, and never what a later open of the same printer started. */
    end: () => { if (rights[printerId] === end) endRights(printerId) }
  }
}

/** Set while the printer open is a WebTransport one (KAN-9628): how to open it again. */
let webTransportOpen: { printerId: string, reopen: () => Promise<boolean> } | null = null
let generation = 0

/**
 * A switch that a later one replaced before it finished. Its caller must not
 * go on to "the printer Fluidd is on", which is another printer by then (or
 * still the one before): on 14 Oct a superseded switch to Boxwood returned as
 * if it had worked, and the page went to Walnut's address.
 */
export class SwitchSuperseded extends Error {
  constructor () {
    super('Another printer was opened meanwhile')
    this.name = 'SwitchSuperseded'
  }
}

/**
 * How long a switch waits for the one before it to finish loading. A load
 * that stalls (an Iroh read has no time limit) must not hold up every later
 * switch until the page is reloaded.
 */
export const LOAD_WAIT_MS = 10_000

let loading: Promise<unknown> = Promise.resolve()

/**
 * Loads printers into the store one at a time. Each switch resets the store
 * and loads its printer (`appInit`), and two interleaved left one printer's
 * address over the other's data. Only the loading waits its turn: a switch
 * still asking the console for a grant, or checking that this page can reach
 * a printer, holds up nobody. A switch replaced while it waited never loads.
 */
async function oneAtATime<T> (mine: number, work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    loading.catch(() => {}),
    new Promise(resolve => { timer = setTimeout(resolve, LOAD_WAIT_MS) })
  ])
  clearTimeout(timer)
  if (mine !== generation) throw new SwitchSuperseded()
  const run = work()
  loading = run.catch(() => {})
  return run
}

/** An open that goes nowhere yet forgets the last local printer, unless its WebTransport session is still held. */
function forgetLocalUnlessHeld () {
  if (!(webTransportOpen && localSession.instance?.apiUrl === WT_API_URL)) localSession.instance = null
}

async function releaseCurrent (nextPrinterId?: string) {
  const closing = closeBackgroundBluetooth(nextPrinterId)
  if (!current) return closing
  const previous = current
  current = null
  // The WebTransport printer is let go of here and nowhere earlier: until then it is the one a stop is for.
  if (webTransportOpen && localSession.instance?.apiUrl === WT_API_URL) localSession.instance = null
  webTransportOpen = null
  holdLanSession(null)
  Vue.$socket?.releaseTransportSocket(true)
  previous.release()
  previous.transport.close()
  if (previous.printerId !== nextPrinterId) {
    endRights(previous.printerId)
    const hangingUp = releaseBluetoothLink(previous.printerId)
    stopUsingBluetoothFor(previous.printerId)
    await hangingUp
  }
  await closing
}

/**
 * How long opening a printer through Muon3D may take, from asking the console
 * for a grant to the printer's socket, including up to `LOAD_WAIT_MS` behind
 * another printer's load. An Iroh read has no time limit of its own, so a
 * printer whose link to the relay keeps dropping held the page on "Opening"
 * for good: Boxwood on 27 Oct, on weak Wi-Fi while it downloaded an update,
 * lost the relay about once a minute.
 */
export const REMOTE_OPEN_TIMEOUT_MS = 30_000

/**
 * The same over Bluetooth, where the radio connection may have to be made more than once (muon-ble/gatt.ts). Below the
 * minute after which the row that opened it gives up.
 */
export const BLUETOOTH_OPEN_TIMEOUT_MS = 50_000

/** Opening a printer through Muon3D took longer than `REMOTE_OPEN_TIMEOUT_MS`. */
export class RemoteOpenTimeout extends Error {
  constructor (name: string, viaBluetooth = false, letIn = false) {
    super(letIn
      ? `${name} is connected over Bluetooth, but hasn't answered within ${BLUETOOTH_OPEN_TIMEOUT_MS / 1000} seconds. ` +
        'It may still be starting: wait a minute, then try again.'
      : viaBluetooth
        ? `${name} didn't open over Bluetooth within ${BLUETOOTH_OPEN_TIMEOUT_MS / 1000} seconds. ` +
          'Keep this computer near the printer and check that it\'s on, then try again.'
        : `${name} didn't open over the cloud within ${REMOTE_OPEN_TIMEOUT_MS / 1000} seconds. ` +
          'The printer or its connection may be slow or offline: check that it\'s on and online, then try again.')
    this.name = 'RemoteOpenTimeout'
  }
}

/** The person cancelled an open in flight: it finds itself replaced at its next step and the page is left as it was. */
export function cancelActivation () {
  const cancelled = activationState.switching
  ++generation
  noteBackOnOpen(false)
  activationState.switching = null
  activationState.checking = null
  // Nothing goes on asking a printer the person has turned away from.
  if (cancelled) endRights(cancelled)
}

/**
 * A printer this browser holds but no account does (an Open printer opened over Bluetooth, KAN-5972) has no Muon3D
 * route: after a refresh nothing holds its Bluetooth device any more, and asking the console for it said "no such
 * printer". Its device is the one the browser remembers permission for (getDevices), so hold it again, with no
 * chooser. With none, say so in words, never the console's refusal.
 */
async function holdRememberedBluetooth (printerId: string) {
  let device: Awaited<ReturnType<typeof permittedPrinterFor>> = null
  try {
    if (cloudState.printers.some(p => p.id === printerId) || wantsBluetoothFor(printerId)) return
    if (!reachablePrinters().some(p => p.id === printerId)) return
    device = await permittedPrinterFor(printerId).catch(() => null)
  } catch {
    // Not a printer held only over Bluetooth, as far as anything here can tell: open it as before.
    return
  }
  if (!device) {
    // A person saw this after a reload on 24 Dec 2026: it told them to use "Look nearby", which was nowhere, and "Try
    // again" could not open the browser's list, so it never helped (KAN-13413). It opens it now, and the words name it.
    activationState.choose = printerId
    const short = printerName(printerId).split(/\s*·\s*/)[0]
    throw settled(new Error(`A page that has just loaded can't go back to ${short} over Bluetooth by itself. Press "Try again" and choose ${short} in the browser's list.`))
  }
  chooseRouteMode(printerId, 'auto')
  useBluetoothFor(printerId, device.device)
}

/** A managed session is keyed to the requested printer. Reject a contradictory id
 * if it also reports one in server.info. Auto needs a usable Moonraker answer. */
async function checkInfo (response: Response, printerId: string) {
  if (!response.ok) throw new Error('Printer did not accept server.info')
  const { result, error } = await response.json()
  if (error || typeof result?.klippy_state !== 'string' ||
      ('endpoint_id' in result && compareIdentity(result, [printerId]).verdict !== 'match')) throw new Error('Unexpected server.info answer')
}

/** A failed dial gets another try. For a person opening a printer, a refusal
 * still counts as an answer so that the page can show the reason. */
async function answersOver (transport: PrinterTransport, over: () => boolean, automaticId?: string): Promise<void> {
  const ask = async () => {
    try {
      return await transport.fetch('/server/info')
    } catch (error) {
      if (automaticId || (!requestRefused(error) && !policyRefusal(error))) throw error
    }
  }
  const response = await ask().catch(error => {
    if (over() || requestRefused(error) || policyRefusal(error)) throw error
    return ask()
  })
  if (automaticId && response) await checkInfo(response, automaticId)
}

/** The shared transport would just ask the pinned radio. Keep this dial
 * private, on the endpoint the console registered, with no rebind or unpin. */
async function dialRelayTrial (printerId: string, relayUrl: string, over: () => boolean) {
  const endpoint = await browserEndpoint(relayUrl)
  if (over()) throw new SwitchSuperseded()
  const session = await endpoint.connect(printerId, 'cloud')
  // Older bindings can ignore the explicit route and answer on Bluetooth.
  const ready = () => 'currentPath' in session && typeof session.currentPath === 'function' &&
    session.currentPath() === 'cloud' && compareIdentity({ endpoint_id: session.printerId() }, [printerId]).verdict === 'match'
  return { ready, transport: new IrohPrinter(session, { radio: false }) }
}

/**
 * Points Fluidd at a cloud printer. Rejects with `SwitchSuperseded` when
 * another printer is opened before this one is on. `answerFirst`: it is the
 * open printer only once it has answered; until then its page can say why it
 * is not open yet, and offer another way in (KAN-13413). `mayTakeOver`: asked
 * at the last moment, before the printer that is open is let go of.
 */
export async function activateCloudPrinter (printerId: string, o: { answerFirst?: boolean, mayTakeOver?: () => boolean, move?: AutoMove, fromRadio?: boolean } = {}) {
  const mine = ++generation
  const superseded = () => mine !== generation || !!o.move?.signal.aborted
  noteUserOpen(printerId)
  deferred.opening = { id: printerId, name: printerName(printerId) }
  // Where the answer comes first, the local printer that is open keeps its session until then.
  if (!o.answerFirst && !o.move) forgetLocalUnlessHeld()
  activationState.switching = printerId
  activationState.error = null
  activationState.pairing = null
  activationState.choose = null
  activationState.checking = null
  if (!o.move) endRights(printerId)
  activationState.approval?.cancel()
  activationState.approval = null
  activationState.mismatch = null
  onApprovalWatch(watch => {
    if (superseded()) return
    activationState.approval = watch
    activationState.approvalFor = printerId
  })
  // Set inside `open`, so typed here rather than narrowed to null.
  let transport = null as PrinterTransport | null
  let trial: Awaited<ReturnType<typeof dialRelayTrial>> | undefined
  let mineRights: ReturnType<typeof followRights> | null = null
  const open = async () => {
    try {
      if (!o.move) await holdRememberedBluetooth(printerId)
      if (o.fromRadio) {
        if (!cloudRouteOpen(printerId)) throw new SwitchSuperseded()
        const grant = await requestAccess(printerId)
        if (superseded() || !o.mayTakeOver?.()) throw new SwitchSuperseded()
        if (!bluetoothDropped(printerId)) {
          if (grant.printer_id !== printerId || !grant.relay_url ||
              grant.relay_url !== cloudState.config?.relay_url) throw new Error('Unexpected relay grant')
          const dialled = await dialRelayTrial(printerId, grant.relay_url, superseded)
          // An uncancellable dial can resolve after the activation's finally.
          if (superseded()) {
            dialled.transport.close()
            throw new SwitchSuperseded()
          }
          trial = dialled
          if (!trial.ready()) throw new Error('Unverified relay')
          await checkInfo(await trial.transport.fetch('/server/info', { signal: o.move?.signal }), printerId)
        }
      }
      const overBluetooth = !o.fromRadio && wantsBluetoothFor(printerId)
      /** A step of an open over Bluetooth, for whoever reads the trace. */
      const step = <T>(what: string, work: Promise<T>): Promise<T> => overBluetooth ? bluetoothTimed(what, work) : work
      const heardOnly = <T>(work: Promise<T>): Promise<T> => overBluetooth ? whileHeard(printerId, work, o.move?.signal) : work
      // The printer Fluidd is on stays usable while the grant comes.
      const candidate = transport = o.fromRadio ? null : await borrowCloudPrinter(printerId)
      if (superseded() || (o.move && !o.mayTakeOver?.())) throw new SwitchSuperseded()
      // Over Bluetooth, the printer decides on the first request whether it
      // knows this key. Asking here, ahead of the page's own load, lets that
      // refusal arrive as itself.
      if (candidate && overBluetooth) {
        // A printer that has just started keeps this waiting until it knows whether it is open (KAN-12957).
        activationState.checking = printerId
        const response = await step('its first answer', heardOnly(candidate.fetch('/server/info')))
        if (o.move) await checkInfo(response, printerId)
        if (superseded()) throw new SwitchSuperseded()
        activationState.checking = null
        askFirstState(printerId, path => candidate.fetch(path))
        // Before the page has an address: that carries the name.
        await askOwnName(printerId, path => candidate.fetch(path)).catch(() => {})
        // KAN-4309: an Open printer admitted this browser as an Operator guest. The page doesn't wait for the printer to
        // say so: its controls say they are checking, and open by themselves.
        if (superseded()) throw new SwitchSuperseded()
        if (!o.move) mineRights = followRights(printerId, candidate)
      } else if (candidate && o.answerFirst) {
        await answersOver(candidate, superseded, o.move ? printerId : undefined)
      }
      if (superseded()) throw new SwitchSuperseded()
      await oneAtATime(mine, async () => {
        // The answer can take long: the person may have gone back, or something may have started on the open printer.
        if (superseded() || (o.mayTakeOver && !o.mayTakeOver())) throw new SwitchSuperseded()
        // What is taken down below may be what a stop is going out over.
        if (stopRunning()) {
          if (!await stopsOver(() => !superseded())) throw superseded() ? new SwitchSuperseded() : settled(new Error(STOP_STILL_SENT))
          if (o.mayTakeOver && !o.mayTakeOver()) throw new SwitchSuperseded()
        }
        if (o.fromRadio) {
          if (trial ? !trial.ready() : !bluetoothDropped(printerId)) throw new Error('Relay not proven')
          if (!cloudRouteOpen(printerId) || stopRunning() || superseded() || !o.mayTakeOver?.()) throw new SwitchSuperseded()
        }
        if (o.move) {
          o.move.taken = true
          if (o.fromRadio) {
            leaveBluetoothRoute(printerId)
            dropCloudConnection(printerId)
          }
          endRights(printerId)
          if (candidate && overBluetooth) mineRights = followRights(printerId, candidate)
        }
        const reconnect = current?.printerId === printerId && !webTransportOpen
        if (o.answerFirst || o.move) forgetLocalUnlessHeld()
        Vue.$socket?.releaseTransportSocket(true)
        await releaseCurrent(printerId)
        if (superseded()) throw new SwitchSuperseded()
        const borrowed = transport = candidate ?? await borrowCloudPrinter(printerId)
        if (superseded()) throw new SwitchSuperseded()
        const release = bindHttpClientToPrinterTransport(Vue.$httpClient, borrowed)
        current = { printerId, transport: borrowed, release }
        setActiveCloudPrinter(printerId)

        const instance: InstanceConfig = {
          name: printerName(printerId),
          apiUrl: MANAGED_API_URL,
          socketUrl: MANAGED_SOCKET_URL,
          active: true
        }
        await step('the page loads the printer', heardOnly(appInit(instance, store.state.config.hostConfig, {
          isCurrent: () => !superseded(),
          keepSetup: (reconnect || o.move?.reconnect) && setupHolds()
        })))
        if (superseded()) throw new SwitchSuperseded()

        const socket = await step('its live connection', heardOnly(borrowed.openWebSocket('/websocket')))
        if (superseded()) {
          socket.close()
          throw new SwitchSuperseded()
        }
        Vue.$socket.adoptTransportSocket(socket, async () => {
          const reopened = await borrowed.openWebSocket('/websocket')
          // The printer is back, and may have changed its mind meanwhile.
          if (!superseded()) mineRights?.ask()
          return reopened
        })
      })
    } catch (error) {
      // Replaced before it was bound: nothing else will close it.
      if (transport && current?.transport !== transport) {
        transport.close()
        mineRights?.end()
      }
      throw error
    }
  }
  const opening = openUntilShown({
    open,
    // Only Bluetooth starts over by itself: any other way in has its own waits, and other ways beside it.
    over: () => superseded() || !!o.move || !wantsBluetoothFor(printerId),
    startOver: async () => {
      // A stop pressed while this was opening has perhaps nothing but these two to go out over (KAN-13413).
      if (stopRunning() && !await stopsOver(() => !superseded())) {
        throw superseded() ? new SwitchSuperseded() : settled(new Error(STOP_STILL_SENT))
      }
      // The link may look open and carry nothing: a new one, from the radio on.
      dropCloudConnection(printerId)
      await releaseBluetoothLink(printerId)
      reconnectBluetooth(printerId)
    }
  })
  // Given up on below, it may still fail later, with nobody listening.
  opening.catch(() => {})
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancel: (() => void) | undefined
  try {
    await Promise.race([
      opening,
      new Promise<never>((_resolve, reject) => {
        cancel = () => {
          if (transport && current?.transport !== transport) transport.close()
          if (mine === generation) {
            activationState.switching = null
            activationState.checking = null
          }
          reject(new SwitchSuperseded())
        }
        o.move?.signal.addEventListener('abort', cancel)
        const giveUp = () => {
          // Giving up takes the connections down too: not under a stop that may be going out over them.
          if (stopRunning() && !superseded()) {
            timer = setTimeout(giveUp, 250)
            return
          }
          reject(new RemoteOpenTimeout(printerName(printerId), wantsBluetoothFor(printerId), activationState.checking === printerId && bluetoothLinkUp(printerId)))
        }
        timer = setTimeout(() => {
          if (o.fromRadio || !wantsBluetoothFor(printerId)) return giveUp()
          timer = setTimeout(giveUp, BLUETOOTH_OPEN_TIMEOUT_MS - REMOTE_OPEN_TIMEOUT_MS)
        }, REMOTE_OPEN_TIMEOUT_MS)
      })
    ])
  } catch (error) {
    // Cancelled after it had bound its printer, no switch since, and the person has not come back to its page: nothing
    // else would let go of it. Not under a stop.
    const own = transport
    const left = () => !!own && current?.transport === own && !activationState.switching && !isBackOnOpen()
    if (superseded() && left()) {
      letGoAfterStops(() => {
        setActiveCloudPrinter(null)
        return releaseCurrent(printerId)
      }, left).catch(() => {})
    }
    // Failed side trials earn the usual Auto wait without putting a refusal
    // or a Bluetooth error on the still working page. Retire even a late dial.
    if (o.fromRadio && o.move && !o.move.taken && !superseded() && !(error instanceof SwitchSuperseded)) {
      if (error instanceof RemoteOpenTimeout) {
        activationState.switching = null
        ++generation
      }
      throw new Error('Relay trial failed')
    }
    if (!superseded() && !(error instanceof SwitchSuperseded)) {
      if (!o.move || o.move.taken) endRights(printerId)
      // The relay did not work for this printer: auto mode stays off it for a while (a refusal says nothing about a route).
      if ((o.fromRadio || !wantsBluetoothFor(printerId)) && !requestRefused(error)) noteRelayLost(printerId)
      const refusal = wantsBluetoothFor(printerId) ? pairableRefusal(error) : null
      const plain = wantsBluetoothFor(printerId) ? openingFailed(error, printerName(printerId).split(/\s*·\s*/)[0]) : null
      activationState.error = refusal ? notPairedMessage(refusal) : plain ?? errorText(error)
      if (wantsBluetoothFor(printerId)) bluetoothStep('not opened', errorWords(error))
      activationState.pairing = refusal && panelCodePairing() ? printerId : null
      // Nothing is let go of under a stop. Where this open already gave up waiting for one, it does not wait again.
      const clear = !stopRunning() || ((error as Error | null)?.message !== STOP_STILL_SENT && await stopsOver(() => !superseded()))
      // Another open since: what is bound is that one's to let go of.
      if (superseded()) throw error
      // Timed out before this printer was bound: the one Fluidd is on stays. So does another printer's live session when
      // this one is refused at once: closing it would leave an emergency stop with no target (KAN-9628). Over
      // WebTransport only what this open bound is let go of; else also this same printer's own old session.
      const mine = !!transport && current?.transport === transport
      const anothers = !mine && !!current && (!!webTransportOpen || current.printerId !== printerId)
      const bound = !anothers && (!(error instanceof RemoteOpenTimeout) || mine)
      if (bound && clear && (!o.move || o.move.taken)) {
        setActiveCloudPrinter(null)
        await releaseCurrent(printerId)
      }
      if (error instanceof RemoteOpenTimeout) {
        if (clear && (!o.move || o.move.taken)) {
          transport?.close()
          // Trying again must dial afresh, not borrow the stalled connection.
          dropCloudConnection(printerId)
        }
        activationState.switching = null
        // The open still waits on Iroh: at its next step it finds it was replaced.
        ++generation
      }
    }
    throw error
  } finally {
    trial?.transport.close()
    if (cancel) o.move?.signal.removeEventListener('abort', cancel)
    clearTimeout(timer)
    if (!superseded()) {
      activationState.switching = null
      activationState.checking = null
    }
  }
}

/** An error's words; never "[object Object]" for a refusal that is not an Error. */
function errorText (error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message
  if (typeof message === 'string' && message) return message
  if (typeof message === 'object' && message) {
    const inner = (message as { message?: unknown }).message
    if (typeof inner === 'string' && inner) return inner
  }
  return typeof error === 'string' ? error : 'Could not open the printer.'
}

function hostOf (apiUrl: string): string {
  try {
    return new URL(apiUrl).hostname
  } catch {
    return apiUrl
  }
}

/**
 * How long opening a printer on the local network may take. Moonraker's
 * startup requests have their own limit, but loading the printer after them
 * does not, and a printer whose Klipper had just restarted left the row on
 * "Opening" with every later click ignored (KAN-1279).
 */
export const LOCAL_OPEN_TIMEOUT_MS = 45_000

/** Opens on this network still at work, over either route. */
let localOpens = 0

/** Whether an open of any printer is under way: what nobody pressed for does not start over it (KAN-13896). */
export function openUnderWay (): boolean {
  return localOpens > 0 || !!activationState.switching
}

/**
 * Points Fluidd back at a printer on the local network.
 *
 * Resolves true once Moonraker answered, including when it wants a password,
 * so the caller can show the dashboard. False leaves the reason in
 * `activationState.error`. Where this page may not reach the printer at all,
 * Fluidd stays on the printer it had and nothing is saved. False with no reason: another printer was opened meanwhile.
 *
 * `chosenAs`: what "Connect anyway" was kept under (plain-choice.ts), where that is not this printer's id.
 *
 * `mayTakeOver`: a move nobody pressed, asked at the last moment; one that gets nowhere leaves the open printer as it is.
 *
 * `unasked`: the page's own search after a drop (KAN-13896). It also does not start over another open, is not noted as the
 * person's choice, and says nothing unless the printer that was open had to be let go of.
 */
export async function activateLocalPrinter (instance: InstanceConfig, printerId?: string | null, mayTakeOver?: () => boolean, chosenAs?: string, unasked = false, move?: AutoMove): Promise<boolean> {
  if (unasked && (openUnderWay() || mayTakeOver?.() === false)) return false
  const mine = ++generation
  const openingId = printerId ?? instance.endpointId
  if (!unasked) {
    noteUserOpen(printerId, `address:${instance.apiUrl}`)
    deferred.opening = openingId ? { id: openingId, name: instance.name ?? '' } : null
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancel: () => void
  const timedOut = new Promise<false>(resolve => {
    cancel = () => resolve(false)
    move?.signal.addEventListener('abort', cancel)
    timer = setTimeout(() => {
      if (mine === generation) {
        if (!unasked) {
          const who = spokenName(instance.name, instance.ownName).replace(/^the printer$/, 'The printer')
          activationState.error = `${who} didn't open within ${LOCAL_OPEN_TIMEOUT_MS / 1000} seconds. ` +
            'The printer may be restarting: wait a moment, then try again.'
          activationState.quietError = move && saidNotSetUp(openingId) ? activationState.error : null
        }
        // The open still waits on the printer: at its next step it finds it was replaced.
        ++generation
      }
      resolve(false)
    }, LOCAL_OPEN_TIMEOUT_MS)
  })
  localOpens++
  try {
    return await Promise.race([openLocalPrinter(instance, mine, printerId, mayTakeOver, chosenAs, unasked, move), timedOut])
  } finally {
    move?.signal.removeEventListener('abort', cancel!)
    localOpens--
    clearTimeout(timer)
  }
}

async function openLocalPrinter (instance: InstanceConfig, mine: number, printerId?: string | null, mayTakeOver?: () => boolean, chosenAs?: string, unasked = false, move?: AutoMove): Promise<boolean> {
  const superseded = () => mine !== generation || !!move?.signal.aborted
  const clearLines = () => {
    activationState.error = null
    activationState.quietError = null
    activationState.choose = null
    activationState.mismatch = null
  }
  const quiet = () => (unasked || !!move) && saidNotSetUp(printerId ?? instance.endpointId)
  const failed = (line: string, hidden = quiet()) => {
    activationState.error = line
    activationState.quietError = hidden ? line : null
  }
  const say = (line: string, hidden?: boolean) => { if (!unasked) failed(line, hidden) }
  if (!unasked) {
    // A cloud switch this one replaces no longer says it is opening.
    activationState.switching = null
    clearLines()
  }
  const name = instance.name || instance.apiUrl
  try {
    // KAN-12770, KAN-13413: not even one `ws://` to any printer while the person has not chosen the plain way for it.
    const plain = location.protocol === 'https:' && /^http:/i.test(instance.apiUrl)
    const barred = plain && await plainBarred(chosenAs ?? plainKey(printerId ?? instance.endpointId, hostName(instance.apiUrl)), hostName(instance.apiUrl))
    // A browser that has no plain way at all goes on to the line that says so.
    const reach = barred && lnaSupported() ? 'reached' : await pageReach(instance.apiUrl)
    if (barred && reach === 'reached') {
      say(`Could not make a secure connection to ${name}.`)
      return false
    }
    if (reach !== 'reached') {
      // A move nobody pressed that gets nowhere leaves the printer that is open as it is, its id for a stop included.
      if (!mayTakeOver) forgetLocalUnlessHeld()
      if (superseded()) throw new SwitchSuperseded()
      const host = hostOf(instance.apiUrl)
      // The printer's own page is offered only where it would open: the
      // browser blocked this page, and the address is one on this network.
      // An address that went unanswered, or the printer's own hotspot, would
      // not load there either.
      if (reach === 'silent') {
        say(`${name} isn't answering at ${host}. Check that it's on, or search again: it may have a new address.`)
      } else if (isOwnHotspot(host)) {
        say(`${host} is ${name}'s own hotspot, which only a device joined to it can reach. Search again to find it on your network.`)
      } else {
        say(reach === 'asking'
          ? `Let ${location.host} look for devices on your local network when the browser asks, then open ${name} again.`
          : `This browser does not let ${location.host} reach ${name} on your network.`)
      }
      return false
    }
    // KAN-9809: an address is not an identity. The printer that answers must be the one asked for, and is read before
    // anything is torn down, so a different printer's page is never shown and the printer Fluidd is on stays.
    const expected = wantedIds([printerId, instance.endpointId])
    if (superseded()) throw new SwitchSuperseded()
    const verdict = await verifyLocalIdentity(instance.apiUrl, expected, undefined, undefined, move?.signal)
    if (superseded()) throw new SwitchSuperseded()
    if (verdict.verdict === 'mismatch') {
      // Nothing was torn down: the printer Fluidd is on stays, as it does for a printer that does not answer.
      noteDifferentPrinter(instance.name || 'the printer', expected[0], hostOf(instance.apiUrl), verdict.foundId, verdict.foundName, unasked)
      return false
    }
    if (verdict.verdict === 'match' && expected.length === 1) noteSeen(expected[0], instance.apiUrl)
    // Something there will not say who it is: another device with the address, or this printer behind its sign-in. Nothing
    // tells them apart at a plain address, so it is not taken for this printer's "no access" or sign-in (KAN-12442), and
    // the printer is looked for again.
    if (verdict.verdict === 'refused') {
      say(`Something at ${hostOf(instance.apiUrl)} answered, but won't say it is ${name}. Another device may have that address now, or ${name} wants a sign-in first.${lookingAgain(name)}`, false)
      discoverPrinters(true).catch(() => {})
      return false
    }
    return await oneAtATime(mine, async () => {
      // A move nobody pressed: asked at the last moment, as something may have started meanwhile.
      if (mayTakeOver && !mayTakeOver()) throw new SwitchSuperseded()
      // What is taken down below may be what a stop is going out over.
      if (stopRunning()) {
        if (!await stopsOver(() => !superseded())) {
          if (superseded()) throw new SwitchSuperseded()
          say(STOP_STILL_SENT, false)
          return false
        }
        if (mayTakeOver && !mayTakeOver()) throw new SwitchSuperseded()
      }
      if (move) move.taken = true
      const target = printerId ?? instance.endpointId ?? undefined
      if (target && wantsBluetoothFor(target)) {
        leaveBluetoothRoute(target)
        dropCloudConnection(target)
      }
      if (current && current.printerId === target) endRights(current.printerId)
      await releaseCurrent(target)
      if (superseded()) throw new SwitchSuperseded()
      setActiveCloudPrinter(null)
      forgetManagedInstance()
      Vue.$socket?.close()
      localSession.instance = { ...instance, active: true, ...(!instance.endpointId && printerId ? { endpointId: printerId } : {}) }
      // The same id goes to appInit, so the store marks this printer's entry at a shared address (KAN-9809).
      const config = await appInit(!instance.endpointId && printerId ? localSession.instance : instance, store.state.config.hostConfig, { isCurrent: () => !superseded() })
      // Replaced while it loaded: the next switch connects its own printer.
      if (superseded()) throw new SwitchSuperseded()
      if (config.apiConfig.socketUrl && config.apiConnected && config.apiAuthenticated) {
        Vue.$socket.connect(config.apiConfig.socketUrl)
      }
      const connected = config.apiConnected === true
      if (!connected) {
        // The printer's own 403 carried no session: the caller tries the account before saying "no access" (KAN-12536).
        if (config.localRefusal) {
          localSession.instance = null
          // Nobody waits for the page's own search, so nobody else would say it.
          if (unasked) failed(`Could not connect to ${spokenName(instance.name, instance.ownName)}.`)
          throw new PrinterAccessRefused()
        }
        // A dropped network is not the printer's doing (KAN-9446).
        failed(deviceOffline() ? offlineLine() : `Could not connect to ${spokenName(instance.name, instance.ownName)}.`)
        localSession.instance = null
      } else if (unasked) clearLines()
      return connected
    })
  } catch (error) {
    if (error instanceof SwitchSuperseded) return false
    throw error
  }
}

export const LAN_OPEN_TIMEOUT_MS = 45_000

/**
 * A WebTransport open that failed after it was bound leaves no printer: the placeholder address goes, and the printer
 * the page could not start on is in hand again, so an emergency stop still has its target.
 */
function forgetLanAddress (lastDeferred: InstanceConfig | null) {
  if (store.state.config.apiUrl !== WT_API_URL || localSession.instance || webTransportOpen) return
  store.dispatch('config/onInitApiConfig', { apiUrl: '', socketUrl: '' }).catch(() => {})
  deferred.printer = lastDeferred
}

/**
 * KAN-9628: opens a printer on this network over WebTransport, as a LOCAL printer (not the account's relay): its
 * requests and socket travel through `connect()`'s session, and the page shows it as connected locally, encrypted, with
 * no by-address notice. `connect` makes the session (see wt-route.ts). Resolves true once Moonraker answered, as
 * `activateLocalPrinter` does; false leaves the reason in `activationState.error` and opens nothing.
 */
export async function activateWebTransportPrinter (
  o: { printerId: string, label: string, endpointId?: string | null, temporary?: boolean, mayTakeOver?: () => boolean, move?: AutoMove },
  connect: () => Promise<PrinterTransport & { addr?: string }>
): Promise<boolean> {
  const mine = ++generation
  let session: PrinterTransport | null = null
  // The printer the page could not start on (KAN-12763), should this open fail after it was let go of.
  const lastDeferred = deferred.printer
  let timer: ReturnType<typeof setTimeout> | undefined
  // As long as any local open (KAN-9446). Closing the session ends whatever still waits on it.
  let cancel: () => void
  const timedOut = new Promise<false>(resolve => {
    cancel = () => {
      if (session && current?.transport !== session) session.close()
      resolve(false)
    }
    o.move?.signal.addEventListener('abort', cancel)
    timer = setTimeout(() => {
      if (mine === generation) {
        activationState.error = `${o.label} didn't open within ${LAN_OPEN_TIMEOUT_MS / 1000} seconds.`
        ++generation
        // Only what this open bound: the printer that is still open keeps its session.
        const made = session
        if (made && current?.transport === made) {
          letGoAfterStops(() => {
            releaseCurrent(o.printerId).catch(() => {})
            localSession.instance = null
            forgetLanAddress(lastDeferred)
            made.close()
          }, () => current?.transport === made).catch(() => {})
        } else made?.close()
      } else session?.close()
      resolve(false)
    }, LAN_OPEN_TIMEOUT_MS)
  })
  localOpens++
  try {
    const opened = await Promise.race([openLanPrinter(o, async () => { const made = await connect(); session = made; return made }, mine), timedOut])
    if (!opened && mine === generation && !o.move?.signal.aborted) forgetLanAddress(lastDeferred)
    return opened
  } catch (error) {
    if (mine === generation) forgetLanAddress(lastDeferred)
    throw error
  } finally {
    o.move?.signal.removeEventListener('abort', cancel!)
    localOpens--
    clearTimeout(timer)
  }
}

async function openLanPrinter (
  o: { printerId: string, label: string, endpointId?: string | null, temporary?: boolean, mayTakeOver?: () => boolean, move?: AutoMove },
  connect: () => Promise<PrinterTransport & { addr?: string }>,
  mine: number
): Promise<boolean> {
  const superseded = () => mine !== generation || !!o.move?.signal.aborted
  noteUserOpen(o.printerId, `wt:${o.printerId}`)
  deferred.opening = { id: o.printerId, name: o.label }
  activationState.switching = null
  activationState.error = null
  activationState.mismatch = null
  let transport: PrinterTransport | null = null
  try {
    const dialled = await connect()
    transport = dialled
    if (superseded()) throw new SwitchSuperseded()
    const opened = dialled
    // KAN-9809: the session is pinned to a certificate, and the printer behind it still says which one it is. Read
    // before anything is torn down. No answer is not a yes here.
    const verdict = compareIdentity(await identityOver(opened), [o.printerId])
    if (superseded()) throw new SwitchSuperseded()
    if (verdict.verdict !== 'match') {
      if (verdict.verdict === 'mismatch') noteDifferentPrinter(o.label, o.printerId, dialled.addr ?? '', verdict.foundId, verdict.foundName)
      else activationState.error = `Could not connect to ${spokenName(o.label)}.`
      transport.close()
      return false
    }
    // Shown by its own key to be at this address (KAN-13215).
    noteSeen(o.printerId, dialled.addr ?? '')
    const connected = await oneAtATime(mine, async () => {
      // Asked again at the last moment: something may have started while the session was set up.
      if (o.mayTakeOver && !o.mayTakeOver()) throw new SwitchSuperseded()
      // What is taken down below may be what a stop is going out over.
      if (stopRunning()) {
        if (!await stopsOver(() => !superseded())) throw superseded() ? new SwitchSuperseded() : new Error(STOP_STILL_SENT)
        if (o.mayTakeOver && !o.mayTakeOver()) throw new SwitchSuperseded()
      }
      const reconnect = webTransportOpen?.printerId === o.printerId
      if (o.move) o.move.taken = true
      Vue.$socket?.releaseTransportSocket(true)
      if (wantsBluetoothFor(o.printerId)) {
        leaveBluetoothRoute(o.printerId)
        dropCloudConnection(o.printerId)
      }
      if (current && current.printerId === o.printerId) endRights(current.printerId)
      await releaseCurrent(o.printerId)
      if (superseded()) throw new SwitchSuperseded()
      setActiveCloudPrinter(null)
      forgetManagedInstance()
      Vue.$socket?.close()
      const release = bindHttpClientToPrinterTransport(Vue.$httpClient, opened, { remote: false })
      current = { printerId: o.printerId, transport: opened, release }
      holdLanSession(o.printerId, opened)
      const instance: InstanceConfig = {
        name: o.label,
        apiUrl: WT_API_URL,
        socketUrl: WT_SOCKET_URL,
        active: true,
        endpointId: o.endpointId ?? o.printerId,
        // Moonraker's tokens are kept under md5(authKey || apiUrl), and every WebTransport printer has this one
        // placeholder url: without a key of its own, printer A's token would be sent to printer B.
        authKey: wtAuthKey(o.printerId)
      }
      // `temporary` here is the list's: opened from "found", not kept. The store never saves one of these.
      localSession.instance = { ...instance, ...(o.temporary ? { temporary: true } : {}) }
      const config = await appInit({ ...instance, temporary: true } as InstanceConfig, store.state.config.hostConfig, {
        isCurrent: () => !superseded(),
        keepSetup: reconnect && setupHolds()
      })
      if (superseded()) throw new SwitchSuperseded()
      if (!config.apiConnected) {
        // The printer's own 403 carried no Muon3D session: the caller tries the account (KAN-12536).
        if (config.localRefusal) throw new PrinterAccessRefused()
        return false
      }
      // A printer that wants Moonraker's own login cannot be signed in to over this session (it carries no
      // Authorization header): another way has to take it, not a login page that reloads for ever.
      if (!config.apiAuthenticated) return false
      const socket = await opened.openWebSocket('/websocket')
      if (superseded()) {
        socket.close()
        throw new SwitchSuperseded()
      }
      Vue.$socket.adoptTransportSocket(socket, () => opened.openWebSocket('/websocket'))
      webTransportOpen = { printerId: o.printerId, reopen: () => activateWebTransportPrinter({ ...o, move: undefined }, connect) }
      return true
    })
    if (!connected) {
      activationState.error = deviceOffline() ? offlineLine() : `Could not connect to ${spokenName(o.label)}.`
      await letGoAfterStops(async () => {
        await releaseCurrent()
        localSession.instance = null
        dialled.close()
      }, () => !superseded())
    }
    return connected
  } catch (error) {
    // Replaced after it was bound: no successor has released it yet, and one may never come (a cancel).
    // Bound and then replaced: no successor may ever come, so it is let go of here, though not under a stop.
    const bound = transport
    if (bound && current?.transport === bound && superseded()) await letGoAfterStops(() => releaseCurrent(o.printerId), () => current?.transport === bound)
    else if (transport && current?.transport !== transport) transport.close()
    if (error instanceof SwitchSuperseded) {
      if (current?.transport !== transport) transport?.close()
      return false
    }
    if (!superseded()) {
      // Only what this open bound: a reopen that could not dial leaves the printer whose session is still held.
      if (transport && current?.transport === transport) {
        await letGoAfterStops(async () => {
          await releaseCurrent()
          localSession.instance = null
        }, () => !superseded())
      } else forgetLocalUnlessHeld()
      if (error instanceof PrinterAccessRefused) throw error
      activationState.error = errorText(error)
    }
    return false
  }
}

/** What the printer at the other end of `transport` says it is; null when it does not say. */
async function identityOver (transport: PrinterTransport): Promise<unknown> {
  try {
    const response = await transport.fetch('/server/muon/identity')
    if (!response.ok) return null
    const body = await response.json()
    return body?.result ?? body
  } catch {
    return null
  }
}

/** The key one WebTransport printer's Moonraker tokens are kept under (`config/getTokenKeys`). */
export function wtAuthKey (printerId: string): string {
  return `wt:${printerId.toLowerCase()}`
}

/** When the printer open now is over WebTransport: a way to open it again (the reconnect control). */
export function webTransportReopen (): (() => Promise<boolean>) | null {
  return webTransportOpen && current?.printerId === webTransportOpen.printerId ? webTransportOpen.reopen : null
}

/**
 * The printer at this address is another one (KAN-9809). Say so, take the address off the printer it was thought to be
 * (cached addresses follow a printer's identity, not the other way round), give it to the printer that answered, and
 * search again.
 */
export function noteDifferentPrinter (label: string, wanted: string, address: string, foundId: string, foundName: string | null, quiet = false) {
  const host = address.toLowerCase().replace(/^\[|\]$/g, '')
  // For the emergency stop: nothing at this address is called stopped without its own word.
  noteAnotherThere(host, foundId)
  if (!quiet) {
    activationState.error = mismatchLine(label, foundName)
    activationState.mismatch = { wanted, foundId, foundName, host }
  }
  try {
    forgetAddress(wanted, host)
    if (connectedByAddress(wanted, host)) rememberByAddress(wanted, null)
    rememberAddresses(foundId, [host])
  } catch { /* the caches are a convenience */ }
  try {
    discoverPrinters(true).catch(() => {})
  } catch { /* the search runs on its own timers too */ }
}

/**
 * Removes the placeholder instance Fluidd records while a cloud printer is
 * selected, and makes a real instance the active one again.
 */
export function forgetManagedInstance () {
  try {
    const key = Globals.LOCAL_INSTANCES_STORAGE_KEY
    const raw = localStorage.getItem(key)
    if (!raw) return
    const instances: InstanceConfig[] = JSON.parse(raw)
    const kept = instances.filter(i => i.apiUrl !== MANAGED_API_URL && i.apiUrl !== WT_API_URL)
    if (kept.length === instances.length) return
    if (kept.length && !kept.some(i => i.active)) kept[0].active = true
    if (kept.length) localStorage.setItem(key, JSON.stringify(kept))
    else localStorage.removeItem(key)
  } catch { /* no storage, or not ours to parse */ }
}

/**
 * Forget only instances with the exact EndpointId. A name or an address can
 * already belong to a different printer. No request goes to the printer.
 */
export function forgetUnlinkedPrinter (id: string, resetAt?: number) {
  const matches = (instance: InstanceConfig) => instance.endpointId?.toLowerCase() === id.toLowerCase()
  const config = store.state.config
  // A factory-reset note (seconds) ends only the saves made before it; a later save, and the session on it, stay.
  const older = (instance: InstanceConfig) => resetAt === undefined || instance.savedAt === undefined || instance.savedAt / 1000 <= resetAt
  const saved = config.instances.filter(i => matches(i) && older(i))
  if (resetAt !== undefined) {
    // A reset note may forget the saved entry, never a session that is working now (the emergency stop depends on it).
    // Opened by a page load, only the saved entry knows who is connected: keep that for the emergency stop.
    // Only the active entry is what is connected: another printer saved at the same address never becomes the target.
    const connected = saved.find(i => i.apiUrl === config.apiUrl && i.active)
    if (connected && !localSession.instance) localSession.instance = { ...connected, active: true }
    for (const instance of saved) {
      cancelNearbyRetry(slugForInstance(instance))
      store.commit('config/setRemoveInstance', instance)
    }
    return
  }
  const local = localSession.instance
  const managed = current?.printerId.toLowerCase() === id.toLowerCase()
  const live = local ? matches(local) : saved.some(s => s.active && s.apiUrl === config.apiUrl)
  if (deferred.opening?.id.toLowerCase() === id.toLowerCase()) deferred.opening = null
  // An open still waiting must not bring the printer back, as with Remove.
  noteOpenStarted()
  if (activationState.switching?.toLowerCase() === id.toLowerCase()) cancelActivation()
  if (managed) releaseCurrent().catch(() => {})
  if (live) {
    Vue.$socket?.close()
    localSession.instance = null
  }
  if (managed || live) store.commit('config/setInitApiConfig', { apiUrl: '', socketUrl: '', authKey: '' })
  for (const instance of saved) {
    cancelNearbyRetry(slugForInstance(instance))
    store.commit('config/setRemoveInstance', instance)
  }
}

/** Whether Fluidd is showing a cloud printer now. */
export function isCloudActive (): boolean {
  return current !== null && cloudState.activePrinterId !== null
}
