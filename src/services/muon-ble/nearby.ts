/**
 * The Bluetooth half of the printer search (ADR 0032, KAN-434).
 *
 * Before its Wi-Fi is set, an M1 is on nobody's network, so a page finds it
 * over Bluetooth or not at all. Welcome runs one search: the LAN sweep, the
 * Muon3D service's list, and this. A browser cannot scan by itself, so this
 * half has two sources:
 *
 * - **Look nearby**, from a click: the browser's chooser, then one `INFO` read.
 * - **Printers chosen before**, heard again without the chooser where the
 *   browser supports `getDevices` and `watchAdvertisements`. Their EndpointIds
 *   are remembered here, by the browser's device id, because an advertisement
 *   carries only the first eight bytes.
 *
 * Nothing here connects to a printer beyond reading `INFO`; `link.ts` does.
 */
import Vue from 'vue'
import { NEARBY_FRESH_MS } from './heard'
import {
  bluetoothAvailable,
  bluetoothSupport,
  choosePrinter,
  chooserDismissed,
  chooserScope,
  decodeAdvert,
  displayName,
  MUON_BLE_COMPANY_ID,
  rememberedDevices,
  webBluetooth,
  type BleAdvert,
  type BleAdvertisementEvent,
  type BleDevice,
  type ChooserScope,
  type ChooserTarget
} from './webBluetooth'

/** A printer this page heard over Bluetooth. */
export interface NearbyPrinter {
  /** The browser's id for the device, stable for this origin. */
  deviceId: string;
  device: BleDevice;
  /** The BluetoothDevice name last seen for this device, used by the chooser's exact name filter. */
  deviceName?: string | null;
  /** The advertised name, `walnut-8987`. */
  localName: string;
  /** As its screen shows it, "Walnut · 8987"; the advertised name otherwise. */
  display: string;
  /** From `INFO`; `null` until it is read, or once an advertisement contradicts it. */
  endpointId: string | null;
  /**
   * This page connected to the printer (or chose it) and the link has not dropped (KAN-5974): it can be reconnected
   * with no chooser, so it counts as reachable over Bluetooth whether or not it advertises meanwhile.
   */
  held?: boolean;
  /** The latest advertisement's flags; `null` when the browser gave none. */
  advert: BleAdvert | null;
  heardAt: number;
}

export type NearbySupport = 'supported' | 'ios' | 'insecure' | 'iframe' | 'unsupported'

export const nearbyState = Vue.observable({
  support: 'unsupported' as NearbySupport,
  /** Whether the adapter is on, where the browser says. */
  radio: 'unknown' as 'unknown' | 'on' | 'off',
  printers: [] as NearbyPrinter[],
  /** The chooser is open. */
  choosing: false,
  /** The chooser's filter, or null when closed. */
  choosingScope: null as ChooserScope | null,
  error: null as string | null,
  /** What the browser said, kept for a small Details line; the plain sentence is `error`. */
  errorDetail: null as string | null,
  /**
   * A clock the directory reads, so "heard in the last 30 s" lapses on screen
   * (KAN-2528). Kept up to date only while something was heard recently.
   */
  now: Date.now()
})

/** How often the clock above moves while a sighting is fresh. */
const CLOCK_MS = 5_000
let clock: ReturnType<typeof setInterval> | null = null

function tickClock () {
  nearbyState.now = Date.now()
  // Nothing fresh is left to lapse: stop until the next sighting.
  if (clock && !nearbyState.printers.some(p => nearbyState.now - p.heardAt <= NEARBY_FRESH_MS + CLOCK_MS)) {
    clearInterval(clock)
    clock = null
  }
}

function ensureClock () {
  if (clock) return
  nearbyState.now = Date.now()
  clock = setInterval(tickClock, CLOCK_MS)
}

const STORAGE = 'muon.ble.printers'

interface Remembered { endpointId: string, localName: string }

function loadRemembered (): Record<string, Remembered> {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function remember (deviceId: string, value: Remembered) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify({ ...loadRemembered(), [deviceId]: value }))
  } catch { /* no storage: the printer is only heard again after another Look nearby */ }
}

function newSighting (device: BleDevice, localName = '', endpointId: string | null = null, heardAt = 0): NearbyPrinter {
  return {
    deviceId: device.id,
    device,
    deviceName: device.name ?? null,
    localName,
    display: displayName(localName) ?? localName,
    endpointId,
    held: false,
    advert: null,
    heardAt
  }
}

/** Adds or refreshes a sighting, and returns it. */
function upsert (device: BleDevice, fields: { localName?: string | null, endpointId?: string | null, advert?: BleAdvert | null, heard?: boolean }): NearbyPrinter {
  let p = nearbyState.printers.find(x => x.deviceId === device.id)
  if (!p) {
    p = newSighting(device)
    nearbyState.printers.push(p)
  }
  p.deviceName = device.name ?? null
  if (fields.localName) {
    p.localName = fields.localName
    p.display = displayName(fields.localName) ?? fields.localName
  }
  if (fields.endpointId !== undefined) p.endpointId = fields.endpointId
  if (fields.advert !== undefined && fields.advert !== null) {
    p.advert = fields.advert
    // A factory reset gives the printer a new key: the remembered id is stale.
    if (p.endpointId && !p.endpointId.startsWith(fields.advert.endpointPrefix)) p.endpointId = null
  }
  // Only a real sighting (an advert, or a chooser pick) says the printer is here now:
  // a device merely remembered from before is not (KAN-2528).
  if (fields.heard) {
    // Adverts arrive many times a second; a second's resolution is plenty and spares re-renders.
    const at = Date.now()
    if (at - p.heardAt >= 1000) p.heardAt = at
    ensureClock()
  }
  return p
}

/**
 * Holds `device` as reachable over Bluetooth: this page connected to it or chose it. A device `getDevices` lists that
 * is connected right now is held the same way (startNearby). It stays held until {@link dropBluetoothHold}.
 */
export function holdBluetooth (device: BleDevice, fields: { endpointId?: string | null, localName?: string | null } = {}): NearbyPrinter {
  const p = upsert(device, { localName: fields.localName ?? device.name, endpointId: fields.endpointId, heard: true })
  p.held = true
  return p
}

/** The link to `device` dropped, or failed to come up: it is no longer claimed as reachable until it is heard again. */
export function dropBluetoothHold (device: BleDevice) {
  const p = nearbyState.printers.find(x => x.deviceId === device.id)
  if (!p || !p.held) return
  p.held = false
  p.heardAt = 0
}

/**
 * The person hung up on purpose (left the printer): it is not connected any more, but it was here a moment ago and is
 * reconnectable with no chooser, so it counts as nearby for {@link NEARBY_FRESH_MS}, or until heard again.
 */
export function releaseBluetoothHold (device: BleDevice) {
  const p = nearbyState.printers.find(x => x.deviceId === device.id)
  if (!p || !p.held) return
  p.held = false
  p.heardAt = Date.now()
  ensureClock()
}

let listening: AbortController | null = null

function onAdvertisement (event: Event) {
  const e = event as BleAdvertisementEvent
  const advert = decodeAdvert(e.manufacturerData?.get(MUON_BLE_COMPANY_ID))
  const known = loadRemembered()[e.device.id]
  const existing = nearbyState.printers.some(p => p.deviceId === e.device.id)
  upsert(e.device, {
    localName: e.name ?? e.device.name ?? known?.localName,
    // A remembered id, until an advertisement says otherwise (upsert checks it).
    endpointId: existing ? undefined : known?.endpointId ?? null,
    advert,
    heard: true
  })
}

function onAvailability (event: Event) {
  const value = (event as Event & { value?: boolean }).value
  if (typeof value === 'boolean') nearbyState.radio = value ? 'on' : 'off'
}

/** Watches one device's advertisements, where the browser can. */
async function watch (device: BleDevice, signal: AbortSignal) {
  if (typeof device.watchAdvertisements !== 'function') return
  device.addEventListener('advertisementreceived', onAdvertisement)
  signal.addEventListener('abort', () => device.removeEventListener('advertisementreceived', onAdvertisement))
  try {
    await device.watchAdvertisements({ signal })
  } catch { /* out of range, or the browser refused: it is simply not heard */ }
}

/**
 * Starts the Bluetooth half of the search: the adapter's state, and printers
 * chosen before. Needs no click and opens no chooser. Safe to call again.
 */
export async function startNearby (): Promise<void> {
  const support = bluetoothSupport()
  nearbyState.support = support.supported ? 'supported' : support.reason
  if (!support.supported || listening) return
  const controller = new AbortController()
  listening = controller
  const bt = webBluetooth()
  bt?.addEventListener('availabilitychanged', onAvailability)
  controller.signal.addEventListener('abort', () => bt?.removeEventListener('availabilitychanged', onAvailability))
  const available = await bluetoothAvailable()
  if (listening !== controller) return
  if (available !== null) nearbyState.radio = available ? 'on' : 'off'
  const known = loadRemembered()
  for (const device of await rememberedDevices()) {
    if (listening !== controller) return
    if (known[device.id]) watch(device, controller.signal)
    // Chrome lists it as allowed and its radio link is up now: held, with no advertisement needed.
    if (known[device.id] && device.gatt?.connected) {
      holdBluetooth(device, { endpointId: known[device.id].endpointId, localName: known[device.id].localName })
      // Nothing else watches a link this page did not open: its drop ends the hold.
      device.addEventListener('gattserverdisconnected', () => dropBluetoothHold(device), { once: true })
    }
  }
}

/** Stops listening. Sightings stay until the next search. */
export function stopNearby () {
  listening?.abort()
  listening = null
}

/** Forgets every sighting, for a new search. Remembered printers are heard again. */
export function clearNearby () {
  nearbyState.printers.splice(0)
  nearbyState.error = null
  nearbyState.errorDetail = null
}

/** What went wrong with a Bluetooth search, in a sentence a person can act on. */
export function plainBluetoothError (error: unknown): string {
  const text = `${(error as Error)?.name ?? ''} ${(error as Error)?.message ?? error}`
  if (/adapter|powered off|not available|turned off/i.test(text)) return 'Bluetooth looks off on this device. Turn it on, then try again.'
  if (/NotAllowed|denied|permission|blocked/i.test(text)) return 'This browser was not allowed to use Bluetooth. Allow it for this site, then try again.'
  if (/GATT|connect|disconnected|Network|timed? ?out/i.test(text)) return "Couldn't reach the printer over Bluetooth. Move closer to it, then try again."
  return "Couldn't read the printer over Bluetooth. Try again."
}

let chooserRequestId = 0

/**
 * Look nearby: the browser's chooser, then the chosen printer's `INFO`. Call
 * it straight from a click. With a `target` the chooser lists only that
 * printer (KAN-2470). Resolves to the printer, or `null` when the
 * person closed the chooser.
 */
export async function lookNearby (target?: ChooserTarget | null): Promise<NearbyPrinter | null> {
  const requestId = ++chooserRequestId
  nearbyState.error = null
  nearbyState.errorDetail = null
  nearbyState.choosingScope = chooserScope(target)
  nearbyState.choosing = true
  try {
    const chosen = await choosePrinter(target)
    if (requestId !== chooserRequestId) {
      return newSighting(chosen.device, chosen.name, chosen.info.endpointId, Date.now())
    }
    remember(chosen.device.id, { endpointId: chosen.info.endpointId, localName: chosen.name })
    const printer = upsert(chosen.device, { localName: chosen.name, endpointId: chosen.info.endpointId, heard: true })
    if (listening) watch(chosen.device, listening.signal)
    return printer
  } catch (error) {
    if (requestId === chooserRequestId && !chooserDismissed(error)) {
      nearbyState.error = plainBluetoothError(error)
      nearbyState.errorDetail = String((error as Error)?.message ?? error)
    }
    return null
  } finally {
    if (requestId === chooserRequestId) {
      nearbyState.choosing = false
      nearbyState.choosingScope = null
    }
  }
}

/**
 * The device name this browser recorded when it chose the printer, stored as
 * `localName`. The chooser uses it when its EndpointId can't be matched (KAN-2516).
 * Undefined when it was never chosen here.
 */
export function rememberedName (endpointId: string): string | undefined {
  const id = endpointId.toLowerCase()
  return Object.values(loadRemembered()).find(r => r?.endpointId?.toLowerCase() === id && !!r.localName)?.localName
}

/** Whether a sighting is this EndpointId, by the whole id or the advertised prefix. */
export function isPrinter (p: NearbyPrinter, endpointId: string): boolean {
  const id = endpointId.toLowerCase()
  if (p.endpointId) return p.endpointId === id
  return !!p.advert && id.startsWith(p.advert.endpointPrefix)
}

/**
 * A device this browser already holds permission for that is this printer's
 * (chosen earlier on this page, else `getDevices` matched by the EndpointId remembered
 * when it was chosen; KAN-3591), so
 * Connect over Bluetooth can skip the chooser (I-129). Null when none matches.
 */
export async function permittedPrinterFor (endpointId: string): Promise<NearbyPrinter | null> {
  if (bluetoothSupport().supported === false) return null
  // A device chosen earlier on this page is still allowed, heard lately or not. This is the whole
  // reuse where the browser has no `getDevices` (desktop Chrome without persistent permissions).
  const chosenHere = nearbyState.printers.find(p => isPrinter(p, endpointId) && !!p.device)
  if (chosenHere) return chosenHere
  const known = loadRemembered()
  for (const device of await rememberedDevices()) {
    const r = known[device.id]
    if (!r) continue
    const printer = nearbyState.printers.find(x => x.deviceId === device.id) ??
      upsert(device, { localName: r.localName, endpointId: r.endpointId })
    if (isPrinter(printer, endpointId)) return printer
  }
  return null
}
