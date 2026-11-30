/**
 * Finds Muon3D printers on the network this browser is on.
 *
 * A browser cannot browse mDNS, so this asks addresses directly. Every M1
 * answers `GET /server/muon/identity` on port 80. The search goes in order:
 * the printers Fluidd already knows, then the /24 networks those printers sit
 * on, then the common home networks whose gateway (.1 or .254) answers
 * quickly, then the Windows hotspot network.
 *
 * An address nobody holds and an address on a network the browser has no route
 * to both just time out, so only a gateway that answers says that a network is
 * there. On a Windows hotspot the gateway is this machine, and its firewall
 * drops the probe, so that network is swept without the check.
 *
 * The sweep is paced. Chromium slows down when it cancels many pending
 * connections at once. Above about 25 a second, later probes wait in its queue
 * past their own timeout, and a printer that answers in 60 ms is missed.
 * Measured on 2026-09-23: 64 probes at a time with a 3 s timeout found the
 * printer every time. At 0.8 s or 1.5 s it was missed.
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
import Vue from 'vue'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { cloudApi } from './api'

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
  message?: string;
}

/** A printer the Muon3D service sees behind this browser's public address. */
export interface CloudNearbyPrinter {
  printerId: string;
  name: string;
  model: string;
  /** Some account has linked it: this one's, or another's. */
  linked: boolean;
  /** Its addresses on this network, for opening it locally. */
  localAddrs: string[];
}

export interface LanPrinter {
  /** The address the printer answered on. */
  host: string;
  /** What Fluidd connects to for this printer. */
  apiUrl: string;
  /** "Boxwood · 367A". */
  name: string;
  link: LanLinkStatus;
}

/** Networks worth trying when nothing else says where the printers are. */
const COMMON_NETWORKS = [
  '192.168.1', '192.168.0', '10.0.0', '192.168.4', '192.168.68', '192.168.86',
  '192.168.2', '192.168.10', '10.0.1', '172.20.10', '192.168.43', '10.42.0'
]

/** Windows Mobile Hotspot always uses this network, with this machine as .1. */
const WINDOWS_HOTSPOT_NETWORK = '192.168.137'

const PROBE_TIMEOUT_MS = 3000
const GATEWAY_TIMEOUT_MS = 1500
const GATEWAY_ANSWERS_WITHIN_MS = 900
const CONCURRENCY = 64
const FRESH_FOR_MS = 60_000

export const discoveryState = Vue.observable({
  scanning: false,
  /** The network being swept now, for the progress line. */
  network: '' as string,
  found: [] as LanPrinter[],
  /** From the service, which works on an HTTPS page too. */
  cloud: [] as CloudNearbyPrinter[],
  cloudChecked: false,
  finishedAt: 0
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

/** Asks the Muon3D service which printers, linked or not, share this browser's network. */
export async function refreshCloudNearby () {
  try {
    const { printers } = await cloudApi.nearby()
    discoveryState.cloud = printers.map(p => ({
      printerId: p.printer_id,
      name: p.name,
      model: p.model,
      linked: !!p.linked,
      localAddrs: p.local_addrs ?? []
    }))
    for (const p of discoveryState.cloud) {
      if (p.localAddrs.length > 1) reachableFirst(p).catch(() => {})
    }
  } catch {
    discoveryState.cloud = []
  } finally {
    discoveryState.cloudChecked = true
  }
}

/**
 * Puts the address this browser can reach first. A printer reports every
 * address it holds, and that includes its own hotspot (10.42.0.1 on an M1),
 * which only a device joined to that hotspot can use. Measured on boxwood,
 * 2026-09-24: the hotspot address came first.
 */
async function reachableFirst (printer: CloudNearbyPrinter) {
  const answers = await Promise.all(printer.localAddrs.map(async host => {
    try {
      await getJson(`${apiUrlFor(host)}/server/muon/identity`, {}, 2500)
      return true
    } catch {
      return false
    }
  }))
  const i = answers.indexOf(true)
  if (i <= 0) return
  const current = discoveryState.cloud.find(c => c.printerId === printer.printerId)
  if (!current) return
  const addrs = [...printer.localAddrs]
  const [host] = addrs.splice(i, 1)
  current.localAddrs = [host, ...addrs]
}

let running: Promise<void> | null = null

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

/**
 * `fetch` for an address on the LAN. On an HTTPS page it declares the request
 * local, which Chromium's Local Network Access needs before it lets the
 * request through.
 */
function lanFetch (url: string, init: RequestInit = {}): Promise<Response> {
  const local = location.protocol === 'https:' ? { targetAddressSpace: 'local' } : {}
  return fetch(url, { ...init, ...local } as RequestInit)
}

async function getJson (url: string, init: RequestInit = {}, timeout = PROBE_TIMEOUT_MS): Promise<any> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeout)
  try {
    const response = await lanFetch(url, { ...init, signal: controller.signal, cache: 'no-store' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const body = await response.json()
    return body?.result ?? body
  } finally {
    window.clearTimeout(timer)
  }
}

function apiUrlFor (host: string) {
  return `http://${host}`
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
export async function lanLinkStatus (apiUrl: string): Promise<LanLinkStatus> {
  try {
    const s = await getJson(`${apiUrl}/server/muon/link`, {}, 3000)
    return s && typeof s.phase === 'string' ? s : { phase: 'unsupported' }
  } catch (error) {
    return { phase: error instanceof Error && error.message === 'HTTP 404' ? 'unsupported' : 'unreachable' }
  }
}

/** Asks one address whether it is a Muon3D printer. */
export async function probe (host: string, timeout = PROBE_TIMEOUT_MS): Promise<LanPrinter | null> {
  const apiUrl = apiUrlFor(host)
  let identity: any
  try {
    identity = await getJson(`${apiUrl}/server/muon/identity`, {}, timeout)
  } catch {
    return null
  }
  if (!identity || typeof identity !== 'object') return null
  const name = String(identity.display || identity.name || host)
  return { host, apiUrl, name, link: await lanLinkStatus(apiUrl) }
}

/**
 * Whether this page may talk to the printer at `apiUrl` at all.
 *
 * A page served over HTTPS (app.muon3d.com) asking a plain-HTTP printer is
 * mixed content. Chromium lets it through once the person allows local network
 * access; other browsers, and a refused prompt, block it before it leaves the
 * machine. Fluidd's own connect does not report that: it saves the address,
 * points itself at it and shows a dashboard that never loads. Asking first lets
 * a blocked printer leave Fluidd where it was, with nothing saved.
 *
 * Any HTTP answer, even an error status, means the page can reach it.
 */
export async function pageCanReach (apiUrl: string, timeout = PROBE_TIMEOUT_MS): Promise<boolean> {
  if (location.protocol !== 'https:' || !apiUrl.startsWith('http:')) return true
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeout)
  try {
    await lanFetch(`${apiUrl.replace(/\/+$/, '')}/server/info`, { mode: 'no-cors', signal: controller.signal, cache: 'no-store' })
    return true
  } catch {
    return false
  } finally {
    window.clearTimeout(timer)
  }
}

/** The subnet an M1's own hotspot hands out (NetworkManager's shared mode). */
const OWN_HOTSPOT = /^10\.42\.0\.\d+$/

/**
 * The address to open a printer the service found nearby at. The printer
 * reports every private IPv4 address it holds, sorted, and while its hotspot
 * is up that includes 10.42.0.1, which sorts first and which nobody on the
 * owner's network can reach. That address is only the answer when it is the
 * only one.
 */
export function nearbyHost (localAddrs: string[]): string | null {
  return localAddrs.find(a => !OWN_HOTSPOT.test(a)) ?? localAddrs[0] ?? null
}

/** Whether something answered at `host` quickly. A refusal is an answer. */
async function answersQuickly (host: string): Promise<boolean> {
  const controller = new AbortController()
  const started = performance.now()
  const timer = window.setTimeout(() => controller.abort(), GATEWAY_TIMEOUT_MS)
  try {
    await lanFetch(`http://${host}/`, { mode: 'no-cors', signal: controller.signal, cache: 'no-store' })
    return true
  } catch {
    return performance.now() - started < GATEWAY_ANSWERS_WITHIN_MS
  } finally {
    window.clearTimeout(timer)
  }
}

function remember (printer: LanPrinter) {
  const i = discoveryState.found.findIndex(p => p.host === printer.host)
  if (i >= 0) discoveryState.found.splice(i, 1, printer)
  else discoveryState.found.push(printer)
}

async function pool<T> (items: T[], work: (item: T) => Promise<void>) {
  let next = 0
  const runners = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      await work(item)
    }
  })
  await Promise.all(runners)
}

function knownHosts (): string[] {
  const instances: InstanceConfig[] = store.getters['config/getInstances'] ?? []
  const hosts = instances.map(i => hostOf(i.apiUrl)).filter((h): h is string => !!h && !h.endsWith('.invalid'))
  if (isIpv4(location.hostname) && location.hostname !== '127.0.0.1') hosts.push(location.hostname)
  return [...new Set(hosts)]
}

async function sweep () {
  discoveryState.scanning = true
  try {
    const known = knownHosts()
    discoveryState.network = 'printers you have added'
    await pool(known, async host => {
      const printer = await probe(host)
      if (printer) remember(printer)
    })

    const own = [...new Set(known.filter(isIpv4).map(h => h.split('.').slice(0, 3).join('.')))]
    discoveryState.network = 'this network'
    const answering = new Set<string>()
    await pool(COMMON_NETWORKS.filter(n => !own.includes(n)), async network => {
      const [first, last] = await Promise.all([answersQuickly(`${network}.1`), answersQuickly(`${network}.254`)])
      if (first || last) answering.add(network)
    })
    const networks = [...new Set([
      ...own,
      ...COMMON_NETWORKS.filter(n => answering.has(n)),
      WINDOWS_HOTSPOT_NETWORK
    ])]
    const seen = new Set(discoveryState.found.map(p => p.host))
    const hosts: string[] = []
    for (const network of networks) {
      for (let i = 1; i < 255; i++) {
        const host = `${network}.${i}`
        if (!seen.has(host)) hosts.push(host)
      }
    }
    await pool(hosts, async host => {
      discoveryState.network = `${host.slice(0, host.lastIndexOf('.'))}.x`
      const printer = await probe(host)
      if (printer) remember(printer)
    })
  } finally {
    discoveryState.scanning = false
    discoveryState.network = ''
    discoveryState.finishedAt = Date.now()
  }
}

/**
 * Searches the network, or returns the search already running. A search that
 * finished in the last minute is reused unless `force` is set.
 */
export function discoverPrinters (force = false): Promise<void> {
  refreshCloudNearby().catch(() => {})
  if (running) return running
  if (!force && Date.now() - discoveryState.finishedAt < FRESH_FOR_MS) return Promise.resolve()
  running = sweep().finally(() => { running = null })
  return running
}

/** Refreshes the link state of the printers already found. */
export async function refreshLinkStates () {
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
export function instanceForHost (host: string, name: string): InstanceConfig {
  return {
    name,
    apiUrl: apiUrlFor(host),
    socketUrl: `ws://${host}/websocket`,
    active: true
  }
}

/** A Fluidd instance for a printer the LAN search found. */
export function instanceFor (printer: LanPrinter): InstanceConfig {
  return instanceForHost(printer.host, printer.name)
}

/**
 * Whether a printer found on the LAN can show a link code now, and what to
 * tell the person when it cannot.
 */
export function lanLinkAvailability (link: LanLinkStatus): { canShow: boolean, note: string } {
  switch (link.phase) {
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
