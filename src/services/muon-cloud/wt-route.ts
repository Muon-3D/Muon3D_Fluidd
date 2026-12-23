/**
 * The WebTransport way into a printer on this network from the hosted page (KAN-9628).
 *
 * Order on the hosted page: the printer's secure name, then WebTransport (here), then Muon3D for a printer on the
 * account, then Bluetooth, then its address over plain http (with the person's OK). This step needs no DNS and no
 * account, only the private address and certificate hashes the Muon3D service reports for a printer beside this
 * browser. Hashes come from nowhere else: not from the printer, not from a scan.
 *
 * This module finds the target and dials it. Opening the printer is activate.ts (`activateWebTransportPrinter`), and
 * nothing here imports it, so the emergency stop can use this without the app.
 */
import { WebTransportPrinterTransport, type WebTransportTarget } from '@/services/managed-transport/webTransport'
import type { PrinterTransport } from '@/services/managed-transport/types'
import { discoveryState, isOwnHotspot, localNetworkPermission, type CloudNearbyPrinter } from './discovery'
import { dialWebTransport, webTransportAvailable } from './iroh'
import { isPrivateIpv4, wtUrl, type WtNearby } from './wt'

export interface WtTarget {
  /** Private IPv4 addresses to try, the printer's own hotspot never. */
  addrs: string[];
  wt: WtNearby;
}

/** What the page and browser allow: https, and a browser with WebTransport. */
export interface WtEnvironment {
  https: boolean;
  hasWebTransport: boolean;
}

export function currentWtEnvironment (): WtEnvironment {
  return {
    https: typeof location !== 'undefined' && location.protocol === 'https:',
    hasWebTransport: typeof window !== 'undefined' && 'WebTransport' in window
  }
}

/**
 * Where WebTransport would go for a nearby printer, or null: the browser has no WebTransport, the page is not https,
 * the entry has no valid `wt`, or it has no private IPv4 address to dial. Whether the wasm client has the call is
 * asked later (`webTransportAvailable`): a page without it skips the route cleanly.
 */
export function wtTargetFor (nearby: Pick<CloudNearbyPrinter, 'localAddrs' | 'wt'> | undefined, env: WtEnvironment = currentWtEnvironment()): WtTarget | null {
  if (!env.https || !env.hasWebTransport || !nearby?.wt) return null
  const addrs = nearby.localAddrs.filter(a => isPrivateIpv4(a) && !isOwnHotspot(a)).slice(0, 3)
  return addrs.length ? { addrs, wt: nearby.wt } : null
}

/** The same, for a printer id: from the service's nearby list as it stands. */
export function wtTargetById (printerId: string | null | undefined): WtTarget | null {
  const want = printerId?.toLowerCase()
  if (!want) return null
  return wtTargetFor(discoveryState.cloud.find(c => c.printerId.toLowerCase() === want))
}

export interface WtDeps {
  available: () => Promise<boolean>;
  dial: typeof dialWebTransport;
  /** The service's nearby list, read again. */
  refreshNearby?: () => Promise<unknown>;
}

export const realWtDeps: WtDeps = {
  // Looked up when called: many callers' tests stand in for only part of iroh.
  available: () => webTransportAvailable(),
  dial: (url, certHashes, printerId) => dialWebTransport(url, certHashes, printerId),
  // Imported when called: discovery's refresh is mocked away by many callers' tests.
  refreshNearby: async () => (await import('./discovery')).refreshCloudNearby()
}

export const asWebTransportTarget = (t: WtTarget): WebTransportTarget => ({ addrs: t.addrs, port: t.wt.port, certHashes: t.wt.cert_hashes })

/** A failure this fresh is taken as the answer: the plain way need not wait for the same dial twice. */
const FAILED_STANDS_MS = 30_000
const failedAt = new Map<string, number>()
export const lanJustFailed = (printerId: string): boolean => Date.now() - (failedAt.get(printerId.toLowerCase()) ?? -Infinity) < FAILED_STANDS_MS

/** The secure way is offered for it and has not just failed: nothing may yet say there is no way (any browser with WebTransport). */
export const lanUntried = (printerId: string | null | undefined): boolean => !!printerId && !!wtTargetById(printerId) && !lanJustFailed(printerId)

/** Printers this person was asked about the unencrypted way, in this tab. */
const asked = new Set<string>()
/** Those they chose it for: only a press on a button that said so (KAN-12763), never an address the browser remembered. */
const CHOSEN_KEY = 'muon.plainChosen'
function chosen (): string[] {
  try {
    const all = JSON.parse(localStorage.getItem(CHOSEN_KEY) ?? '[]')
    return Array.isArray(all) ? all : []
  } catch { return [] }
}
export const plainAsked = (printerId: string | null | undefined): boolean => !!printerId && asked.has(printerId.toLowerCase())
export const notePlainAsked = (printerId: string) => { asked.add(printerId.toLowerCase()) }
const chosenNow = new Set<string>()
export function allowPlain (printerId: string) {
  const id = printerId.toLowerCase()
  chosenNow.add(id)
  try {
    localStorage.setItem(CHOSEN_KEY, JSON.stringify([...new Set([...chosen(), id])]))
  } catch { /* no storage: this tab remembers */ }
}
/** After a secure open the choice is over, as the remembered address is (`rememberByAddress(id, null)`). */
export function forgetPlain (printerId: string | null | undefined) {
  const id = printerId?.toLowerCase()
  if (!id) return
  chosenNow.delete(id)
  asked.delete(id)
  try {
    localStorage.setItem(CHOSEN_KEY, JSON.stringify(chosen().filter(c => c !== id)))
  } catch { /* nothing kept, nothing to forget */ }
}
export const plainChosen = (printerId: string): boolean => chosenNow.has(printerId.toLowerCase()) || chosen().includes(printerId.toLowerCase())

/** For tests: forgets what this tab learned. */
export function forgetLanMemory () {
  failedAt.clear()
  asked.clear()
  chosenNow.clear()
}

/**
 * Whether a plain `ws://` socket to this printer must not be opened from this page yet (KAN-12770): the first one costs
 * the tab its lock, whether or not it connects. So while the secure way is offered, it takes the person's choice.
 */
export async function plainBarred (printerId: string | null | undefined, deps: WtDeps = realWtDeps): Promise<boolean> {
  if (!printerId || !wtTargetById(printerId) || plainChosen(printerId)) return false
  return deps.available()
}

/**
 * A session to the printer, or null: the route is not available here or did not answer. Nothing is torn down by
 * dialling. `probe: false` skips the request that proves the session carries one (the emergency stop sends its own).
 */
export async function dialLanPrinter (
  printerId: string,
  target: WtTarget,
  deps: WtDeps = realWtDeps,
  o: { probe?: boolean, asks?: boolean, urlFor?: typeof wtUrl, refresh?: () => Promise<WebTransportTarget | null> } = {}
): Promise<WebTransportPrinterTransport | null> {
  try {
    // A client build without the call counts as a route that did not work: nothing is left to wait for.
    if (!(await deps.available())) throw new Error('wt: unsupported')
    return await WebTransportPrinterTransport.connect({
      printerId,
      target: asWebTransportTarget(target),
      dial: deps.dial,
      urlFor: o.urlFor ?? wtUrl,
      probe: o.probe,
      refresh: o.refresh,
      // An open waits for the person's answer; the emergency stop never does.
      ...(o.asks ? { asking: async () => (await localNetworkPermission()) === 'prompt' } : {})
    })
  } catch {
    // A path of its own that did not answer (the stop's) says nothing about the route.
    if (!o.urlFor) failedAt.set(printerId.toLowerCase(), Date.now())
    return null
  }
}

let held: { printerId: string, transport: PrinterTransport } | null = null

/** activate.ts says which printer Control has open over WebTransport, or `null` once it is released. */
export function holdLanSession (printerId: string | null, transport?: PrinterTransport) {
  held = printerId && transport ? { printerId: printerId.toLowerCase(), transport } : null
}

/** The printer whose WebTransport session Control holds, open or between redials. */
export const heldLanId = (): string | null => held?.printerId ?? null

/** The open WebTransport session to this printer, if Control holds one. */
export function heldLanSession (printerId: string): PrinterTransport | null {
  return held && held.printerId === printerId.toLowerCase() && !(held.transport as { closed?: boolean }).closed ? held.transport : null
}
