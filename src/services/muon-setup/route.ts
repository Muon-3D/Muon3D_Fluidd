/**
 * Which way set-up reaches a new printer (KAN-9493).
 *
 * A printer takes its set-up from two places only: a page at its own address, and Bluetooth. `createSetupClient` talks to
 * the page's own origin, which is right when the printer served this page (its hotspot, KAN-9302, or its address). On
 * hosted Control (app.muon3d.com, control.muon3d.com), and on another printer's page, set-up has to get to the NEW
 * printer some other way:
 *
 *  1. Bluetooth, where the browser has it (BluetoothSetupDialog, which has the person look at the printer's screen first);
 *  2. the printer's own Wi-Fi, which a new printer always has. `lan` says that the printer is on this network as well: its
 *     address comes from the nearby list the console gives, the LAN search, or the printer Control was just opened on, each
 *     one proven to be this printer by its /server/muon/identity suffix. It is read there (its name, its Wi-Fi) and gets
 *     the emergency stop, but no set-up: the printer refuses that from any page but its own, and Control sends nobody to
 *     one printer's address (KAN-14059).
 *
 * Never the cloud relay: a printer that is not set up has no account to relay for.
 */
import { CONSOLE_ORIGINS } from '@/services/muon-cloud/api'
import { discoveryState, isOwnHotspot, lanFetch, nearbyHost, refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import { createSetupClient, setupClient, type SetupClient } from './client'
import { notYet } from './waiting'

/** The identity look is short: a printer that does not answer is not in the way. */
export const IDENTITY_TIMEOUT_MS = 3000

export type SetupRoute =
  /** The printer served this page: its own origin. `suffix` is what it said it is, '' when it did not say. */
  | { kind: 'origin', suffix: string }
  /** A printer on this network, proven to be the one asked for. */
  | { kind: 'lan', origin: string, suffix: string }
  /** Bluetooth: a printer already heard or held, or null to ask the browser's chooser when the person starts. */
  | { kind: 'bluetooth', printer: NearbyPrinter | null, lan?: { origin: string, suffix: string } }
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

/**
 * The printer's identity suffix from `<origin>/server/muon/identity`, or '' for any error, timeout, abort or missing
 * field. `origin` is '' for the page's own origin.
 */
export async function readIdentity (origin: string, options: { fetchImpl?: Fetch, signal?: AbortSignal, timeoutMs?: number } = {}): Promise<string> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, options.timeoutMs ?? IDENTITY_TIMEOUT_MS)
  if (options.signal?.aborted) abort()
  else options.signal?.addEventListener('abort', abort, { once: true })
  try {
    const doFetch = options.fetchImpl ?? ((url, init) => window.fetch(url, init))
    const response = await doFetch(`${origin}/server/muon/identity`, { credentials: 'omit', cache: 'no-store', signal: controller.signal })
    if (!response.ok) return ''
    const body = await response.json()
    const suffix = (body?.result ?? body)?.suffix
    return typeof suffix === 'string' && /^[0-9a-fA-F]{4}$/.test(suffix.trim()) ? suffix.trim() : ''
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
  }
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

/** LAN origins that could be printer `id`, best first: its secure name, then addresses on this network. Never the hotspot's own. */
export function lanCandidates (id: string, sources: RouteSources = {}): string[] {
  const want = id.trim().toLowerCase()
  const out: string[] = []
  // Control was just opened on it: that is where it answers.
  if (notYet.suffix.toLowerCase() === want && /^https?:/.test(notYet.apiUrl)) out.push(notYet.apiUrl.replace(/\/+$/, ''))
  for (const p of (sources.cloud ?? (() => discoveryState.cloud))()) {
    if (suffixOf(p.name) !== want) continue
    if (p.secureName) out.push(`https://${p.secureName}`)
    const host = nearbyHost(p.localAddrs)
    if (host) out.push(`http://${host}`)
  }
  for (const p of (sources.found ?? (() => discoveryState.found))()) {
    if (suffixOf(p.name) !== want || isOwnHotspot(p.host)) continue
    out.push(p.apiUrl)
  }
  return [...new Set(out)]
}

/** A Bluetooth sighting that is printer `id` (its advertised name ends in the suffix). */
export function bluetoothPrinterFor (id: string, sources: RouteSources = {}): NearbyPrinter | null {
  const want = id.trim().toLowerCase()
  return (sources.bluetooth ?? (() => nearbyState?.printers ?? []))().find(p => suffixOf(p.localName) === want || suffixOf(p.display) === want) ?? null
}

/**
 * Where to set up printer `id` from this page. The page's own printer: here. Any other: Bluetooth, a printer that is heard
 * before the browser's chooser, and without Bluetooth its own Wi-Fi. `signal` ends the look (the page went away).
 */
export async function resolveSetupRoute (id: string, signal?: AbortSignal, sources: RouteSources = {}): Promise<SetupRoute> {
  const hosted = (sources.hosted ?? hostedPage)()
  const own = hosted ? '' : await readIdentity('', { fetchImpl: sources.fetchImpl, signal, timeoutMs: sources.timeoutMs })
  const here: SetupRoute | null = hosted ? null : { kind: 'origin', suffix: own }
  // The page's own printer, or one that does not say who it is: this page is the only way there is to know of.
  if (here && (!own || sameSuffix(own, id))) return here

  // The console's nearby list: printers behind this browser's public address, linked or not. A failure is an empty list.
  if (hosted) await (sources.refresh ?? (() => refreshCloudNearby()))().catch(() => undefined)
  if (signal?.aborted) return { kind: 'none' }
  const fetchImpl: Fetch = sources.fetchImpl ?? ((url, init) => lanFetch(url, init))
  const candidates = lanCandidates(id, sources)
  const proven = await Promise.all(candidates.map(async origin => ({ origin, suffix: await readIdentity(origin, { fetchImpl, signal, timeoutMs: sources.timeoutMs }) })))
  const lan = proven.find(p => sameSuffix(p.suffix, id))

  const heard = bluetoothPrinterFor(id, sources)
  // The address that was proven is kept beside Bluetooth: the stop goes there too.
  const also = lan ? { lan: { origin: lan.origin, suffix: lan.suffix } } : {}
  if (heard) return { kind: 'bluetooth', printer: heard, ...also }
  // On another printer's page the chooser is no better guess than saying whose page it is.
  if (hosted && (sources.bluetoothSupported ?? (() => bluetoothSupport().supported))()) return { kind: 'bluetooth', printer: null, ...also }
  if (lan) return { kind: 'lan', origin: lan.origin, suffix: lan.suffix }
  return here ?? { kind: 'none' }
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
