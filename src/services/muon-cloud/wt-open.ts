/** Opening a printer over WebTransport (KAN-9628): the session from wt-route.ts, made the page's printer. */
import { WT_REFRESH_BUDGET_MS, withinMs, type WebTransportPrinterTransport } from '@/services/managed-transport/webTransport'
import { clearRelayChoice } from '@/services/secure-origin/hosted'
import { leaveBluetoothRoute } from '@/services/muon-ble/link'
import { letGoAfterStops } from '@/services/control/after-stops'
import { currentOpenGeneration } from '@/services/printer-pages/generation'
import type { AutoMove } from './route-choice'
import { activateWebTransportPrinter } from './activate'
import { discoveryState, localNetworkPermission } from './discovery'
import { directAddressState, rememberByAddress } from './direct-address-state'
import { plainChosen, plainHosts, takePress } from './plain-choice'
import { plainIsOver } from './plain-over'
import { nameAnswersFirst } from './secure-tries'
import { asWebTransportTarget, dialLanPrinter, lanJustFailed, realWtDeps, wtTargetById, type WtDeps, type WtTarget } from './wt-route'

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
 * Asked before anything plain to a printer (KAN-12770, KAN-13413), for every printer. The secure way without the name is
 * tried to its end first, and the plain one is used only after the person's own choice.
 * `go`: the hosts the choice holds for. 'opened': the secure way opened it. 'named': its secure name answered meanwhile,
 * for the caller to open. 'ask': the person has not chosen the unencrypted way.
 * `quiet`: nobody pressed (KAN-13896). Only the choice is read: nothing is dialled and no press is used up.
 */
export async function secureBeforePlain (
  o: { key: string, hosts: ReadonlyArray<string>, printerId?: string | null, label: string, endpointId?: string | null, temporary?: boolean, isCurrent?: () => boolean, quiet?: boolean }
): Promise<{ go: string[] } | 'opened' | 'named' | 'ask' | 'unanswered' | 'blocked' | 'stale'> {
  const stale = () => !!o.isCurrent && !o.isCurrent()
  // Just pressed: the secure ways have had their time, and the person has said what they want.
  const pressed = !o.quiet && takePress(o.key)
  const id = o.printerId
  const target = wtTargetById(id)
  if (!o.quiet && !pressed && id && target && !lanJustFailed(id) && await realWtDeps.available()) {
    const session = await dialForOpen(id, target)
    if (stale()) {
      session?.close()
      return 'stale'
    }
    if (session && await openOverWebTransport({ ...o, printerId: id }, target, realWtDeps, session, o.temporary)) return 'opened'
  }
  if (plainChosen(o.key)) {
    // Chosen earlier: a name that is only slow comes before it.
    if (!o.quiet && !pressed && id && await nameAnswersFirst(id)) return stale() ? 'stale' : 'named'
    if (stale()) return 'stale'
    const listed = discoveryState.cloudAt ? !!id && discoveryState.cloud.some(p => p.printerId.toLowerCase() === id.toLowerCase()) : null
    const go = plainHosts(o.key, o.hosts, listed)
    if (go.length) return { go }
  }
  // KAN-12812: with the browser's permission refused the plain way is shut too: it is not offered.
  const permission = await localNetworkPermission()
  if (permission === 'denied') return 'blocked'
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
  mayTakeOver?: () => boolean,
  move?: AutoMove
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
  const ok = await activateWebTransportPrinter({ ...o, temporary, ...(move ? { move } : {}), ...(mayTakeOver ? { mayTakeOver } : {}) }, connect)
  if (ok) {
    clearRelayChoice(o.printerId)
    const at = currentOpenGeneration()
    // Not awaited: the printer is open, and only what is left behind waits for a stop.
    letGoAfterStops(() => leaveBluetoothRoute(o.printerId), () => at === currentOpenGeneration()).catch(() => {})
    // Encrypted: the by-address notice and its memory do not apply.
    directAddressState.host = null
    rememberByAddress(o.printerId, null)
    plainIsOver(o.printerId)
  }
  return ok
}
