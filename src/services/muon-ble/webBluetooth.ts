/**
 * Web Bluetooth for Muon3D printers (Iroh_BLE; ADR 0032, KAN-434).
 *
 * Every M1 that runs `muon-link-ble` advertises one GATT service. Its
 * advertisement carries the printer's own short name (`walnut-8987`, ADR 0032
 * D6) and ten bytes of manufacturer data: whether setup is complete, whether
 * another device holds its one Bluetooth slot, and the first eight bytes of its
 * Iroh EndpointId. Its `INFO` characteristic names the whole EndpointId.
 * Reading `INFO` does not take the printer's one Bluetooth slot: only a
 * subscription or a write does.
 *
 * Web Bluetooth exists only in Chromium browsers, only in a secure context
 * (the hosted page, or localhost), and a page cannot scan by itself: the
 * browser's device chooser opens from a click. A printer chosen once can be
 * listened for again without the chooser (`getDevices`, `watchAdvertisements`)
 * where the browser supports that.
 */

import { ConnectTiming } from './timing'
import { GattGaveUp, overGatt } from './gatt'
import { bluetoothStep } from './trace'
import { bluetoothWhy } from './unavailable'
import { titleWords } from '@/util/printer-name'

/** The service every Muon printer advertises (Iroh_BLE `SERVICE_UUID`). */
export const MUON_BLE_SERVICE = '843ce1e6-c64c-4ac1-b06b-5afd8329b7f9'
/** `INFO`, read once: version, capabilities, segment size, EndpointId. */
export const MUON_BLE_INFO = '843ce1e6-c64c-4ac1-b06b-5afd8329b7fa'
/** `RX`: the page writes segments here. */
export const MUON_BLE_RX = '843ce1e6-c64c-4ac1-b06b-5afd8329b7fb'
/** `TX`: the printer notifies segments here. */
export const MUON_BLE_TX = '843ce1e6-c64c-4ac1-b06b-5afd8329b7fc'

/** The development company id Iroh_BLE uses until Muon3D has a Bluetooth SIG id (ADR 0032). */
export const MUON_BLE_COMPANY_ID = 0xffff

const FLAG_UNCLAIMED = 0x01
const FLAG_BUSY = 0x02

/** A decoded `INFO` value (Iroh_BLE `docs/CORE_API.md`, 38 bytes, little-endian). */
export interface BleInfo {
  version: number;
  /** The segment size the printer uses; 0 means it did not say. */
  maxSegment: number;
  /** The EndpointId the printer claims, 64 lower-case hex. A QUIC handshake is what proves it. */
  endpointId: string;
  l2cap: boolean;
  writeWithResponse: boolean;
}

/** What an advertisement's manufacturer data says. */
export interface BleAdvert {
  /** Setup is not complete. */
  unclaimed: boolean;
  /** Another device holds the printer's one Bluetooth slot. */
  busy: boolean;
  /** The first 8 bytes of the EndpointId, 16 lower-case hex. */
  endpointPrefix: string;
}

/* The parts of Web Bluetooth this page uses. TypeScript's DOM library has none. */

export interface GattCharacteristic extends EventTarget {
  readonly value?: DataView | null;
  readonly properties?: { write?: boolean, writeWithoutResponse?: boolean };
  readValue (): Promise<DataView>;
  writeValueWithoutResponse? (value: BufferSource): Promise<void>;
  writeValueWithResponse? (value: BufferSource): Promise<void>;
  startNotifications? (): Promise<unknown>;
}

export interface GattService {
  getCharacteristic (uuid: string): Promise<GattCharacteristic>;
}

export interface GattServer {
  readonly connected?: boolean;
  connect (): Promise<GattServer>;
  disconnect (): void;
  getPrimaryService (uuid: string): Promise<GattService>;
}

export interface BleDevice extends EventTarget {
  readonly id: string;
  readonly name?: string | null;
  readonly gatt?: GattServer;
  watchAdvertisements? (options?: { signal?: AbortSignal }): Promise<void>;
}

/** The `advertisementreceived` event, as far as this page reads it. */
export interface BleAdvertisementEvent extends Event {
  readonly device: BleDevice;
  readonly name?: string | null;
  readonly manufacturerData?: Map<number, DataView>;
}

export interface WebBluetooth extends EventTarget {
  requestDevice (options: unknown): Promise<BleDevice>;
  getAvailability? (): Promise<boolean>;
  getDevices? (): Promise<BleDevice[]>;
}

export type BluetoothSupport =
  | { supported: true }
  | { supported: false, reason: 'ios' | 'insecure' | 'iframe' | 'unsupported' }

/** A printer read through the chooser. */
export interface ChosenPrinter {
  device: BleDevice;
  /** The advertised name, `walnut-8987`. */
  name: string;
  info: BleInfo;
}

export function webBluetooth (): WebBluetooth | null {
  const nav = (typeof navigator !== 'undefined' ? navigator : null) as (Navigator & { bluetooth?: WebBluetooth }) | null
  return nav?.bluetooth ?? null
}

/** Whether this browser can look for a printer over Bluetooth at all. */
export function bluetoothSupport (): BluetoothSupport {
  const why = bluetoothWhy()
  if (why && why.kind !== 'radio-off') return { supported: false, reason: why.kind }
  return { supported: true }
}

/**
 * Whether a Bluetooth adapter is present and on, where the browser can tell.
 * `null` when it cannot.
 */
export async function bluetoothAvailable (): Promise<boolean | null> {
  const bt = webBluetooth()
  if (!bt) return false
  if (typeof bt.getAvailability !== 'function') return null
  try {
    return await bt.getAvailability()
  } catch {
    return null
  }
}

/** Devices this origin was allowed before, where the browser keeps them. */
export async function rememberedDevices (): Promise<BleDevice[]> {
  const bt = webBluetooth()
  if (!bt || typeof bt.getDevices !== 'function') return []
  try {
    return await bt.getDevices()
  } catch {
    return []
  }
}

function hex (bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** Decodes `INFO`; `null` for anything that is not a version-1 Iroh_BLE value. */
export function decodeInfo (bytes: Uint8Array): BleInfo | null {
  if (bytes.length < 38 || bytes[0] !== 1) return null
  const caps = bytes[1]
  const maxSegment = bytes[4] | (bytes[5] << 8)
  return {
    version: 1,
    maxSegment,
    endpointId: hex(bytes.slice(6, 38)),
    l2cap: (caps & 0x01) !== 0,
    writeWithResponse: (caps & 0x02) !== 0
  }
}

/**
 * Decodes Muon's manufacturer data, the value under the company id (Web
 * Bluetooth strips the id): version, flags, EndpointId prefix. `null` for
 * another version or a short value.
 */
export function decodeAdvert (data: DataView | undefined | null): BleAdvert | null {
  if (!data || data.byteLength < 10) return null
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  if (bytes[0] !== 1) return null
  const flags = bytes[1]
  return {
    unclaimed: (flags & FLAG_UNCLAIMED) !== 0,
    busy: (flags & FLAG_BUSY) !== 0,
    endpointPrefix: hex(bytes.slice(2, 10))
  }
}

/**
 * The printer's Bluetooth name as its screen shows it (KAN-12957). muon-link-ble makes it (`settings.rs`):
 *
 * - `muon-m1-maple-e5ca`, the whole name, and `walnut-8987` or `muon-walnut-8987` from an older one: "Maple · e5ca";
 * - `muon-m1-mape5ca`, the same cut to the 15 bytes an advertisement holds (three letters are not a name), and
 *   `muon-m1-e5ca`, a printer that has none yet: called by its model, "M1 · e5ca";
 * - `muon-m1-lab-printer`, a name its owner gave: "Lab Printer".
 *
 * `null` for a name that is none of these.
 */
export function displayName (localName: string | null | undefined): string | null {
  const text = (localName ?? '').trim().toLowerCase()
  const cut = /^muon-(m\d+)-(?:[a-z0-9-]{3})?(?=[a-f]*\d)([0-9a-f]{4})$/.exec(text)
  if (cut) return `${cut[1].toUpperCase()} · ${cut[2]}`
  const known = /^(?:muon-)?(?:m\d+-)?([a-z]+)-([0-9a-f]{4})$/.exec(text)
  if (known) return `${titleWords(known[1])} · ${known[2]}`
  const given = /^muon-m\d+-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(text)
  return given ? titleWords(given[1]) : null
}

/** Pauses before the 2nd to 4th GATT connect + service lookup when the server drops under it. */
export const GATT_DROP_RETRY_MS = [300, 800, 1500]

/** What the person is told when the connection keeps dropping: never the browser's DOMException text. */
export function gattDroppedMessage (advertised: string | null | undefined): string {
  const name = displayName(advertised)?.split(/\s/)[0] ?? 'The printer'
  return `${name}'s Bluetooth connection dropped. Move closer and try again; ` +
    "if it keeps happening, turn this computer's Bluetooth off and on."
}

/** The longest the radio connection itself is waited for; never the person's time choosing. */
const INFO_TIMEOUT_MS = 20_000

class InfoTimeout extends Error {}
/** No connection held: tried as often as is any use. Its words name the printer. */
export class NotReached extends Error {}

/**
 * Reads a device's `INFO` over a GATT connection this function opens, and closes unless `keep`; one that goes down, or
 * quiet, is made again (gatt.ts).
 */
export async function readInfo (device: BleDevice, pausesMs: number[] = GATT_DROP_RETRY_MS, timing?: ConnectTiming, keep = false): Promise<BleInfo> {
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const connecting = (on: boolean) => {
    clearTimeout(timer)
    if (on) timer = setTimeout(() => { expired = true; give(new InfoTimeout('Bluetooth timed out while reading printer information.')) }, INFO_TIMEOUT_MS)
  }
  let give: (error: Error) => void = () => {}
  const gaveUp = new Promise<never>((_resolve, reject) => { give = reject })
  gaveUp.catch(() => {})
  let read = false
  connecting(true)
  try {
    const info = await Promise.race([gaveUp, overGatt({
      device,
      pausesMs,
      timing,
      stopped: () => expired,
      undo: () => connecting(true),
      use: async (server, step) => {
        connecting(false)
        const service = await step('its service', server.getPrimaryService(MUON_BLE_SERVICE))
        const characteristic = await step('who it is, looked up', service.getCharacteristic(MUON_BLE_INFO))
        const value = await step('who it is, read', characteristic.readValue())
        const info = decodeInfo(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
        if (!info) throw new Error('The printer answered with an INFO value this page does not understand.')
        return info
      }
    })])
    read = true
    return info
  } catch (error) {
    throw error instanceof GattGaveUp ? new NotReached(gattDroppedMessage(device.name)) : error
  } finally {
    clearTimeout(timer)
    if (read ? !keep : expired) device.gatt?.disconnect()
  }
}

/** How long the connection a pick was read over stays up for the opening that follows: a new one is a new chance to fail. */
const KEEP_MS = 4_000
const kept = new WeakMap<BleDevice, ReturnType<typeof setTimeout>>()

function keepConnection (device: BleDevice) {
  takeConnection(device)
  kept.set(device, setTimeout(() => {
    kept.delete(device)
    device.gatt?.disconnect()
  }, KEEP_MS))
}

/** The opening takes over the connection the pick was read over, if it is still up. */
export function takeConnection (device: BleDevice): void {
  clearTimeout(kept.get(device))
  kept.delete(device)
}

/** How long the browser gets to finish pairing before INFO is read a second time. */
const INFO_RETRY_MS = 1000
/** After a first read that took longer than this, a second one would only make the person wait for the same answer. */
const INFO_AGAIN_WITHIN_MS = 6_000

/**
 * `readInfo`, once more after a pause when the first read fails at the GATT
 * connection. Right after the browser's Pair step the device can refuse its
 * first connection; the person then had to click Connect over Bluetooth a
 * second time (KAN-1396). An INFO value this page cannot read is not retried.
 */
async function readInfoAfterPairing (device: BleDevice, timing?: ConnectTiming): Promise<BleInfo> {
  const started = Date.now()
  try {
    return await readInfo(device, undefined, timing, true)
  } catch (error) {
    if (error instanceof InfoTimeout || /INFO value/.test((error as Error)?.message ?? '') || Date.now() - started > INFO_AGAIN_WITHIN_MS) throw error
    await new Promise(resolve => setTimeout(resolve, INFO_RETRY_MS))
    return readInfo(device, undefined, timing, true)
  }
}

/** Which printer a chooser is for (KAN-2470). Neither field: every Muon printer. */
export interface ChooserTarget {
  /** The printer's Iroh EndpointId (64 hex); only its first 8 bytes are matched. */
  endpointId?: string | null;
  /** The advertised short name, `walnut-8987`, matched exactly. */
  name?: string | null;
}

/**
 * The 10 bytes an advertisement's manufacturer data starts with for this
 * EndpointId, and the mask that ignores the two flag bytes: the layout
 * `decodeAdvert` reads (bytes 2 to 9 are the EndpointId's first 8 bytes).
 * `null` when the id is not at least 16 hex characters.
 */
export function advertMatch (endpointId: string): { dataPrefix: Uint8Array, mask: Uint8Array } | null {
  const id = endpointId.trim().toLowerCase()
  if (!/^[0-9a-f]{16}/.test(id)) return null
  const dataPrefix = new Uint8Array(10)
  const mask = new Uint8Array(10)
  for (let i = 0; i < 8; i++) {
    dataPrefix[2 + i] = parseInt(id.slice(i * 2, i * 2 + 2), 16)
    mask[2 + i] = 0xff
  }
  return { dataPrefix, mask }
}

/**
 * The options for `requestDevice`. One filter, always with the Muon service
 * (a filter's fields are ANDed): with an EndpointId it also matches that
 * printer's manufacturer data, whatever its flags say; with only a name, that
 * name; with neither, every Muon printer.
 */
export function chooserOptions (target?: ChooserTarget | null): Record<string, unknown> {
  const filter: Record<string, unknown> = { services: [MUON_BLE_SERVICE] }
  const match = target?.endpointId ? advertMatch(target.endpointId) : null
  if (match) {
    filter.manufacturerData = [{ companyIdentifier: MUON_BLE_COMPANY_ID, dataPrefix: match.dataPrefix, mask: match.mask }]
  } else if (target?.name) {
    filter.name = target.name
  }
  return { filters: [filter], optionalManufacturerData: [MUON_BLE_COMPANY_ID] }
}

/**
 * Opens the browser's chooser for Muon3D printers and reads the chosen one's
 * `INFO`. Must run from a click, with nothing awaited before it. With a
 * target the chooser lists only that printer.
 *
 * Rejects with the browser's `NotFoundError` when the person closes the
 * chooser, which callers treat as "nothing chosen", not as a failure.
 */
export async function choosePrinter (target?: ChooserTarget | null): Promise<ChosenPrinter> {
  const bt = webBluetooth()
  if (!bt) throw new Error('This browser has no Web Bluetooth.')
  const timing = ConnectTiming.chooser()
  bluetoothStep("the browser's list of printers", 'opened', true)
  const device = await bt.requestDevice(chooserOptions(target))
  bluetoothStep('chosen', device.name ?? 'a device with no name')
  timing?.end('chooser')
  const info = await readInfoAfterPairing(device, timing)
  keepConnection(device)
  timing?.picked(device)
  return { device, name: device.name ?? '', info }
}

/** True when the person dismissed the chooser. */
export function chooserDismissed (error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'NotFoundError'
}
