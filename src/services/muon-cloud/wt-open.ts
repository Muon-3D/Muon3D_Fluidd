/** Opening a printer over WebTransport (KAN-9628): the session from wt-route.ts, made the page's printer. */
import { WT_REFRESH_BUDGET_MS, withinMs, type WebTransportPrinterTransport } from '@/services/managed-transport/webTransport'
import { clearRelayChoice } from '@/services/secure-origin/hosted'
import { leaveBluetoothRoute } from '@/services/muon-ble/link'
import { activateWebTransportPrinter } from './activate'
import { localNetworkPermission } from './discovery'
import { directAddressState, rememberByAddress } from './direct-address-state'
import { asWebTransportTarget, dialLanPrinter, forgetPlain, lanJustFailed, notePlainAsked, plainChosen, realWtDeps, wtTargetById, type WtDeps, type WtTarget } from './wt-route'

/** The printer's current target from the nearby list, read afresh; null when the entry no longer has one. */
async function freshTarget (printerId: string, deps: WtDeps): Promise<WtTarget | null> {
  // The service may be out of reach while the LAN is not: wait for it a moment, then use the list as it stands.
  if (deps.refreshNearby) await withinMs(deps.refreshNearby(), WT_REFRESH_BUDGET_MS)
  return wtTargetById(printerId)
}

/** Dials the printer, re-reading the nearby list before every redial so addresses and hashes are current. */
export function dialForOpen (printerId: string, target: WtTarget, deps: WtDeps = realWtDeps): Promise<WebTransportPrinterTransport | null> {
  return dialLanPrinter(printerId, target, deps, {
    asks: true,
    refresh: async () => {
      const fresh = await freshTarget(printerId, deps)
      return fresh ? asWebTransportTarget(fresh) : null
    }
  })
}

/**
 * Asked before anything plain to a printer (KAN-12770): where the secure way is offered it is tried to its end first.
 * 'go': the plain way may be used. 'opened': the secure way opened it. 'ask': it failed and the person has not chosen
 * the unencrypted way.
 */
export async function secureBeforePlain (
  o: { printerId: string, label: string, endpointId?: string | null, temporary?: boolean, isCurrent?: () => boolean }
): Promise<'go' | 'opened' | 'ask' | 'unanswered' | 'blocked' | 'stale'> {
  const target = wtTargetById(o.printerId)
  if (!target || !(await realWtDeps.available())) return 'go'
  if (!lanJustFailed(o.printerId)) {
    const session = await dialForOpen(o.printerId, target)
    if (o.isCurrent && !o.isCurrent()) {
      session?.close()
      return 'stale'
    }
    if (session && await openOverWebTransport(o, target, realWtDeps, session, o.temporary)) return 'opened'
  }
  if (plainChosen(o.printerId)) return 'go'
  // KAN-12812: with the browser's permission refused the plain way is shut too: it is not offered.
  const permission = await localNetworkPermission()
  if (permission === 'denied') return 'blocked'
  notePlainAsked(o.printerId)
  return permission === 'prompt' ? 'unanswered' : 'ask'
}

/**
 * Opens the printer over WebTransport, in place, as a local printer. False when the route did not answer: the caller
 * goes on to the next route, never silently to an unencrypted one. `ready` is a session already dialled.
 */
export async function openOverWebTransport (
  o: { printerId: string, label: string, endpointId?: string | null },
  target: WtTarget,
  deps: WtDeps = realWtDeps,
  ready?: WebTransportPrinterTransport | null,
  temporary?: boolean,
  mayTakeOver?: () => boolean
): Promise<boolean> {
  let pending = ready ?? await dialForOpen(o.printerId, target, deps)
  if (!pending) return false
  const connect = async () => {
    const first = pending
    pending = null
    // Every open after the first (the reconnect control) reads the nearby list again first.
    const session = first ?? await dialForOpen(o.printerId, await freshTarget(o.printerId, deps) ?? target, deps)
    if (!session) throw new Error('wt: unreachable')
    return session
  }
  const ok = await activateWebTransportPrinter({ ...o, temporary, ...(mayTakeOver ? { mayTakeOver } : {}) }, connect)
  if (ok) {
    clearRelayChoice(o.printerId)
    leaveBluetoothRoute(o.printerId)
    // Encrypted: the by-address notice and its memory do not apply.
    directAddressState.host = null
    rememberByAddress(o.printerId, null)
    forgetPlain(o.printerId)
  }
  return ok
}
