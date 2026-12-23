/**
 * Which way set-up reaches a new printer (KAN-9493).
 *
 * `createSetupClient` and the identity read talk to the page's own origin, which is right only when the printer
 * served this page (the hotspot, KAN-9302). On hosted Control (app.muon3d.com, control.muon3d.com) the page's origin
 * is the console, not the printer, so set-up must go to the NEW printer some other way:
 *
 *  1. its LAN address: its own secure name or its address on this network, from the nearby list the console gives and
 *     the LAN search, each one proven to be this printer by its /server/muon/identity suffix;
 *  2. else Bluetooth, through the existing Bluetooth set-up (BluetoothSetupDialog, which compares the code on the
 *     printer's screen first).
 *
 * Never the cloud relay: a printer that is not set up has no account to relay for.
 */
import { plainAddress } from '@/services/printer-credentials'
import { CONSOLE_ORIGINS } from '@/services/muon-cloud/api'
import { discoveryState, isOwnHotspot, lanFetch, nearbyHost, refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import { createSetupClient, setupClient, type SetupClient } from './client'

/** The identity look is short: a printer that does not answer is not in the way. */
export const IDENTITY_TIMEOUT_MS = 3000

export type SetupRoute =
  /** The printer served this page: its own origin. `suffix` is what it said it is, '' when it did not say. */
  | { kind: 'origin', suffix: string, endpointId?: string }
  /** A printer on this network, proven to be the one asked for. */
  | { kind: 'lan', origin: string, suffix: string }
  /** Bluetooth: a printer already heard or held, or null to ask the browser's chooser when the person starts. */
  | { kind: 'bluetooth', printer: NearbyPrinter | null }
  /** Hosted, and nothing reached the printer. */
  | { kind: 'none' }

/** Whether the page is a console, not a printer. */
export function hostedPage (origin: string = window.location.origin): boolean {
  return CONSOLE_ORIGINS.includes(origin)
}

/** The 4-hex suffix a printer's name ends in: "Boxwood · 367A", "walnut-8987", "muon-boxwood-367a.local". '' when none. */
export function suffixOf (name: string | null | undefined): string {
  const match = /(?:^|[^0-9a-z])([0-9a-f]{4})(?:\.local)?\s*$/i.exec((name ?? '').trim())
  return match ? match[1].toLowerCase() : ''
}

export const sameSuffix = (a: string, b: string): boolean => a !== '' && a.toLowerCase() === b.trim().toLowerCase()

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** The start of an EndpointId, as the printer's QR code carries it (`/new?p=`). */
export const ENDPOINT_PREFIX = /^[0-9a-f]{16}$/i

export interface PrinterIdentity { suffix: string, endpointId: string }

/**
 * Whether this printer is the one asked for: by the 4-hex suffix of its name, or by the 16 first digits of its
 * EndpointId. An unknown field never matches.
 */
export const isAsked = (asked: string, identity: PrinterIdentity): boolean =>
  ENDPOINT_PREFIX.test(asked)
    ? identity.endpointId.toLowerCase().startsWith(asked.toLowerCase())
    : sameSuffix(identity.suffix, asked)

/**
 * The printer's identity from `<origin>/server/muon/identity`; each field is '' for any error, timeout, abort or
 * missing field. `origin` is '' for the page's own origin.
 */
export async function readPrinterIdentity (origin: string, options: { fetchImpl?: Fetch, signal?: AbortSignal, timeoutMs?: number } = {}): Promise<PrinterIdentity> {
  const none = { suffix: '', endpointId: '' }
  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, options.timeoutMs ?? IDENTITY_TIMEOUT_MS)
  if (options.signal?.aborted) abort()
  else options.signal?.addEventListener('abort', abort, { once: true })
  try {
    const doFetch = options.fetchImpl ?? ((url, init) => window.fetch(url, init))
    const response = await doFetch(`${origin}/server/muon/identity`, { credentials: 'omit', cache: 'no-store', signal: controller.signal })
    if (!response.ok) return none
    const body = await response.json()
    const { suffix, endpoint_id: endpointId } = body?.result ?? body ?? {}
    return {
      suffix: typeof suffix === 'string' && /^[0-9a-fA-F]{4}$/.test(suffix.trim()) ? suffix.trim() : '',
      endpointId: typeof endpointId === 'string' && /^[0-9a-fA-F]{64}$/.test(endpointId) ? endpointId.toLowerCase() : ''
    }
  } catch {
    return none
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
  }
}

/** The suffix alone, '' when unknown. */
export async function readIdentity (origin: string, options: { fetchImpl?: Fetch, signal?: AbortSignal, timeoutMs?: number } = {}): Promise<string> {
  return (await readPrinterIdentity(origin, options)).suffix
}

/** What the route is chosen from; the defaults are the live lists. */
export interface RouteSources {
  cloud?: () => typeof discoveryState.cloud;
  found?: () => typeof discoveryState.found;
  bluetooth?: () => NearbyPrinter[];
  bluetoothSupported?: () => boolean;
  refresh?: () => Promise<unknown>;
  fetchImpl?: Fetch;
  hosted?: () => boolean;
  timeoutMs?: number;
}

/** LAN origins that could be printer `id` (suffix or EndpointId start), best first: its secure name, then addresses on this network. Never the hotspot's own. */
export function lanCandidates (id: string, sources: RouteSources = {}): string[] {
  const want = id.trim().toLowerCase()
  if (!want) return []
  const byId = ENDPOINT_PREFIX.test(want)
  const out: string[] = []
  for (const p of (sources.cloud ?? (() => discoveryState.cloud))()) {
    if (byId ? !p.printerId.toLowerCase().startsWith(want) : suffixOf(p.name) !== want) continue
    if (p.secureName) out.push(`https://${p.secureName}`)
    const host = nearbyHost(p.localAddrs)
    if (host) out.push(`http://${host}`)
  }
  for (const p of (sources.found ?? (() => discoveryState.found))()) {
    if ((byId ? !p.endpointId?.toLowerCase().startsWith(want) : suffixOf(p.name) !== want) || isOwnHotspot(p.host)) continue
    out.push(p.apiUrl)
  }
  return [...new Set(out)]
}

/** A Bluetooth sighting that is printer `id` (its advertised name ends in the suffix). */
export function bluetoothPrinterFor (id: string, sources: RouteSources = {}): NearbyPrinter | null {
  const want = id.trim().toLowerCase()
  if (!want) return null
  return (sources.bluetooth ?? (() => nearbyState.printers))().find(p => ENDPOINT_PREFIX.test(want)
    ? (p.endpointId?.toLowerCase().startsWith(want) ?? false) || p.advert?.endpointPrefix === want
    : suffixOf(p.localName) === want || suffixOf(p.display) === want) ?? null
}

/**
 * Where to set up printer `id` from this page. Printer-served: the page's own origin, as it always was. Hosted: the
 * LAN by secure name, then Bluetooth, then the LAN at a plain address. `signal` ends the look (the page went away).
 */
export async function resolveSetupRoute (id: string, signal?: AbortSignal, sources: RouteSources = {}): Promise<SetupRoute> {
  const hosted = (sources.hosted ?? hostedPage)()
  if (!hosted) {
    const own = await readPrinterIdentity('', { fetchImpl: sources.fetchImpl, signal, timeoutMs: sources.timeoutMs })
    return { kind: 'origin', suffix: own.suffix, ...(own.endpointId ? { endpointId: own.endpointId } : {}) }
  }

  // The console's nearby list: printers behind this browser's public address, linked or not. A failure is an empty list.
  await (sources.refresh ?? (() => refreshCloudNearby()))().catch(() => undefined)
  if (signal?.aborted) return { kind: 'none' }
  const fetchImpl: Fetch = sources.fetchImpl ?? ((url, init) => lanFetch(url, init))
  const candidates = lanCandidates(id, sources)
  const proven = await Promise.all(candidates.map(async origin => ({ origin, identity: await readPrinterIdentity(origin, { fetchImpl, signal, timeoutMs: sources.timeoutMs }) })))
  const lan = proven.find(p => isAsked(id, p.identity))
  const viaLan = (): SetupRoute | null => lan ? { kind: 'lan', origin: lan.origin, suffix: lan.identity.suffix } : null
  // A secure name carries set-up whole. A plain address carries the Wi-Fi password readably (the person is asked first,
  // KAN-12698), so Bluetooth, which is encrypted, goes before it; it is still there for a browser with no Bluetooth.
  if (lan && !plainAddress(lan.origin)) return viaLan()!

  // Bluetooth goes first only when this printer is heard, or when no LAN printer was found: support alone is not a reason
  // to leave a printer that is already there.
  const heard = bluetoothPrinterFor(id, sources)
  if (heard) return { kind: 'bluetooth', printer: heard }
  const found = viaLan()
  if (found) return found
  if ((sources.bluetoothSupported ?? (() => bluetoothSupport().supported))()) return { kind: 'bluetooth', printer: null }
  return { kind: 'none' }
}

const lanClients = new Map<string, SetupClient>()

/** The set-up client for a route that has a plain origin: the page's own, or the printer's LAN address. */
export function setupClientFor (route: SetupRoute | null): SetupClient {
  if (route?.kind !== 'lan') return setupClient()
  let client = lanClients.get(route.origin)
  if (!client) {
    client = createSetupClient({ origin: route.origin, fetchImpl: (input, init) => lanFetch(String(input), init) })
    lanClients.set(route.origin, client)
  }
  return client
}
