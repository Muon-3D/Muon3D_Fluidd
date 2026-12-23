/**
 * The hosted page's search of this Wi-Fi for printers (KAN-12770).
 *
 * A browser cannot list the printers on a network, and does not tell a page which network it is on, so this asks
 * addresses: the ones already known (saved, remembered, listed by the service, `muon3d.local`), then the /24s of those,
 * then the common home networks whose gateway answers. 16 at a time, for about 15 seconds in all.
 *
 * Only `fetch` with `targetAddressSpace` (discovery.ts `lanFetch`): with access to local devices granted it keeps the
 * tab's lock, where a `ws://` socket loses it (measured, ways-in.ts). It opens nothing and polls nothing. It runs on
 * the person's click, or by itself only when access is already granted and the service lists no printer here.
 * Chrome and Edge only. The printer's own pages do not use it: they sweep as before.
 */
import Vue from 'vue'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import {
  COMMON_NETWORKS, WINDOWS_HOTSPOT_NETWORK, answersQuickly, discoveryState, forget, lanAddresses,
  localNetworkPermission, onNetworkChanged, pool, probe, remember, type LanPrinter
} from './discovery'
import { knownAddresses } from './known-addresses'
import { lnaSupported, waysIn } from './ways-in'

/** The whole search, not counting the person answering the browser's question. */
export const WIFI_SEARCH_MS = 16_000
/** One address of a network. At 16 at a time this stays under the rate at which Chromium starts to queue (discovery.ts). */
const ADDRESS_MS = 1_000
/** A known address, or a name that has to be looked up. */
const KNOWN_MS = 3_000
/** While the browser's question is open, requests are kept waiting this long, so the question has something to answer. */
const QUESTION_MS = 60_000
/** A search by itself is not repeated within this long of the last one. */
const AGAIN_AFTER_MS = 5 * 60_000

export type WifiPhase = 'idle' | 'searching' | 'done' | 'denied' | 'unanswered'

export const wifiSearchState = Vue.observable({
  phase: 'idle' as WifiPhase,
  /** The browser's question is open. */
  asking: false,
  /** The browser's local network access, as last looked at. */
  permission: 'unknown' as PermissionState | 'unknown',
  /** 0 to 1, of the search's time. */
  progress: 0,
  /** Printers the last search found. */
  found: 0,
  finishedAt: 0
})

/** Whether this is a page that offers the search: the hosted https one, never a printer's own secure page. */
export function wifiSearchPage (): boolean {
  return window.location.protocol === 'https:' && !/\.muonlan\.net$/i.test(window.location.hostname)
}

export function wifiSearchSupported (): boolean {
  return lnaSupported()
}

/** For the button's explanation: what the browser would do on a click. */
export async function readWifiAccess (): Promise<void> {
  wifiSearchState.permission = await localNetworkPermission()
  if (wifiSearchState.phase === 'denied' && wifiSearchState.permission !== 'denied') wifiSearchState.phase = 'idle'
}

const octets = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? host.slice(0, host.lastIndexOf('.')) : null

/** Every address or `.local` name this browser already has for a printer. */
function knownTargets (): string[] {
  const saved: InstanceConfig[] = store.getters['config/getInstances'] ?? []
  const hosts: unknown[] = []
  for (const s of saved) {
    try {
      hosts.push(new URL(s.apiUrl).hostname)
    } catch { /* not an address */ }
    hosts.push(s.mdnsHost, ...knownAddresses(s.endpointId))
  }
  hosts.push(...discoveryState.cloud.flatMap(p => p.localAddrs), ...discoveryState.found.flatMap(lanAddresses))
  return [...new Set(hosts.flatMap(host => waysIn({ hosts: [host] })))]
}

/** A network's addresses, the ones routers usually hand out first. */
function addressesOf (network: string): string[] {
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${network}.${from + i}`)
  return [...range(2, 60), ...range(100, 199), ...range(61, 99), ...range(200, 254), `${network}.1`]
}

/** What one pass over the network heard: the printers, and the addresses they answered at. */
interface Heard { printers: number, hosts: string[] }

/** One pass over the network. Records what answers. */
async function pass (signal: AbortSignal): Promise<Heard> {
  const found = new Set<string>()
  const hosts = new Set<string>()
  const keep = (printer: LanPrinter | null) => {
    if (!printer || signal.aborted) return
    found.add(printer.endpointId || printer.host)
    hosts.add(printer.host)
    remember(printer)
    wifiSearchState.found = found.size
  }
  const ask = async (host: string, timeout: number) => keep(await probe(host, timeout, signal, false))
  // The name every printer answers to says which printer it reached: that one's own name is kept.
  const byAnyName = async () => {
    const printer = await probe('muon3d.local', KNOWN_MS, signal, false)
    const own = printer?.mdnsHost
    if (printer && own) keep({ ...printer, host: own, apiUrl: `http://${own}` })
  }

  const known = knownTargets()
  await Promise.all([byAnyName(), pool(known, host => ask(host, KNOWN_MS), signal)])

  const own = [...new Set(known.map(octets).filter((n): n is string => !!n))]
  const answering = new Set<string>()
  const gateways = COMMON_NETWORKS.filter(n => !own.includes(n)).flatMap(n => [`${n}.1`, `${n}.254`])
  await pool(gateways, async host => {
    if (await answersQuickly(host, signal)) answering.add(host.slice(0, host.lastIndexOf('.')))
  }, signal)

  let networks = [...own, ...COMMON_NETWORKS.filter(n => answering.has(n))]
  // No router answers on port 80: the two most common home networks are still worth the time.
  if (!networks.length) networks = ['192.168.1', '192.168.0']
  if (/Windows/.test(navigator.userAgent)) networks.push(WINDOWS_HOTSPOT_NETWORK)
  const seen = new Set(known)
  await pool(networks.flatMap(addressesOf).filter(h => !seen.has(h)), host => ask(host, ADDRESS_MS), signal)
  return { printers: found.size, hosts: [...hosts] }
}

/** The hosts a search added to the list, so the next one can drop those that no longer answer. */
let added: string[] = []
let running: { controller: AbortController, done: Promise<void> } | null = null
/** Watches for the answer to a question left open. */
let waiting: number | undefined
/** The requests kept waiting on the browser's question: they outlive an attempt, not the page. */
let held: AbortController | null = null
let watching = false

function stopWaiting () {
  window.clearInterval(waiting)
  waiting = undefined
  held?.abort()
  held = null
}

/** Stops the search: its requests are aborted at once. Called when the page is left and when a printer is opened. */
export function stopWifiSearch () {
  stopWaiting()
  const run = running
  running = null
  run?.controller.abort()
  wifiSearchState.asking = false
  if (wifiSearchState.phase === 'searching' || wifiSearchState.phase === 'unanswered') wifiSearchState.phase = 'idle'
}

function watchPage () {
  if (watching) return
  watching = true
  window.addEventListener('pagehide', stopWifiSearch)
  store.subscribe?.((mutation: { type: string, payload: unknown }) => {
    if (mutation.type === 'socket/setSocketConnecting' && mutation.payload === true) stopWifiSearch()
  })
  // What was found on the last network is not on this one.
  onNetworkChanged(() => {
    stopWifiSearch()
    for (const host of added) forget(host)
    added = []
    wifiSearchState.phase = 'idle'
    wifiSearchState.finishedAt = 0
    wifiSearchState.found = 0
  })
}

async function run (controller: AbortController): Promise<void> {
  const { signal } = controller
  const current = () => running?.controller === controller
  wifiSearchState.permission = await localNetworkPermission()
  if (!current()) return
  if (wifiSearchState.permission === 'denied') {
    wifiSearchState.phase = 'denied'
    return
  }
  const asked = wifiSearchState.permission === 'prompt'
  wifiSearchState.asking = asked

  // One attempt, stopped at its time limit or by the answer to the browser's question.
  let attempt = new AbortController()
  let startedAt = Date.now()
  let answered = false
  const tick = window.setInterval(async () => {
    wifiSearchState.progress = Math.min(1, (Date.now() - startedAt) / WIFI_SEARCH_MS)
    if (Date.now() - startedAt >= WIFI_SEARCH_MS) attempt.abort()
    if (!asked || answered) return
    const now = await localNetworkPermission()
    if (now === 'prompt' || answered || !current()) return
    answered = true
    wifiSearchState.permission = now
    wifiSearchState.asking = false
    attempt.abort()
  }, 200)
  const stop = () => attempt.abort()
  signal.addEventListener('abort', stop, { once: true })

  try {
    // While the question is open these stay waiting on it: the routers, and the name every printer answers to.
    if (asked) {
      held = new AbortController()
      for (const host of ['muon3d.local', ...knownTargets(), ...COMMON_NETWORKS.map(n => `${n}.1`)]) {
        probe(host, QUESTION_MS, held.signal, false).catch(() => {})
      }
    }
    let heard = await pass(attempt.signal)
    let access = await localNetworkPermission()
    // Allowed while it ran: what was asked before then was never answered, so it is all asked again.
    if (asked && access === 'granted' && !signal.aborted) {
      answered = true
      wifiSearchState.permission = access
      wifiSearchState.asking = false
      attempt.abort()
      attempt = new AbortController()
      startedAt = Date.now()
      heard = await pass(attempt.signal)
      access = await localNetworkPermission()
    }
    if (!current()) return
    wifiSearchState.permission = access
    // Answered, either way: nothing has to wait on the question any more.
    if (access !== 'prompt') held?.abort()
    // The list says what answers now: what an earlier search added, and is silent today, goes.
    if (access === 'granted') {
      const here = discoveryState.found.flatMap(lanAddresses)
      for (const host of added) if (!heard.hosts.includes(host) && here.includes(host)) forget(host)
      added = heard.hosts
    }
    wifiSearchState.found = heard.printers
    wifiSearchState.finishedAt = Date.now()
    wifiSearchState.phase = access === 'denied'
      ? 'denied'
      : access === 'prompt' && !heard.printers ? 'unanswered' : 'done'
  } finally {
    window.clearInterval(tick)
    signal.removeEventListener('abort', stop)
    attempt.abort()
    if (current()) wifiSearchState.asking = false
  }
}

/**
 * Searches this Wi-Fi, from the person's click: the browser's question about local devices belongs to it. A search
 * already running is joined. A question left unanswered is watched: once allowed, the search runs.
 */
export function searchWifi (): Promise<void> {
  if (!wifiSearchPage() || !wifiSearchSupported()) return Promise.resolve()
  if (running) return running.done
  watchPage()
  stopWaiting()
  const controller = new AbortController()
  wifiSearchState.phase = 'searching'
  wifiSearchState.progress = 0
  wifiSearchState.found = 0
  const mine = { controller, done: Promise.resolve() }
  running = mine
  mine.done = run(controller).catch(() => {
    if (running === mine) wifiSearchState.phase = 'idle'
  }).finally(() => {
    if (running !== mine) return
    running = null
    if (wifiSearchState.phase !== 'unanswered') return
    waiting = window.setInterval(async () => {
      if (await localNetworkPermission() !== 'prompt' && waiting !== undefined) searchWifi()
    }, 1000)
  })
  return mine.done
}

/**
 * The search by itself, on the printers page: only once the person has already allowed access, only when the service's
 * list has been read and shows no printer here, and not again within a few minutes.
 */
export async function searchWifiByItself (): Promise<void> {
  if (!wifiSearchPage() || !wifiSearchSupported()) return
  if (!discoveryState.cloudChecked || discoveryState.cloud.length || document.visibilityState === 'hidden') return
  if (wifiSearchState.finishedAt && Date.now() - wifiSearchState.finishedAt < AGAIN_AFTER_MS) return
  if (await localNetworkPermission() !== 'granted') return
  await searchWifi()
}

/** For tests: as on a fresh page load. */
export function resetWifiSearch () {
  stopWifiSearch()
  added = []
  Object.assign(wifiSearchState, { phase: 'idle', permission: 'unknown', progress: 0, found: 0, finishedAt: 0 })
}
