/**
 * The WebTransport way into a printer on this network from the hosted page (KAN-9628).
 *
 * Order on the hosted page: the printer's secure name, then WebTransport (here), then its address over plain http
 * (Local Network Access, labelled "not encrypted", never silent), then the relay for a linked printer. This is the
 * second step: it needs no DNS and no account, only the private address and certificate hashes the service reports
 * for a printer beside this browser, so it also opens a printer that is not on any account.
 */
import { WebTransportPrinterTransport, WT_REFRESH_BUDGET_MS, withinMs, type WebTransportTarget } from '@/services/managed-transport/webTransport'
import { clearRelayChoice } from '@/services/secure-origin/hosted'
import { stopUsingBluetoothFor } from '@/services/muon-ble/link'
import { activateWebTransportPrinter } from './activate'
import { directAddressState, rememberByAddress } from './direct-address-state'
import { discoveryState, isOwnHotspot, refreshCloudNearby, type CloudNearbyPrinter } from './discovery'
import { dialWebTransport, webTransportAvailable } from './iroh'
import { isPrivateIpv4, wtUrl, type WtNearby } from './wt'

export interface WtTarget {
  /** Private IPv4 addresses to try, the printer's own hotspot last or never. */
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
export function wtTargetFor (nearby: CloudNearbyPrinter | undefined, env: WtEnvironment = currentWtEnvironment()): WtTarget | null {
  if (!env.https || !env.hasWebTransport || !nearby?.wt) return null
  const addrs = nearby.localAddrs.filter(a => isPrivateIpv4(a) && !isOwnHotspot(a)).slice(0, 3)
  return addrs.length ? { addrs, wt: nearby.wt } : null
}

export interface WtDeps {
  available: () => Promise<boolean>;
  dial: typeof dialWebTransport;
  /** The service's nearby list, read again. */
  refreshNearby?: () => Promise<unknown>;
}

const realDeps: WtDeps = { available: webTransportAvailable, dial: dialWebTransport, refreshNearby: () => refreshCloudNearby() }

const asTarget = (t: WtTarget): WebTransportTarget => ({ addrs: t.addrs, port: t.wt.port, certHashes: t.wt.cert_hashes })

/** The printer's current WebTransport target from the nearby list, read afresh; null when the entry no longer has one. */
async function freshTarget (printerId: string, deps: WtDeps): Promise<WtTarget | null> {
  // The service may be out of reach while the LAN is not: wait for it a moment, then use the list as it stands.
  if (deps.refreshNearby) await withinMs(deps.refreshNearby(), WT_REFRESH_BUDGET_MS)
  const want = printerId.toLowerCase()
  return wtTargetFor(discoveryState.cloud.find(c => c.printerId.toLowerCase() === want))
}

/**
 * Opens the printer over WebTransport, in place, as a local printer. False when the route is not available here or
 * did not answer: the caller then goes on to the next route, never silently to an unencrypted one.
 *
 * Every open after the first (the reconnect control, a session that died) reads the nearby list again first, so the
 * addresses and certificate hashes are the printer's current ones, not the ones this page first saw.
 */
export async function openOverWebTransport (
  o: { printerId: string, label: string, endpointId?: string | null },
  target: WtTarget,
  deps: WtDeps = realDeps
): Promise<boolean> {
  if (!(await deps.available())) return false
  let first = true
  const current = async (): Promise<WebTransportTarget> => {
    const fresh = first ? null : await freshTarget(o.printerId, deps).catch(() => null)
    first = false
    return asTarget(fresh ?? target)
  }
  const ok = await activateWebTransportPrinter(o, async () => WebTransportPrinterTransport.connect({
    printerId: o.printerId,
    target: await current(),
    dial: deps.dial,
    urlFor: wtUrl,
    // A session that dies is dialled again by the transport, from the list read again.
    refresh: async () => {
      const fresh = await freshTarget(o.printerId, deps)
      return fresh ? asTarget(fresh) : null
    }
  }))
  if (ok) {
    clearRelayChoice(o.printerId)
    stopUsingBluetoothFor(o.printerId)
    // Encrypted: the by-address notice and its memory do not apply.
    directAddressState.host = null
    rememberByAddress(o.printerId, null)
  }
  return ok
}
