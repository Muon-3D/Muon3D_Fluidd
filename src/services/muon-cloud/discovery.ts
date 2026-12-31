/**
 * Finds Muon3D printers on the network this browser is on.
 *
 * A browser cannot browse mDNS, so this asks addresses directly. Every M1
 * answers `GET /server/muon/identity` on port 80. The search goes in order:
 * the printers Fluidd already knows, then the /24 networks those printers sit
 * on, then the common home networks whose gateway (.1 or .254) answers
 * quickly, then the Windows hotspot network. A network where nobody answers
 * takes its time: only so many unanswered asks are out at once (ask-budget.ts).
 *
 * The printer that serves the page hears the others announce themselves, and
 * keeps a list of them. Where it has one, a search that starts by itself asks
 * the printers known and listed and ends there; the networks are gone through
 * only when a person presses for it (KAN-14152).
 *
 * An address nobody holds and an address on a network the browser has no route
 * to both just time out, so only a gateway that answers says that a network is
 * there. On a Windows hotspot the gateway is this machine, and its firewall
 * drops the probe, so that network is swept without the check.
 *
 * The sweep is bounded by what it leaves behind, not by its pace: an address
 * that does not answer keeps its connections long after the probe was given up,
 * and once the browser's total is used up later probes are never sent, so a
 * printer that answers in 60 ms is missed (seen 2026-09-23, measured KAN-14142).
 *
 * A page served over HTTPS may use plain HTTP and WebSockets on the LAN only
 * in Chromium, and only after the person allows "look for devices on your
 * local network". Chrome asks once, at the first local request. Measured on
 * 2026-09-24 in Chrome 153 from app.muon3d.com: fetch and ws:// to a private
 * address both worked, with or without `targetAddressSpace: 'local'`, so
 * Fluidd connects to a printer on the LAN from the HTTPS site as it does
 * from the printer's own page. The sweep still declares it. Other browsers
 * block those requests as mixed content, and the sweep finds nothing there.
 *
 * The Muon3D service fills that gap in any browser: it lists the printers
 * that connect to it from this browser's public address
 * (`refreshCloudNearby`), linked or not.
 */
import { normalId } from './ids'
import { wasJustUnlinked } from './just-unlinked'
import Vue from 'vue'
import { serialFromIdentity } from '@/services/settings/general'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { cloudApi } from './api'
import { onAccountCleared } from './account-events'
import { isPrivateIpv4, parseWt } from './wt'
import type { WtNearby } from './wt'
import { heldByAccount } from './endpoint-hooks'
import { plainWays } from './known-addresses'
import { isOwnHotspot } from './private-address'
import { GENERIC_SCAN_NETWORK } from './scan-network'
import { STATUS_QUERY, statusFrom, type PrinterStatus } from './status'
import { noteReading } from '@/services/control/restarts'
import { onOpenStarted } from '@/services/printer-pages/generation'
import { onStopPressed } from '@/services/print-start/interrupt'
import { evenly, hangingHosts, MOST_FOR_RANGES, MOST_HELD, takeAskAnyway, untilAsk, type Ask } from './ask-budget'
import { firstMatch, lnaSupported, plainUrl, type FirstMatch } from './ways-in'

export { isOwnHotspot }

export interface LanLinkStatus {
  /**
   * muon-link's `LinkPhase`, plus two this browser adds: `unsupported` when
   * the printer's Moonraker has no `/server/muon/link` (its MuonOS predates the
   * account link), and `unreachable` when the status could not be read at all.
   */
  phase: 'unavailable' | 'unlinked' | 'connecting' | 'code' | 'offer' | 'linked' | 'failed' |
    'unsupported' | 'unreachable' | string;
  account?: string;
  code?: string;
  /** While in the `code` phase: when the code runs out, Unix seconds (the panel reads the same field). Null: none kept. */
  expires_at?: number | null;
  message?: string;
}

/** A printer the Muon3D service sees behind this browser's public address. */
export interface CloudNearbyPrinter {
  /** Only the local identity check writes this, for the lifetime of this list. */
  identityAt?: number;
  identityCheck?: 'checking' | 'answered' | 'silent';
  /** Only from a matching printer identity, never inferred from account membership. */
  setup?: string;
  access?: 'open' | 'locked' | 'yours';
  printerId: string;
  name: string;
  model: string;
  /** Some account has linked it: this one's, or another's. */
  linked: boolean;
  /** Its addresses on this network, for opening it locally. */
  localAddrs: string[];
  /** Its own HTTPS name, `<label>.<zone>`, when it holds a certificate (KAN-5459). Absent from an older console. */
  secureName?: string | null;
  /** Its WebTransport listener on this network (KAN-9628): port and pinned certificate hashes. Absent or null: none. */
  wt?: WtNearby | null;
  /** A locked printer's ways, for the emergency stop alone (KAN-12749): never shown, never used to connect. */
  stopAt?: Pick<CloudNearbyPrinter, 'localAddrs' | 'secureName' | 'wt'>;
}

export interface LanPrinter {
  setup?: string;
  /** The four characters its set-up page is named by. */
  suffix?: string;
  /** Identity for matching a LAN reply when older firmware omits the endpoint ID. */
  serial?: string;
  /** Duration of this search up to the first answer, never a later health refresh. */
  answerMs?: number;
  /** The address the printer answered on last. */
  host: string;
  /**
   * Every address it answered on in this search: an IP, its name, its name
   * with `.local`. A saved printer matches on any of them.
   */
  aliases?: string[];
  /** What Fluidd connects to for this printer. */
  apiUrl: string;
  /** "Boxwood · 367A". */
  name: string;
  /**
   * The Iroh EndpointId it publishes (KAN-403), or null from older software.
   * The service names a printer by the same id, so this is what joins a
   * printer found here to the one in the account. It is a match key, not
   * proof: the Iroh handshake proves the key when the printer is opened
   * through the service.
   */
  endpointId: string | null;
  /**
   * Its own `.local` name, `muon-boxwood-367a.local`, worked out from what it
   * reports about itself. A guess until it answers there: a printer that
   * predates the naming rule (KAN-357) has another hostname.
   */
  mdnsHost?: string | null;
  link: LanLinkStatus;
  /** What the printer says of how it lets strangers in (D-166); only the exact word "open" counts. */
  entry?: 'open' | 'protected';
  /** How it answered the last health check, when it was asked. */
  health?: LanHealth;
}

/**
 * A printer's state as read over the network:
 * - `ready`, `printing`, `paused`: Klipper is running.
 * - `error`: Klipper is shut down, in error or still starting.
 * - `locked`: it answered, but wants a sign-in or refused this browser.
 */
export interface LanHealth {
  state: 'ready' | 'printing' | 'paused' | 'error' | 'locked';
  message?: string;
  checkedAt: number;
  /**
   * Everything its card shows, read in the same request: the job, progress,
   * temperatures and what's loaded. Absent when the printer refused.
   */
  status?: PrinterStatus;
}

/** Networks worth trying when nothing else says where the printers are. */
const COMMON_NETWORKS = [
  '192.168.1', '192.168.0', '10.0.0', '192.168.4', '192.168.68', '192.168.86',
  '192.168.2', '192.168.10', '10.0.1', '172.20.10', '192.168.43', '10.42.0'
]

/** Windows Mobile Hotspot always uses this network, with this machine as .1. */
const WINDOWS_HOTSPOT_NETWORK = '192.168.137'

const PROBE_TIMEOUT_MS = 3000
const ADDRESS_TIMEOUT_MS = 8000
const GATEWAY_TIMEOUT_MS = 1500
const GATEWAY_ANSWERS_WITHIN_MS = 900
/**
 * At most this many probes are waited for at once (KAN-2724). That alone does
 * not bound the connections: a silent address keeps its two long after the
 * probe's time is up, whatever the page does (KAN-14142). What bounds them is
 * the book of unanswered asks (ask-budget.ts).
 */
const CONCURRENCY = 16
/**
 * How long one address of the range sweep gets. A Muon printer on the same
 * network answers its identity in well under a second; the printers already
 * saved keep the longer `PROBE_TIMEOUT_MS`.
 */
const RANGE_PROBE_TIMEOUT_MS = 1500
const FRESH_FOR_MS = 60_000

export const discoveryState = Vue.observable({
  scanning: false,
  startedAt: 0,
  /** Last LAN answers survive the loss of a route, only for this browser session. */
  lastContact: {} as Record<string, number>,
  lastJob: {} as Record<string, { idle: boolean, at: number }>,
  /** The network being swept now, for the progress line. */
  network: '' as string,
  /** How far the sweep of the networks is: addresses asked, of how many so far known to be asked. */
  asked: 0,
  toAsk: 0,
  /** An automatic search was asked for while the open printer was not connected: it runs once it is. */
  waiting: false,
  /** How many other printers the serving printer says it hears; null when it keeps no list (an older one). */
  heard: null as number | null,
  /** The last search that was through had gone through whole networks, not only through the printers known and listed. */
  whole: false,
  /** How many known printers the last search could not ask, for want of a place. */
  missed: 0,
  found: [] as LanPrinter[],
  /** From the service, which works on an HTTPS page too. */
  cloud: [] as CloudNearbyPrinter[],
  /**
   * What `cloud` last said of each printer, newest first, whether or not it still names it, until the network or the
   * account changes (KAN-14122). For the emergency stop alone (stop-ways.ts): never shown, and never used to connect.
   */
  lastListed: [] as CloudNearbyPrinter[],
  /** When `cloud` was last read from the service, ms; 0 when nothing was read or it was emptied. It lapses (local-presence.ts). */
  cloudAt: 0,
  cloudChecked: false,
  /** The service could not be asked the last time: an empty `cloud` then says nothing about this network. */
  cloudFailed: false,
  finishedAt: 0,
  /**
   * Set when this browser will not let this page reach printers by IP
   * address (`pageBlocksLanIpv4`), with the page's own printer by IP address
   * as the way round it.
   */
  blockedByPage: false,
  /** Saved printers whose last status read failed on the https page (KAN-9445): host (EndpointId for a plain address), and when. A success clears it. */
  unread: {} as Record<string, number>,
  /** The browser's local network access for this page, as last looked at; null before the first look (KAN-12442). */
  lanAccess: null as PermissionState | 'unknown' | null
})

/** Letters and digits only, lower case: "Boxwood · 367A" and "Muon-boxwood-367a" both contain "boxwood367a". */
function nameKey (name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Whether a printer found on the LAN is the same one the service reported. */
export function sameNamedPrinter (a: string, b: string) {
  const x = nameKey(a)
  const y = nameKey(b)
  return !!x && !!y && (x.includes(y) || y.includes(x))
}

/**
 * Whether a printer found on the LAN is the one the service names `printerId`
 * (also called `name`). The EndpointId decides when the printer published
 * one; the name is the fallback for software that predates it.
 */
export function sameLanPrinter (lan: LanPrinter, printerId: string, name: string) {
  if (lan.endpointId) return lan.endpointId === printerId
  return sameNamedPrinter(lan.name, name)
}

let nearbyAccount = 0
/** Moves when the network changes, so a read begun on the old network is not taken for the new one. */
let nearbyEpoch = 0
// A saved page can use a read already under way. Explicit refreshes always start their own.
let nearbyReads = 0
// A saved page must never overwrite a later explicit refresh, even if the latter finishes first.
let explicitRead = 0

onAccountCleared(() => {
  const account = ++nearbyAccount
  nearbyReads = 0
  discoveryState.cloudFailed = false
  discoveryState.lastContact = {}
  discoveryState.lastJob = {}
  discoveryState.cloud = []
  discoveryState.lastListed = []
  discoveryState.cloudAt = 0
  discoveryState.cloudChecked = false
  // The session installs the next token synchronously after notifying the listeners.
  Promise.resolve().then(() => {
    if (account === nearbyAccount) return refreshCloudNearby()
  })
})

/** The longest anything waits for the service's nearby list before it decides (KAN-9478). */
export const NEARBY_WAIT_MS = 5000
const watcher = new Vue()

/** Resolves once the service's nearby list has been read, or after `ms`: a slow service never holds the page for good. */
export function nearbyKnown (ms = NEARBY_WAIT_MS, enough = () => false): Promise<void> {
  const ready = () => discoveryState.cloudChecked || enough()
  if (ready()) return Promise.resolve()
  return new Promise(resolve => {
    const done = () => { stop(); clearTimeout(timer); resolve() }
    const stop = watcher.$watch(ready, checked => { if (checked) done() })
    const timer = setTimeout(done, ms)
  })
}

type NearbyRow = Awaited<ReturnType<typeof cloudApi.nearby>>['printers'][number]

function toCloudNearby (p: NearbyRow): CloudNearbyPrinter {
  const locked = p.access === 'locked'
  const ways = { localAddrs: p.local_addrs ?? [], secureName: p.secure_name ?? null, wt: parseWt(p.wt) }
  return {
    printerId: p.printer_id,
    access: p.access,
    name: p.name,
    model: p.model,
    linked: !!p.linked,
    ...(locked ? { localAddrs: [], secureName: null, wt: null, stopAt: ways } : ways)
  }
}

/**
 * Joins the IPv4 and IPv6 answers by `printer_id` (KAN-9651). The IPv4 row wins where both name a printer; its
 * addresses are joined by the IPv6 row's, and a secure name it lacks is taken from the other.
 */
export function mergeNearby (v4: NearbyRow[], v6: NearbyRow[]): NearbyRow[] {
  const byId = new Map<string, NearbyRow>()
  for (const row of [...v4, ...v6]) {
    const seen = byId.get(row.printer_id)
    if (!seen) {
      byId.set(row.printer_id, { ...row, local_addrs: [...new Set(row.local_addrs ?? [])] })
      continue
    }
    // IPv6 is anonymous. Keep the authenticated answer when it has access.
    seen.access ??= row.access
    if (seen.access === 'locked') continue
    seen.local_addrs = [...new Set([...(seen.local_addrs ?? []), ...(row.local_addrs ?? [])])]
    if (!seen.secure_name && row.secure_name) seen.secure_name = row.secure_name
    if (!seen.wt && row.wt) seen.wt = row.wt
  }
  return [...byId.values()]
}

/** The IPv6 answer, or none: it never throws, and a missing or failing host is no answer. */
async function nearbyOverIpv6 (): Promise<NearbyRow[]> {
  try {
    return (await cloudApi.nearby6?.())?.printers ?? []
  } catch {
    return []
  }
}

/** The most printers `lastListed` holds. */
export const LAST_LISTED_MOST = 64

/** Keeps what a list that was read says of each printer, in place of all that an older one said of it. */
function keepListed (rows: CloudNearbyPrinter[]) {
  const named = new Set(rows.map(p => p.printerId))
  discoveryState.lastListed = [...rows, ...discoveryState.lastListed.filter(p => !named.has(p.printerId))].slice(0, LAST_LISTED_MOST)
}

/**
 * Asks the Muon3D service which printers, linked or not, share this browser's network, over IPv4 and, best effort,
 * IPv6 (KAN-9651). The IPv4 rows are shown as they arrive; the IPv6 ones are added when they do.
 */
export async function refreshCloudNearby ({ ifUnknown = false } = {}) {
  if (ifUnknown && (discoveryState.cloudChecked || nearbyReads)) return
  nearbyReads++
  const read = ifUnknown ? explicitRead : ++explicitRead
  const account = nearbyAccount
  // An answer that was on its way when the network changed describes the old network: it is dropped.
  const epoch = nearbyEpoch
  const sameNetwork = () => account === nearbyAccount && epoch === nearbyEpoch
  const current = () => sameNetwork() && (!ifUnknown || read === explicitRead)
  const over6 = nearbyOverIpv6()
  let rows4: NearbyRow[] = []
  try {
    const { printers } = await cloudApi.nearby()
    if (!current()) {
      if (sameNetwork()) nearbyReads--
      return
    }
    rows4 = printers
    discoveryState.cloud = printers.map(toCloudNearby)
    keepListed(discoveryState.cloud)
    discoveryState.cloudAt = Date.now()
    discoveryState.cloudFailed = false
    for (const p of discoveryState.cloud) foundThroughService(p, account).catch(() => {})
  } catch {
    if (current()) {
      discoveryState.cloud = []
      discoveryState.cloudAt = 0
      discoveryState.cloudFailed = true
    }
  } finally {
    if (current() && !ifUnknown) discoveryState.cloudChecked = true
  }
  const rows6 = await over6
  if (sameNetwork()) nearbyReads--
  if (!current()) return
  if (rows6.length) {
    const known = new Set(discoveryState.cloud.map(p => p.printerId))
    discoveryState.cloud = mergeNearby(rows4, rows6).map(toCloudNearby)
    keepListed(discoveryState.cloud)
    discoveryState.cloudAt = Date.now()
    for (const p of discoveryState.cloud) if (!known.has(p.printerId)) foundThroughService(p, account).catch(() => {})
  }
  // KAN-14760: the saved page can use a route at once, but cannot rule one out on a
  // failed read or while the second answer is still on its way.
  if (ifUnknown && !discoveryState.cloudFailed) discoveryState.cloudChecked = true
}

/**
 * Puts the address this browser can reach first. A printer reports every
 * address it holds, and that includes its own hotspot (10.42.0.1 on an M1),
 * which only a device joined to that hotspot can use. Measured on boxwood,
 * 2026-09-24: the hotspot address came first.
 */
async function reachableFirst (printer: CloudNearbyPrinter, account: number): Promise<string | null> {
  const answers = await Promise.all(printer.localAddrs.map(async host => {
    const ask = await untilAsk(host, { patience: 2500 })
    if (!ask) return false
    try {
      await getJson(`${apiUrlFor(host)}/server/muon/identity`, ask, {}, 2500)
      return true
    } catch {
      return false
    }
  }))
  const i = answers.indexOf(true)
  if (i < 0 || account !== nearbyAccount) return null
  const current = discoveryState.cloud.find(c => c.printerId === printer.printerId)
  if (current && i > 0) {
    const addrs = [...printer.localAddrs]
    const [host] = addrs.splice(i, 1)
    current.localAddrs = [host, ...addrs]
  }
  return printer.localAddrs[i]
}

/**
 * A printer the service says shares this network, read at once rather than
 * when the sweep reaches its network (up to half a minute later): its card
 * then says what it is doing straight away (14 Oct 2026: Walnut, printing,
 * showed only its name until it was opened).
 */
async function foundThroughService (printer: CloudNearbyPrinter, account: number) {
  if (pageIsSecure() || printer.access === 'locked') return
  if (discoveryState.found.some(l => l.endpointId === printer.printerId)) return
  const host = printer.localAddrs.length > 1 ? await reachableFirst(printer, account) : printer.localAddrs[0]
  if (account !== nearbyAccount || !host || discoveryState.found.some(l => l.endpointId === printer.printerId)) return
  const ask = await untilAsk(host, { patience: PROBE_TIMEOUT_MS })
  const found = ask && await probe(ask)
  if (found && account === nearbyAccount) remember(found)
}

/**
 * A printer's own `.local` name from the parts `/server/muon/identity`
 * reports. The hostname is `Muon-<name>-<suffix>`, built from the serial by
 * the same rule as the name (KAN-357), so it stays put when the owner renames
 * the printer: `derived_name` is the serial's name, not the owner's.
 */
export function mdnsHostFor (identity: any): string | null {
  const name = typeof identity?.derived_name === 'string' ? identity.derived_name.trim().toLowerCase() : ''
  const suffix = typeof identity?.suffix === 'string' ? identity.suffix.trim().toLowerCase() : ''
  if (!/^[a-z]+$/.test(name) || !/^[0-9a-z]+$/.test(suffix)) return null
  return `muon-${name}-${suffix}.local`
}

/**
 * Whether this page was opened by a name (`muon-boxwood-367a.local`) over
 * plain HTTP. That name can resolve to the printer's global IPv6 address, and
 * Chrome then treats the page as public and refuses, before anything is sent,
 * every request it makes to a private IPv4 address, such as another printer's
 * (`ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`). Reaching the other printer
 * by its own `.local` name still works: public to public.
 */
export function pageOpenedByName (loc: { protocol: string, hostname: string } = location): boolean {
  if (loc.protocol !== 'http:') return false
  const host = loc.hostname
  return !isIpv4(host) && !host.includes(':') && !host.startsWith('[') && host !== 'localhost'
}

/** The page's own printer's private IPv4 address, from its Moonraker. */
async function ownIpv4 (): Promise<string | null> {
  try {
    const ask = await untilAsk(location.hostname, { patience: 2500 })
    if (!ask) return null
    const info = await getJson(`${location.origin}/machine/system_info`, ask, {}, 2500)
    const network = info?.system_info?.network ?? {}
    const addresses: string[] = []
    for (const iface of Object.values<any>(network)) {
      for (const a of iface?.ip_addresses ?? []) {
        if (a?.family === 'ipv4' && !a.is_link_local && typeof a.address === 'string') addresses.push(a.address)
      }
    }
    return addresses.find(a => !isOwnHotspot(a)) ?? addresses[0] ?? null
  } catch {
    return null
  }
}

/** A request the browser refused this fast was never sent. */
const REFUSED_WITHIN_MS = 250

let blockCheck: Promise<boolean> | null = null

/**
 * Whether this browser refuses this page every request to a private IPv4
 * address. Asked once, of the one printer certain to be there: the one that
 * served the page, at its own IPv4 address. Measured in Chrome 154 on
 * 2026-10-09: refused in 3-4 ms, while the same printer answered by name.
 */
export function pageBlocksLanIpv4 (): Promise<boolean> {
  if (!pageOpenedByName()) return Promise.resolve(false)
  blockCheck ??= (async () => {
    const ip = await ownIpv4()
    const ask = ip && await untilAsk(ip, { patience: 2500 })
    if (!ask) return false
    const started = performance.now()
    try {
      await getJson(`http://${ip}/server/muon/identity`, ask, {}, 2500)
      return false
    } catch (error) {
      const blocked = error instanceof TypeError && performance.now() - started < REFUSED_WITHIN_MS
      if (blocked) discoveryState.blockedByPage = true
      return blocked
    }
  })()
  return blockCheck
}

/** Forgets the answer, for tests. */
export function resetPageBlockCheck () {
  blockCheck = null
  discoveryState.blockedByPage = false
}

let running: Promise<void> | null = null
/** The search running now is a person's own, over whole networks. */
let wholeRunning = false

/**
 * Whether this page was served over https (the hosted site). Such a page must
 * never sweep the network over `http://` (I-134: ~129 requests per load from
 * control.muon3d.com). Discovery by http runs only from a page the printer
 * served over http. The one thing it asks by itself is a printer saved here with
 * only a plain address, at that printer's own known ways in, and only once local
 * network access is granted (`readPlain`, KAN-12442): such a read keeps the
 * tab's lock, and only a `ws://` socket drops it (measured, ways-in.ts).
 */
export function pageIsSecure (): boolean {
  return location.protocol === 'https:'
}

function isIpv4 (host: string) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
}

function hostOf (url: string): string | null {
  try {
    return new URL(url).hostname || null
  } catch {
    return null
  }
}

/** Host and port, as an ask is booked by: the browser opens its few connections to one address for that pair. */
function addressOf (url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/**
 * `fetch` for an address on the LAN. On an HTTPS page it declares a plain-http
 * request local, which Chromium's Local Network Access needs before it lets
 * the request through mixed-content blocking. An https: URL is left alone: it
 * has no mixed content to exempt, and a printer's secure name
 * (`<label>.muonlan.net`) can resolve to a global IPv6 address, a public
 * address space. Declaring that request 'local' makes Chrome refuse it with
 * "Failed to fetch" (KAN-9628). Chrome still prompts for Local Network Access
 * by itself when an https URL resolves to a private address. A relative or
 * unparsable URL gets nothing added.
 */
export function lanFetch (url: string, init: RequestInit = {}): Promise<Response> {
  const local = location.protocol === 'https:' && isPlainHttp(url) ? { targetAddressSpace: 'local' } : {}
  return fetch(url, { ...init, ...local } as RequestInit)
}

function isPlainHttp (url: string): boolean {
  try {
    return new URL(url).protocol === 'http:'
  } catch {
    return false
  }
}

/** One read, with the booking it was given (ask-budget.ts): there is no way to send one without. */
async function getJson (url: string, ask: Ask, init: RequestInit = {}, timeout = PROBE_TIMEOUT_MS, signal?: AbortSignal): Promise<any> {
  if (signal?.aborted) {
    ask.end()
    throw new DOMException('The search has ended', 'AbortError')
  }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeout)
  const stop = () => controller.abort()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const response = await lanFetch(url, { ...init, signal: controller.signal, cache: 'no-store' }).catch(error => {
      // An error that is not ours is the network's own answer: its connections are gone. After our abort they are not.
      if (!controller.signal.aborted) ask.end()
      throw error
    })
    ask.end()
    if (!response.ok) {
      // Keep the worker and its deadline until the body ends. Chromium can
      // keep draining a cancelled response after the worker moves on.
      // Discard chunks without buffering the error page or losing its status.
      const reader = response.body?.getReader()
      if (reader) {
        try {
          while (!(await reader.read()).done) { /* discard */ }
        } catch { /* The status is known even if the body timed out. */ }
      }
      throw new Error(`HTTP ${response.status}`)
    }
    const body = await response.json()
    return body?.result ?? body
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

function apiUrlFor (host: string) {
  return plainUrl(host)
}

/**
 * A printer at `host` that the LAN search did not list, for asking it for a code directly (KAN-9191): the address
 * Connect locally would use, or its own secure name (served over HTTPS). Its name is filled in once it answers.
 */
export function lanPrinterAt (target: string): LanPrinter {
  // A full address keeps its scheme and port; a bare host (with or without a port) is http, or https for a secure name.
  const full = /^https?:\/\//i.test(target)
  const host = full ? new URL(target).host : target
  const secure = /\.muonlan\.net(:\d+)?$/i.test(host)
  return {
    host,
    apiUrl: full ? new URL(target).origin : secure ? `https://${host}` : apiUrlFor(host),
    name: host,
    endpointId: null,
    link: { phase: 'connecting' }
  }
}

/**
 * Reads a printer's link state through its own Moonraker.
 *
 * A 404 means the printer's software has no account link (`unsupported`).
 * Anything else that stops the read, such as a timeout, a refused connection
 * or the browser blocking the request, says nothing about the printer's
 * version (`unreachable`). Both used to read as `unavailable`, which told
 * people to update a printer that was already on the newest build.
 */
export async function lanLinkStatus (apiUrl: string, signal?: AbortSignal): Promise<LanLinkStatus> {
  try {
    const ask = await untilAsk(addressOf(apiUrl), { signal, patience: PROBE_TIMEOUT_MS })
    if (!ask) return { phase: 'unreachable' }
    const s = await getJson(`${apiUrl}/server/muon/link`, ask, {}, 3000, signal)
    return s && typeof s.phase === 'string' ? s : { phase: 'unsupported' }
  } catch (error) {
    return { phase: error instanceof Error && error.message === 'HTTP 404' ? 'unsupported' : 'unreachable' }
  }
}

/** A setup look uses the same slots and deadlines as every other identity read. */
export async function setupIdentity (origin: string, signal?: AbortSignal): Promise<{ endpoint_id?: unknown, suffix?: unknown, setup?: unknown, name?: unknown } | null | undefined> {
  const ask = await untilAsk(new URL(origin).hostname, { signal, patience: PROBE_TIMEOUT_MS })
  // No slot means no attempt. Reserve null for a failed request.
  if (!ask) return undefined
  return getJson(`${origin}/server/muon/identity`, ask, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }, PROBE_TIMEOUT_MS, signal).catch(() => null)
}

/** Asks one address whether it is a Muon3D printer. */
export async function probe (at: Ask | string, timeout = PROBE_TIMEOUT_MS, signal?: AbortSignal): Promise<LanPrinter | null> {
  const ask = typeof at === 'string' ? await untilAsk(at, { signal, patience: PROBE_TIMEOUT_MS }) : at
  if (!ask) return null
  const { host } = ask
  const apiUrl = apiUrlFor(host)
  let identity: any
  try {
    identity = await getJson(`${apiUrl}/server/muon/identity`, ask, {}, timeout, signal)
  } catch {
    return null
  }
  if (signal?.aborted) return null
  return describe(host, identity, signal)
}

/** The rest of a printer whose identity was read at `host`: its link and what it is doing. */
async function describe (host: string, identity: any, signal?: AbortSignal): Promise<LanPrinter | null> {
  const apiUrl = apiUrlFor(host)
  if (!identity || typeof identity !== 'object') return null
  const name = String(identity.display || identity.name || host)
  const endpointId = typeof identity.endpoint_id === 'string' && identity.endpoint_id ? normalId(identity.endpoint_id) : null
  const mdnsHost = mdnsHostFor(identity)
  const serial = serialFromIdentity(identity)
  const [link, health] = await Promise.all([
    lanLinkStatus(apiUrl, signal),
    printerHealth(apiUrl, PROBE_TIMEOUT_MS, signal)
  ])
  if (signal?.aborted) return null
  if (health) noteReading(endpointId, health.status?.state, health.checkedAt)
  const entry = identity.entry === 'open' ? 'open' as const : undefined
  return { host, apiUrl, name, endpointId, mdnsHost, ...(serial ? { serial } : {}), link, ...(entry ? { entry } : {}), ...(typeof identity.setup === 'string' ? { setup: identity.setup } : {}), ...(typeof identity.suffix === 'string' && /^[0-9a-f]{4}$/i.test(identity.suffix) ? { suffix: identity.suffix.toLowerCase() } : {}), health: health ?? undefined }
}

/**
 * Reads Klipper's state through the printer's Moonraker. Null means nothing
 * answered. A printer that answers with 401 or 403 is there but `locked`:
 * it wants a password, or its access rules refuse this browser.
 */
export async function printerHealth (apiUrl: string, timeout = PROBE_TIMEOUT_MS, signal?: AbortSignal, booked?: Ask): Promise<LanHealth | null> {
  const ask = booked ?? await untilAsk(addressOf(apiUrl), { signal, patience: PROBE_TIMEOUT_MS })
  if (!ask) return null
  const checkedAt = Date.now()
  try {
    const result = await getJson(`${apiUrl}${STATUS_QUERY}`, ask, {}, timeout, signal)
    const webhooks = result?.status?.webhooks ?? {}
    const job = result?.status?.print_stats?.state
    const status: PrinterStatus = { reachable: true, ...statusFrom(result?.status ?? {}), updatedAt: checkedAt }
    if (webhooks.state !== 'ready') {
      return { state: 'error', message: webhooks.state_message || `Klipper ${webhooks.state ?? 'not running'}`, checkedAt, status }
    }
    if (job === 'printing') return { state: 'printing', checkedAt, status }
    if (job === 'paused') return { state: 'paused', checkedAt, status }
    if (job === 'error') return { state: 'error', message: 'The last print stopped with an error', checkedAt, status }
    return { state: 'ready', checkedAt, status }
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message === 'HTTP 401' || message === 'HTTP 403') return { state: 'locked', checkedAt }
    // Moonraker answers 503 while Klippy has not connected.
    if (/^HTTP 5\d\d$/.test(message)) return { state: 'error', message: 'Klipper is not running', checkedAt }
    return null
  }
}

/**
 * What a person types into the address box: an IP address, a name such as
 * `muon-boxwood-367a`, the same with `.local`, or a full URL. A bare name is
 * tried as typed, then with `.local`, because the printer always answers
 * mDNS but only some routers know its name.
 */
export function addressCandidates (input: string): string[] {
  const host = input.trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '')
  if (!host) return []
  const bare = !host.includes('.') && !host.includes(':') && host.toLowerCase() !== 'localhost'
  return bare ? [host, `${host}.local`] : [host]
}

/**
 * Finds the printer behind what someone typed: the first candidate that
 * answers as a Muon3D printer. The wait is longer than the sweep's, because a
 * sweep running at the same time holds Chromium's connections.
 */
export async function probeAddress (input: string): Promise<LanPrinter | null> {
  for (const host of addressCandidates(input)) {
    const printer = await probe(takeAskAnyway(host), ADDRESS_TIMEOUT_MS)
    if (printer) return printer
  }
  return null
}

/**
 * Whether this page may talk to the printer at `apiUrl` at all.
 *
 * A page served over HTTPS (control.muon3d.com) asking a plain-HTTP printer is
 * mixed content. Chromium lets it through once the person allows local network
 * access; other browsers, and a refused prompt, block it before it leaves the
 * machine. Fluidd's own connect does not report that: it saves the address,
 * points itself at it and shows a dashboard that never loads. Asking first lets
 * a blocked printer leave Fluidd where it was, with nothing saved.
 *
 * Any HTTP answer, even an error status, means the page can reach it.
 */
export async function pageCanReach (apiUrl: string, timeout = PROBE_TIMEOUT_MS): Promise<boolean> {
  return await pageReach(apiUrl, timeout) === 'reached'
}

/**
 * What became of this page's request to the printer at `apiUrl`: it was
 * answered, the browser blocked it, or it went out and nothing answered.
 *
 * Telling the last two apart decides what Fluidd may say. A blocked printer
 * still works from its own page; a silent address is wrong or the printer is
 * off, and its page would not load either. On 27 Oct Control told Jack the
 * browser blocked Boxwood and sent him to http://10.42.0.1/, an address the
 * printer had stopped holding hours before.
 *
 * A block comes back at once. A request the browser let out, to an address
 * nobody holds, waits for the time limit. With Chromium's local network
 * permission granted, a quick failure at a private IPv4 address is a refusal
 * from the address itself; at a name it may still be a block (a name can
 * resolve to a public IPv6 address). While Chromium's prompt is open the
 * request waits for the person, whatever the address: that is `asking`.
 */
export async function pageReach (apiUrl: string, timeout = PROBE_TIMEOUT_MS): Promise<'reached' | 'blocked' | 'asking' | 'silent'> {
  if (location.protocol !== 'https:' || !apiUrl.startsWith('http:')) return 'reached'
  const controller = new AbortController()
  let timedOut = false
  const timer = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeout)
  try {
    await lanFetch(`${apiUrl.replace(/\/+$/, '')}/server/info`, { mode: 'no-cors', signal: controller.signal, cache: 'no-store' })
    return 'reached'
  } catch {
    const permission = await localNetworkPermission()
    if (permission === 'prompt') return 'asking'
    if (timedOut || (permission === 'granted' && isPrivateIpv4(hostOf(apiUrl)))) return 'silent'
    return 'blocked'
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * Chromium's "look for devices on your local network" permission for this
 * page, or `unknown` where the browser has none (Firefox, Safari).
 */
export async function localNetworkPermission (): Promise<PermissionState | 'unknown'> {
  for (const name of ['local-network-access', 'local-network']) {
    try {
      return (await navigator.permissions.query({ name } as unknown as PermissionDescriptor)).state
    } catch { /* not this name, or no Permissions API */ }
  }
  return 'unknown'
}

/**
 * The address to open a printer the service found nearby at, or null when it
 * reported none this browser could use. The printer reports every private
 * IPv4 address it holds, sorted, and while its hotspot is up that includes
 * 10.42.0.1, which sorts first and which nobody on the owner's network can
 * reach.
 *
 * The hotspot address is never the answer, even alone. The service lists a
 * printer only while it connects from this browser's public address, so the
 * printer is on a network with this browser, and a report of the hotspot alone
 * is out of date. Boxwood, 27 Oct: its hotspot went down at 21:29:42, a second
 * after it joined the home Wi-Fi, and at 00:30 the service still gave
 * 10.42.0.1 as its only address.
 */
export function nearbyHost (localAddrs: string[]): string | null {
  return localAddrs.find(a => !isOwnHotspot(a)) ?? null
}

/** Whether something answered at `host` quickly. A refusal is an answer. */
async function answersQuickly (ask: Ask, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) {
    ask.end()
    return false
  }
  const controller = new AbortController()
  const started = performance.now()
  const timer = window.setTimeout(() => controller.abort(), GATEWAY_TIMEOUT_MS)
  const stop = () => controller.abort()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    await lanFetch(`http://${ask.host}/`, { mode: 'no-cors', signal: controller.signal, cache: 'no-store' })
    ask.end()
    // We only need the headers. An opaque response exposes no body to cancel.
    controller.abort()
    return true
  } catch {
    if (!controller.signal.aborted) ask.end()
    return !signal?.aborted && performance.now() - started < GATEWAY_ANSWERS_WITHIN_MS
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

/** Every address a found printer answered on. */
export function lanAddresses (printer: LanPrinter): string[] {
  return printer.aliases?.length ? printer.aliases : [printer.host]
}

// Only a printer's explicit job state can support advice about interrupting power.
function noteHealth (printer: LanPrinter, health: LanHealth) {
  Vue.set(discoveryState.lastContact, printer.endpointId || printer.apiUrl, health.checkedAt)
  const id = printer.endpointId?.toLowerCase()
  if (!id || discoveryState.lastJob[id]?.at > health.checkedAt) return
  const state = health.status?.state
  const idle = health.state === 'ready' && (state === 'standby' || state === 'idle')
  Vue.set(discoveryState.lastJob, id, { idle, at: health.checkedAt })
}

function remember (printer: LanPrinter, sweep?: AbortController) {
  if (printer.health) noteHealth(printer, printer.health)
  // One row per printer: the same EndpointId at another address is the same
  // printer, and keeps both addresses.
  const i = discoveryState.found.findIndex(p =>
    lanAddresses(p).includes(printer.host) || (!!printer.endpointId && p.endpointId === printer.endpointId))
  const answerMs = discoveryState.found[i]?.answerMs ??
    (sweep && sweep === sweepAbort ? Date.now() - discoveryState.startedAt : undefined)
  if (i < 0) {
    discoveryState.found.push({ ...printer, answerMs, aliases: [printer.host] })
    return
  }
  const aliases = [...new Set([...lanAddresses(discoveryState.found[i]), printer.host])]
  discoveryState.found.splice(i, 1, { ...printer, aliases, answerMs })
}

/** An address stopped answering. The printer leaves the list when none of its addresses answer. */
function forget (host: string) {
  const i = discoveryState.found.findIndex(p => lanAddresses(p).includes(host))
  if (i < 0) return
  const printer = discoveryState.found[i]
  const aliases = lanAddresses(printer).filter(a => a !== host)
  if (!aliases.length) discoveryState.found.splice(i, 1)
  else discoveryState.found.splice(i, 1, { ...printer, aliases, host: printer.host === host ? aliases[0] : printer.host })
}

async function pool<T> (items: T[], work: (item: T) => Promise<void>, signal?: AbortSignal) {
  let next = 0
  const runners = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (next < items.length && !signal?.aborted) {
      const item = items[next++]
      await work(item)
    }
  })
  await Promise.all(runners)
}

/**
 * The addresses of the printers already saved. On a page that may not reach
 * IPv4 addresses, a printer saved by IP is asked at its `.local` name instead,
 * so it can be found there, and moved there, by its EndpointId.
 */
export function knownHosts (blocked = !!discoveryState.blockedByPage): string[] {
  const instances: InstanceConfig[] = store.getters['config/getInstances'] ?? []
  const hosts = instances.map(i => {
    try {
      const { host, hostname, port } = new URL(i.apiUrl)
      if (hostname.endsWith('.invalid')) return null
      if (!blocked || !isIpv4(hostname)) return host
      if (!i.mdnsHost) return null
      return port ? `${i.mdnsHost}:${port}` : i.mdnsHost
    } catch {
      return null
    }
  }).filter((h): h is string => !!h)
  if (isIpv4(location.hostname) && location.hostname !== '127.0.0.1') hosts.push(location.hostname)
  return [...new Set(hosts)]
}

/** The sweep running now, if any: its abort stops every probe it has in flight. */
let sweepAbort: AbortController | null = null
let watching = false

/**
 * Ends the sweep running now: no further address is asked. Called when the page
 * leaves and when a new sweep starts. It gives no connection back: what was
 * asked and did not answer stays with the browser for a while (KAN-14142), which
 * is why the sweep never holds more than its share (ask-budget.ts). A stopped
 * sweep did not finish, so it does not make the next look wait out the
 * freshness window.
 */
export function abortSweep () {
  discoveryState.waiting = false
  sweepAbort?.abort()
}

/** The printer this page has open is not connected: an automatic search waits until it is. */
const openPrinterAway = () => !!store.state?.config?.apiUrl && store.state.socket?.open === false

/**
 * Whether the last search was through: not one that still runs, waits, or was ended early. Only then may the page say of a
 * saved printer that it was not found (KAN-14142).
 */
export function searchedThrough (): boolean {
  const { scanning, waiting, startedAt, finishedAt } = discoveryState
  return !scanning && !waiting && finishedAt > 0 && finishedAt >= startedAt
}

/** The last search was through, and had asked the printers known and listed, not whole networks (KAN-14152). */
export function askedOnlyListed (): boolean {
  return searchedThrough() && discoveryState.heard !== null && !discoveryState.whole
}

/**
 * What is so where a list has nothing to show and the last search was not finished: "none found" would claim more than was
 * asked. Empty when it is running, or was through (KAN-14142). Where only the printers known and listed were asked, that is
 * what is said, never that there are no others: the list is no proof of that (KAN-14152).
 */
export function unfinishedSearch (): string {
  const { scanning, waiting, heard, missed } = discoveryState
  if (pageIsSecure() || scanning) return ''
  const name: unknown = store.getters['config/getCurrentInstance']?.name
  if (waiting) return `The search waits until ${typeof name === 'string' && name ? name : 'the printer'} is connected again.`
  if (missed) return missed === 1 ? 'One printer known here could not be asked yet.' : `${missed} printers known here could not be asked yet.`
  if (!searchedThrough()) return 'This network has not been searched to the end yet.'
  if (!askedOnlyListed()) return ''
  return heard ? 'Only the printers this one hears nearby were asked.' : 'This printer hears no others nearby.'
}

/** The words for a search that a lost address starts by itself, only where it really runs now. */
export function lookingAgain (name: string): string {
  return !pageIsSecure() && openPrinterAway() ? '' : ` Looking for ${name} on this network again.`
}

/**
 * What ends a search for good (KAN-14142): the page leaves, an opening starts, a connection to a printer is made or
 * lost, the stop is pressed. It goes on only with a new look, or by a person's own press.
 */
function watchPage () {
  if (watching) return
  watching = true
  window.addEventListener('pagehide', () => { abortSweep(); awayAbort?.abort() })
  onOpenStarted(() => { sweepAbort?.abort(); awayAbort?.abort() })
  onStopPressed(() => { abortSweep(); awayAbort?.abort() })
  store.subscribe?.((mutation: { type: string, payload: unknown }) => {
    if (mutation.type === 'socket/setSocketConnecting' && mutation.payload === true) sweepAbort?.abort()
    if (mutation.type === 'socket/setReset') sweepAbort?.abort()
    if (mutation.type !== 'socket/setSocketOpen') return
    if (mutation.payload !== true) return sweepAbort?.abort()
    awayAbort?.abort()
    away = null
    if (discoveryState.waiting) discoverPrinters(false, { nearby: false }).catch(() => {})
  })
}

/** The sweep running now has asked the printers already known: from then on they are kept fresh beside it. */
let knownAsked = false

/**
 * Known printers that got no place to be asked, as unanswered asks held them all. Nothing is known of them then: the search
 * was not through, and they are the first to be asked the next time.
 */
const notAsked = new Set<string>()
/** Printers a person has saved come before those another printer only lists: a wrong list must not take their places. */
const listedOnly = (): Set<string> => new Set(((store.getters['config/getInstances'] ?? []) as InstanceConfig[]).filter(i => i.discovered).map(i => addressOf(i.apiUrl)))
const inTurn = (hosts: string[], listed: Set<string>) => {
  const turn = (host: string) => (listed.has(host) ? 2 : 0) + (notAsked.has(host) ? 0 : 1)
  return [...hosts].sort((a, b) => turn(a) - turn(b))
}
/** One whose earlier asks are still out has been asked, unless the last of them was cut short. */
const noteAsked = (host: string, asked: boolean, hanging: Set<string>) => {
  if (asked) notAsked.delete(host)
  else if (!hanging.has(host)) notAsked.add(host)
}

/** Reads the serving printer's list again. Its printers are asked with the known ones: they are among the instances then. */
async function readHeard (): Promise<boolean> {
  const there: unknown = await store.dispatch?.('config/discoverLanInstances')?.catch(() => false)
  const listed: InstanceConfig[] = store.state?.config?.lanInstances ?? []
  const own = [location.host, addressOf(store.state?.config?.apiUrl ?? '')]
  discoveryState.heard = there === true ? listed.filter(i => !own.includes(addressOf(i.apiUrl))).length : null
  return there === true
}

async function sweep (controller: AbortController, whole: boolean) {
  // What is found out on another network than the one it began on says nothing of this one.
  const epoch = nearbyEpoch
  const { signal } = controller
  if (signal.aborted) return
  for (const printer of discoveryState.found) printer.answerMs = undefined
  discoveryState.startedAt = Date.now()
  discoveryState.scanning = true
  discoveryState.asked = discoveryState.toAsk = 0
  discoveryState.missed = 0
  knownAsked = false
  const missed = new Set<string>()
  let through = false
  try {
    // The printers a person has saved do not wait for the list: it is read beside them.
    const heard = readHeard()
    const blocked = await pageBlocksLanIpv4()
    if (signal.aborted) return
    const hanging = hangingHosts()
    const askAll = (hosts: string[], most: number, noPlace?: (host: string) => void) => pool(hosts, async host => {
      const ask = await untilAsk(host, { most, signal, patience: PROBE_TIMEOUT_MS })
      noteAsked(host, !!ask, hanging)
      if (notAsked.has(host)) noPlace?.(host)
      const printer = ask && await probe(ask, PROBE_TIMEOUT_MS, signal)
      // Cut short by a press or an opening: that says nothing of the printer.
      if (!printer && signal.aborted) notAsked.add(host)
      if (printer && !signal.aborted) remember(printer, controller)
    }, signal)
    discoveryState.network = 'printers you have added'
    // Range scans skip cached addresses. Recheck them in the bounded first pass.
    const cached = blocked ? [] : discoveryState.found.flatMap(lanAddresses)
    const heardBefore = listedOnly()
    const first = inTurn([...new Set([...knownHosts(blocked).filter(host => !heardBefore.has(host)), ...cached])], heardBefore)
    await askAll(first, MOST_HELD, host => missed.add(host))
    const listed = await heard
    if (signal.aborted) return
    // Those another printer only lists come after, in their share. One of them without a place is nobody known here, so it
    // does not keep the search from being through.
    const known = knownHosts(blocked)
    const onlyListed = listedOnly()
    const targets = [...first, ...inTurn(known.filter(host => !first.includes(host)), onlyListed)]
    await askAll(targets.slice(first.length), MOST_FOR_RANGES)
    knownAsked = true
    // The list says who is there. Going through whole networks as well would find little more and take long.
    if (listed && !whole) return
    // Every probe of an IPv4 address would be refused before it was sent, and
    // each refusal would read as a gateway answering.
    if (blocked || signal.aborted) return
    through = true

    const knownNames = known.map(host => hostOf(apiUrlFor(host)))
    const networksOf = (hosts: Array<string | null>) => [...new Set(hosts.filter((h): h is string => !!h && isIpv4(h)).map(h => h.split('.').slice(0, 3).join('.')))]
    const saved = networksOf(known.filter(host => !onlyListed.has(host)).map(host => hostOf(apiUrlFor(host))))
    // The list may name addresses anywhere: it adds two networks at most, not one for each entry.
    const own = [...saved, ...networksOf(knownNames).filter(n => !saved.includes(n)).slice(0, 2)]
    const seen = new Set(targets)
    const range = async (networks: string[]) => {
      const hosts = networks.flatMap(network => {
        // Routers hand out addresses close together: those nearest to a printer known there are asked first.
        const known = knownNames.filter((h): h is string => !!h && isIpv4(h) && h.startsWith(`${network}.`)).map(h => Number(h.split('.')[3]))
        const far = (n: number) => Math.min(...known.map(k => Math.abs(k - n)))
        const numbers = Array.from({ length: 254 }, (_, i) => i + 1)
        if (known.length) numbers.sort((a, b) => far(a) - far(b))
        return numbers.map(n => `${network}.${n}`)
      }).filter(host => !seen.has(host))
      for (const host of hosts) seen.add(host)
      discoveryState.toAsk += hosts.length
      await pool(hosts, async host => {
        const ask = await untilAsk(host, { most: MOST_FOR_RANGES, signal })
        if (!ask) return
        discoveryState.network = `${host.slice(0, host.lastIndexOf('.'))}.x`
        const printer = await probe(ask, RANGE_PROBE_TIMEOUT_MS, signal)
        if (signal.aborted) return
        discoveryState.asked++
        if (printer) remember(printer, controller)
      }, signal)
    }
    // The page's own network first: what is asked first is asked at once, the rest as the browser lets go of the others.
    await range(own)
    if (signal.aborted) return
    discoveryState.network = GENERIC_SCAN_NETWORK
    const answering = new Set<string>()
    // One address per slot, so the pool's bound holds for the two asked of each network too.
    const gateways = COMMON_NETWORKS.filter(n => !own.includes(n)).flatMap(n => [`${n}.1`, `${n}.254`])
    await pool(gateways, async host => {
      const ask = await untilAsk(host, { most: MOST_FOR_RANGES, signal })
      if (ask && await answersQuickly(ask, signal)) answering.add(host.slice(0, host.lastIndexOf('.')))
    }, signal)
    if (signal.aborted) return
    await range([...new Set([...COMMON_NETWORKS.filter(n => answering.has(n)), WINDOWS_HOTSPOT_NETWORK])].filter(n => !own.includes(n)))
  } finally {
    // A sweep that was replaced leaves the state to the one that replaced it.
    if (sweepAbort === controller) {
      sweepAbort = null
      discoveryState.scanning = false
      discoveryState.network = ''
      if (!signal.aborted) discoveryState.missed = missed.size
      if (!signal.aborted && !missed.size && epoch === nearbyEpoch) {
        discoveryState.finishedAt = Date.now()
        discoveryState.whole = through
      }
    }
  }
}

/**
 * Searches the network, or returns the search already running. A search that
 * finished in the last minute is reused unless `force` is set. `nearby:
 * false` leaves out the console's list, for a caller that asked it already.
 * `byHand`: a person pressed Search: whole networks are gone through. Any other
 * start waits while the open printer is not connected, and runs once it is
 * (KAN-14142); where the printer keeps a list it asks only those (KAN-14152).
 * `open`: the id of the printer whose session was lost, where the caller knows it.
 */
export function discoverPrinters (force = false, { nearby = true, byHand = false, open }: { nearby?: boolean, byHand?: boolean, open?: string | null } = {}): Promise<void> {
  if (pageIsSecure()) {
    // No http from an https page. The service's list is all there is to ask;
    // an explicit search asks it again.
    discoveryState.finishedAt = Date.now()
    const saved = refreshSavedSecure()
    if (nearby || force) return Promise.all([refreshCloudNearby().catch(() => {}), saved]).then(() => {})
    return saved
  }
  if (nearby) refreshCloudNearby().catch(() => {})
  // Whole networks and listed strangers wait while the open printer is away. It is asked for itself, and so are the others
  // a person has saved: a page that lost its printer goes by this (BluetoothFallbackBanner, CONNECTIONS.md).
  if (!byHand && openPrinterAway() && !(running && wholeRunning && !sweepAbort?.signal.aborted)) {
    watchPage()
    abortSweep()
    discoveryState.waiting = true
    return askWhileAway(open)
  }
  // An explicit search starts over: the one running is stopped, not joined.
  if (running && !force && !sweepAbort?.signal.aborted) return running
  if (!force && Date.now() - discoveryState.finishedAt < FRESH_FOR_MS) return Promise.resolve()
  // A search a person started is not cut short by one that starts by itself.
  if (running && !byHand && wholeRunning && !sweepAbort?.signal.aborted) {
    refreshKnownPrinters().catch(() => {})
    return running
  }
  watchPage()
  abortSweep()
  const controller = new AbortController()
  sweepAbort = controller
  wholeRunning = byHand
  const mine: Promise<void> = sweep(controller, byHand).finally(() => { if (running === mine) running = null })
  running = mine
  return mine
}

/** The open printer that is away: where it may be, and when it was last asked for there. */
let away: { id: string, ways: Map<string, number> } | null = null

/**
 * Where the open printer `id` may be: the address its page still tries, then its own names and the addresses it is known by,
 * saved, seen, remembered, told by the service, or listed by the serving printer under the machine name it has. What was known
 * at the loss stays known: `found` lets go of a silent printer, and often nothing else holds its name.
 */
function openPrinterWays (id: string): string[] {
  const its = (other: unknown) => typeof other === 'string' && other.toLowerCase() === id
  const instances: InstanceConfig[] = store.getters['config/getInstances'] ?? []
  const saved = instances.filter(i => !i.discovered && its(i.endpointId))
  const seen = discoveryState.found.filter(l => its(l.endpointId))
  const before = away?.id === id ? [...away.ways.keys()] : []
  const names = [...[...saved, ...seen].map(p => p.mdnsHost), ...before].map(name => name?.toLowerCase()).filter(Boolean)
  const listed = instances.filter(i => i.discovered && names.includes(i.authKey?.toLowerCase()))
  const live = store.state?.config?.apiUrl ?? ''
  const ways = [...new Set([
    ...saved.filter(i => i.apiUrl === live && /^http:/i.test(live)).map(i => addressOf(i.apiUrl)),
    ...seen.flatMap(lanAddresses),
    ...plainWays({
      id,
      saved,
      beside: discoveryState.cloud.find(c => its(c.printerId)),
      hosts: [...seen.map(l => l.mdnsHost), ...listed.map(i => addressOf(i.apiUrl))]
    }),
    ...before
  ])]
  away = { id, ways: new Map(ways.map(host => [host, away?.id === id ? away.ways.get(host) ?? 0 : 0])) }
  return ways
}

let askingAway: Promise<void> | null = null
let awayAbort: AbortController | null = null

/**
 * The open printer is away: it is looked for where it is known to be, one address at a time, and only its own id counts. So
 * `found` holds what has been heard of it since, and nothing from before; the other saved printers are asked as ever.
 * A stop, an opening and the printer's return end it: what was not answered by then says nothing.
 */
function askWhileAway (openId?: string | null): Promise<void> {
  if (askingAway) return askingAway
  const { signal } = awayAbort = new AbortController()
  askingAway = (async () => {
    await readHeard()
    const id = (openId ?? store.getters['config/getCurrentInstance']?.endpointId ?? '').toLowerCase()
    const ways = id ? openPrinterWays(id) : []
    const hanging = hangingHosts()
    for (const host of ways) {
      // Two unanswered asks count at one address, for minutes: spread over that time, one of them is never far away.
      if (hanging.has(host) && Date.now() - (away?.ways.get(host) ?? 0) < evenly(host)) continue
      const ask = await untilAsk(host, { signal, patience: PROBE_TIMEOUT_MS })
      if (signal.aborted) return ask?.end()
      if (!ask) continue
      away?.ways.set(host, Date.now())
      const printer = await probe(ask, PROBE_TIMEOUT_MS, signal)
      if (signal.aborted) return
      if (printer && printer.endpointId?.toLowerCase() === id) {
        remember(printer)
        break
      }
      forget(host)
    }
    await refreshKnownPrinters(ways)
  })().finally(() => { askingAway = null })
  return askingAway
}

let refreshing: Promise<void> | null = null

/**
 * Asks again every printer already found, and every saved one, without the
 * sweep. A printer that stops answering leaves the list: the list says what
 * is on this network now, not what was once.
 */
export async function refreshKnownPrinters (askedJustNow: string[] = []) {
  if (pageIsSecure()) return refreshSavedSecure()
  if (refreshing) return refreshing
  if (running && !knownAsked) return
  const onlyListed = listedOnly()
  const hanging = hangingHosts()
  // Those another printer only lists wait while the open one is away.
  const known = openPrinterAway() ? knownHosts().filter(host => !onlyListed.has(host)) : knownHosts()
  const hosts = inTurn([...new Set([...discoveryState.found.flatMap(lanAddresses), ...known])].filter(host => !askedJustNow.includes(host)), onlyListed)
  refreshing = pool(hosts, async host => {
    // Unanswered twice and still counted there, or no room at all: nothing new is known of it.
    const ask = await untilAsk(host, { most: onlyListed.has(host) ? MOST_FOR_RANGES : MOST_HELD, patience: PROBE_TIMEOUT_MS })
    noteAsked(host, !!ask, hanging)
    if (!ask) return
    const printer = await probe(ask)
    if (printer) remember(printer)
    else forget(host)
  }).finally(() => { refreshing = null })
  return refreshing
}

/** Saved printers being read now, by address: one request in flight for each. */
const securePending = new Map<string, Promise<void>>()
/** The hosts whose `found` record `refreshSavedSecure` added: only these it ever forgets. */
const secureAdded = new Set<string>()

/** The hosts of the saved printers `refreshSavedSecure` reads: https, and not the one open now. */
function savedSecure (): Map<string, { origin: string, saved: InstanceConfig }> {
  const instances: InstanceConfig[] = store.getters['config/getInstances'] ?? []
  const out = new Map<string, { origin: string, saved: InstanceConfig }>()
  for (const saved of instances) {
    if (saved.active || !/^https:\/\//i.test(saved.apiUrl)) continue
    try {
      const url = new URL(saved.apiUrl)
      out.set(url.host, { origin: url.origin, saved })
    } catch { /* not an address */ }
  }
  return out
}

/**
 * The saved printers that have only a plain http address, by EndpointId (KAN-12442): two can be saved at one address.
 * What answers there must be held to that id, so an entry without one waits for the person's own click. One also saved
 * at a secure name is left to it, and the one open now keeps the status its own socket gives it.
 */
function savedPlain (): Map<string, InstanceConfig> {
  const open = store.state?.config?.apiUrl
  const all: InstanceConfig[] = store.getters['config/getInstances'] ?? []
  const idOf = (i: InstanceConfig) => i.endpointId?.toLowerCase() ?? ''
  const out = new Map<string, InstanceConfig>()
  for (const saved of all) {
    if (!idOf(saved) || !/^http:\/\//i.test(saved.apiUrl) || hostOf(saved.apiUrl)?.endsWith('.invalid')) continue
    if (all.some(i => idOf(i) === idOf(saved) && (i.apiUrl === open || /^https:/i.test(i.apiUrl)))) continue
    out.set(idOf(saved), saved)
  }
  return out
}

/** Asks `hosts` who they are, all at once: the first that is the printer with EndpointId `id` (KAN-12442). No credentials. */
export function findById (hosts: string[], id: string): Promise<FirstMatch> {
  return firstMatch(
    hosts,
    async (host, signal) => {
      const ask = await untilAsk(host, { signal, patience: PROBE_TIMEOUT_MS })
      if (!ask) throw new Error('not asked')
      return getJson(`${apiUrlFor(host)}/server/muon/identity`, ask, { credentials: 'omit', redirect: 'error' }, PROBE_TIMEOUT_MS, signal)
    },
    identity => String((identity as { endpoint_id?: unknown } | null)?.endpoint_id ?? '').toLowerCase() === id.toLowerCase()
  )
}

/** After a printer was found nowhere, how long before its other ways are asked again: it is off, or elsewhere. */
const PLAIN_RETRY_MS = 60_000
const plainRetryAt = new Map<string, number>()
/** Where each was found, by id: its saved entry may still say the old address. */
const plainAt = new Map<string, string>()

/**
 * Finds one saved printer that has only a plain address, on the https page (KAN-12442), and reads what it is doing.
 *
 * The address it was saved at is a memory: a printer that moved answers at its `.local` name, or where the service
 * lists it now. All are asked at once, and only the printer with the saved EndpointId is taken; the entry then follows
 * it (`savedUpdates`). Reads keep the tab's lock (ways-in.ts), so this may run by itself; no socket is opened here. A
 * printer the service gives a secure name is left to that name (KAN-9478).
 */
async function readPlain (id: string, saved: InstanceConfig): Promise<void> {
  await nearbyKnown()
  const beside = discoveryState.cloud.find(c => c.printerId.toLowerCase() === id)
  // Nor a printer of the account: Muon3D reads that one, and nothing plain is asked of it by itself.
  if (beside?.secureName || await heldByAccount(id)) return
  const before = discoveryState.found.find(l => l.endpointId?.toLowerCase() === id)
  // Found already: asked where it is. Everywhere else only when it is not there.
  let found = before ? (await findById([before.host], id)).found : null
  if (!found) {
    const all = Date.now() >= (plainRetryAt.get(id) ?? 0)
    const hosts = plainWays({ id, saved: [saved], beside })
    found = (await findById(all ? hosts : hosts.filter(h => h === hostOf(saved.apiUrl)), id)).found
    if (!found && all) plainRetryAt.set(id, Date.now() + PLAIN_RETRY_MS)
  }
  const printer = found && await describe(found.host, found.identity)
  // Removed, or opened, while it was looked for.
  if (!savedPlain().has(id)) return
  // It is not where it was: that address says nothing of it any more.
  if (before && before.host !== printer?.host && secureAdded.delete(before.host)) forget(before.host)
  if (!printer) {
    plainAt.delete(id)
    Vue.set(discoveryState.unread, id, Date.now())
    return
  }
  plainRetryAt.delete(id)
  plainAt.set(id, printer.host)
  Vue.delete(discoveryState.unread, id)
  secureAdded.add(printer.host)
  remember(printer)
}

/** Forgets what `refreshSavedSecure` kept for hosts it no longer reads (removed, or now open), and their unread marks. */
function dropSecure (keep: Map<string, unknown>) {
  for (const host of [...secureAdded]) {
    if (keep.has(host)) continue
    forget(host)
    secureAdded.delete(host)
  }
  for (const host of Object.keys(discoveryState.unread)) {
    if (!keep.has(host)) Vue.delete(discoveryState.unread, host)
  }
}

/**
 * The https page's look at the printers saved here (KAN-9445). Saved printers with an https address (their secure
 * name, `<id>.muonlan.net`) can be fetched from this page, so each gets one light status read, and the answer lands
 * in `discoveryState.found` where the tiles read it: a reachable printer shows what it is doing, one that does not
 * answer is marked unread (it reads Not reachable). A saved printer with an http address is looked for by `readPlain`,
 * and the printer open now keeps the status its own socket gives it. Nothing runs while the tab is hidden, or unless
 * the browser has already granted local network access (the list never raises that prompt itself); a printer already
 * being read is not read again. Records it added for a printer no longer saved are forgotten before each round, and
 * a read that lands after its printer was removed is dropped.
 */
export async function refreshSavedSecure (): Promise<void> {
  if (!pageIsSecure() || document.visibilityState === 'hidden') return
  const access = discoveryState.lanAccess = await localNetworkPermission()
  const granted = access === 'granted'
  const targets = granted ? savedSecure() : new Map()
  const plain = granted && lnaSupported() ? savedPlain() : new Map<string, InstanceConfig>()
  const found = [...plain].map(([id, s]) => [plainAt.get(id) ?? '', s] as const)
  dropSecure(new Map<string, unknown>([...targets, ...plain, ...found]))
  const reads: Promise<void>[] = []
  for (const [id, saved] of plain) {
    const read = securePending.get(id) ?? readPlain(id, saved).catch(() => {}).finally(() => { securePending.delete(id) })
    securePending.set(id, read)
    reads.push(read)
  }
  for (const [host, { origin, saved }] of targets) {
    const pending = securePending.get(host)
    if (pending) {
      reads.push(pending)
      continue
    }
    const read = (async () => {
      const ask = await untilAsk(host, { patience: PROBE_TIMEOUT_MS })
      // No room to ask it now: that says nothing of the printer.
      if (!ask) return
      const health = await printerHealth(origin, PROBE_TIMEOUT_MS, undefined, ask)
      // Removed (or opened) while the read was out: its answer is of no use now.
      if (!savedSecure().has(host)) return
      if (!health) {
        if (secureAdded.delete(host)) forget(host)
        Vue.set(discoveryState.unread, host, Date.now())
        return
      }
      Vue.delete(discoveryState.unread, host)
      const i = discoveryState.found.findIndex(p => lanAddresses(p).includes(host))
      if (i >= 0) {
        // Every successful read refreshes the remembered last seen, which outlives the record if a later read fails.
        const known = discoveryState.found[i]
        noteHealth(known, health)
        discoveryState.found.splice(i, 1, { ...known, health })
        return
      }
      secureAdded.add(host)
      remember({
        host,
        apiUrl: origin,
        name: saved.name,
        endpointId: saved.endpointId ?? null,
        mdnsHost: saved.mdnsHost ?? null,
        link: { phase: 'unsupported' },
        health
      })
    })().catch(() => {}).finally(() => { securePending.delete(host) })
    securePending.set(host, read)
    reads.push(read)
  }
  await Promise.all(reads)
}

/**
 * Looks for every known printer on this network, whatever the page is open on
 * (KAN-2487): on page load and when a menu opens, not only after a session
 * to the printer is open. It asks the service who is beside this browser (one
 * request, which also reads each of those printers at once), asks again every
 * printer already found or saved, and sweeps only if nothing has been
 * searched yet. A search that finished a minute ago is reused.
 */
export function lookForPrinters (): Promise<void> {
  const nearby = refreshCloudNearby().catch(() => {})
  if (pageIsSecure()) return Promise.all([nearby, refreshSavedSecure()]).then(() => {})
  // Printers asked a minute ago are not asked again (the menus open often); the pages' own timers keep them fresh.
  if (Date.now() - discoveryState.finishedAt < FRESH_FOR_MS) return nearby
  const known = discoveryState.finishedAt ? refreshKnownPrinters() : discoverPrinters(false, { nearby: false })
  return Promise.all([nearby, known.catch(() => {})]).then(() => {})
}

let readingStatus: Promise<void> | null = null

/**
 * Reads again what the printers already found are doing, one request each:
 * a print's progress moves every few seconds, and the full check
 * (`refreshKnownPrinters`) runs only every 15.
 */
export function refreshLanStatus (): Promise<void> {
  if (pageIsSecure()) return Promise.resolve()
  if (readingStatus) return readingStatus
  readingStatus = Promise.all(discoveryState.found.map(async p => {
    const health = await printerHealth(p.apiUrl)
    if (!health) return
    noteHealth(p, health)
    const i = discoveryState.found.findIndex(f => f.apiUrl === p.apiUrl)
    if (i >= 0) discoveryState.found.splice(i, 1, { ...discoveryState.found[i], health })
  })).then(() => {}).finally(() => { readingStatus = null })
  return readingStatus
}

/** Refreshes the link state of the printers already found. */
export async function refreshLinkStates () {
  if (pageIsSecure()) return
  await Promise.all(discoveryState.found.map(async p => {
    remember({ ...p, link: await lanLinkStatus(p.apiUrl) })
  }))
}

/**
 * Asks a printer, through its own Moonraker, to start linking, so that its
 * screen shows a code. It does not read the code: linking takes the code as
 * read off the screen, which is the proof that someone is at the printer.
 *
 * Moonraker refuses a write without a JSON body (415), so this always sends
 * one. It answers with where the link stands: usually `connecting`, but
 * `offer` or `linked` when someone got there first. More than five asks a
 * minute from one address is a 429.
 */
export async function showLanCode (apiUrl: string): Promise<LanLinkStatus> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 5000)
  try {
    const response = await lanFetch(`${apiUrl}/server/muon/link/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: controller.signal
    })
    const body = await response.json().catch(() => null)
    if (response.status === 429) {
      throw new Error('The printer has been asked for a code too many times. Wait a minute, then try again.')
    }
    if (!response.ok) {
      throw new Error(body?.error?.message ?? `The printer refused to start linking (HTTP ${response.status}).`)
    }
    const status = body?.result ?? body
    return status && typeof status.phase === 'string' ? status : { phase: 'connecting' }
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * What to tell the person after asking a printer for a code. `error` is set
 * when there is nothing for them to type.
 */
export function lanCodeOutcome (name: string, status: LanLinkStatus): { note?: string, error?: string } {
  switch (status.phase) {
    case 'offer':
      return {
        note: `${name} is already asking on its screen whether to link to ${status.account || 'an account'}. ` +
          'Accept or decline it there.'
      }
    case 'linked':
      return { error: `${name} is already linked to an account. Its owner must unlink it first.` }
    default:
      return { note: `${name} is showing a code on its screen now. Type it below.` }
  }
}

/**
 * A Fluidd instance for a printer on the network. Connecting to it is a local
 * connection, open to anyone on the network: an open printer lets them
 * straight in, and one with a password asks for it.
 */
export function instanceForHost (host: string, name: string, endpointId?: string | null, mdnsHost?: string | null): InstanceConfig {
  return {
    name,
    apiUrl: apiUrlFor(host),
    socketUrl: `ws://${host}/websocket`,
    active: true,
    ...(endpointId ? { endpointId } : {}),
    ...(mdnsHost && mdnsHost !== host ? { mdnsHost } : {})
  }
}

/** A Fluidd instance for a printer the LAN search found. */
export function instanceFor (printer: LanPrinter): InstanceConfig {
  return instanceForHost(printer.host, printer.name, printer.endpointId, printer.mdnsHost)
}

/**
 * Whether a printer found on the LAN can show a link code now, and what to
 * tell the person when it cannot.
 */
export function lanLinkAvailability (link: LanLinkStatus, id?: string | null, email?: string): { canShow: boolean, note: string } {
  // Just unlinked here: the probe has not heard yet. One naming another account still counts.
  const stale = link.phase === 'linked' && wasJustUnlinked(id) && (!link.account || link.account === email)
  switch (stale ? 'unlinked' : link.phase) {
    case 'unlinked':
      return { canShow: true, note: 'not linked · show its code' }
    case 'code':
      return { canShow: true, note: 'showing a code on its screen now' }
    case 'failed':
      return { canShow: true, note: link.message ? `last try failed: ${link.message}` : 'last try failed · try again' }
    case 'connecting':
      return { canShow: false, note: 'getting a code from Muon3D…' }
    case 'offer':
      return { canShow: false, note: 'waiting for confirmation on its screen' }
    case 'linked':
      return { canShow: false, note: 'linked to an account · its owner must unlink it first' }
    case 'unsupported':
      return { canShow: false, note: 'its MuonOS does not include account linking yet' }
    case 'unavailable':
      return { canShow: false, note: 'not set up to link to a Muon3D account' }
    case 'unreachable':
      return { canShow: false, note: 'could not read its link status from this browser' }
    default:
      return { canShow: false, note: 'cannot link from here right now' }
  }
}

/**
 * The network changed, or the browser lost it: the service's same-network list described the old one. It is emptied
 * until it is read again, and a read still on its way from the old network is dropped.
 */
export function invalidateCloudNearby () {
  nearbyEpoch++
  nearbyReads = 0
  discoveryState.cloud = []
  discoveryState.lastListed = []
  discoveryState.cloudAt = 0
  discoveryState.cloudFailed = false
  // Another network's search is none for this one. (An https page searches none, and would never set it again.)
  if (!pageIsSecure()) discoveryState.finishedAt = 0
  discoveryState.missed = 0
}
