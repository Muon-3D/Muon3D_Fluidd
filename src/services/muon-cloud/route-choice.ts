import Vue from 'vue'
import { relayChosen } from '@/services/secure-origin/hosted'

/**
 * The route the person chose to each printer (Jack, 9 Nov 2026, KAN-1913,
 * KAN-2080):
 *
 * - An explicit choice (`lan`, `cloud`, `ble`) is held. Control never moves
 *   that session to another route on its own; when it drops, it says so and
 *   offers the other routes.
 * - `auto` (plain Connect) uses the best route that is there, in the order
 *   local network, then Muon3D's cloud relay, then Bluetooth. It fails over
 *   only when a better route is not there, and returns to a better route when
 *   it comes back.
 *
 * A permission refusal says nothing about a route, so nothing here reacts to
 * one (CONTRACT-perms: "Refusals never change the chosen route").
 */
export type RouteMode = 'auto' | 'lan' | 'cloud' | 'ble'
export type Route = 'lan' | 'cloud' | 'ble'

/** Best first. */
export const AUTO_ORDER: readonly Route[] = ['lan', 'cloud', 'ble']

// The existing Auto tick publishes the open printer's reconnect window for the card menu.
export const autoRetry = Vue.observable({
  current: null as { id: string, route: Route, secondsLeft: number | null, fallback: Route[] } | null
})

const MODES_KEY = 'muon.route.modes'
const MODE_NAMES: readonly string[] = ['auto', 'lan', 'cloud', 'ble']
let memoryModes: Record<string, RouteMode> = {}

/**
 * The held choices survive a reload of this tab, like the active printer and the
 * "through Muon3D" choice do: after a reload a chosen route is still held, and
 * auto mode does not move it (#370).
 */
function readModes (): Record<string, RouteMode> {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(MODES_KEY) ?? '{}')
    const modes: Record<string, RouteMode> = {}
    if (parsed && typeof parsed === 'object') {
      for (const [id, mode] of Object.entries(parsed)) {
        if (typeof mode === 'string' && MODE_NAMES.includes(mode)) modes[id] = mode as RouteMode
      }
    }
    return modes
  } catch {
    return { ...memoryModes }
  }
}

function writeModes (modes: Record<string, RouteMode>) {
  memoryModes = { ...modes }
  try {
    sessionStorage.setItem(MODES_KEY, JSON.stringify(modes))
  } catch { /* memory only */ }
}

const state = Vue.observable({
  modes: readModes(),
  /** When the relay last failed for each printer (ms). */
  relayLostAt: {} as Record<string, number>,
  /** The printer the person last asked to open (lower case), or a marker for one with no id. */
  userTarget: null as string | null
})

const key = (printerId: string) => printerId.toLowerCase()

export function chooseRouteMode (printerId: string, mode: RouteMode) {
  Vue.set(state.modes, key(printerId), mode)
  writeModes(state.modes)
}

/**
 * What the person chose for `printerId`; `auto` when they never chose. A
 * "through Muon3D" choice made on the hosted page (kept for the tab) counts as
 * `cloud` when no mode was recorded.
 */
export function routeMode (printerId: string | null | undefined): RouteMode {
  if (!printerId) return 'auto'
  return state.modes[key(printerId)] ?? (relayChosen(printerId) ? 'cloud' : 'auto')
}

export interface RouteAvailability {
  lan: boolean;
  cloud: boolean;
  ble: boolean;
}

/** The route auto mode wants now: the best one that is there, or null. */
export function autoTarget (available: RouteAvailability): Route | null {
  return AUTO_ORDER.find(route => available[route]) ?? null
}

/**
 * Where auto mode should move a session that is on `current` (null: no live
 * session), or null to stay. It moves up to a better route as soon as one is
 * there, and off a dead session to the best route left. It never moves off a
 * live session to a worse route.
 */
export function autoMove (current: Route | null, available: RouteAvailability): Route | null {
  const target = autoTarget(available)
  if (!target || target === current) return null
  if (current === null) return target
  return AUTO_ORDER.indexOf(target) < AUTO_ORDER.indexOf(current) ? target : null
}

/**
 * How long auto mode keeps off the relay after it failed for a printer, at
 * least. The account's printer list says "online" for up to its 10 s poll
 * after the relay is gone, so on its own it would send auto mode straight back
 * to the route it just lost (#370).
 */
export const RELAY_HOLD_MS = 30_000

/** The relay failed for `printerId`: an open through it did not work, or the session on it dropped. */
export function noteRelayLost (printerId: string, now = Date.now()) {
  Vue.set(state.relayLostAt, key(printerId), now)
}

/** When the relay last failed for `printerId`, or undefined. */
export function relayLostAt (printerId: string | null | undefined): number | undefined {
  return printerId ? state.relayLostAt[key(printerId)] : undefined
}

/**
 * Whether auto mode may count the relay as there for a printer the account's
 * list calls online. After a failure it may not until the list was asked
 * after the failure (`listSentAt`) and `RELAY_HOLD_MS` has passed, whichever
 * is later. With no failure, the list is believed.
 */
export function relayTrusted (lostAt: number | undefined, listSentAt: number, now: number): boolean {
  if (lostAt === undefined || lostAt > now) return true
  return listSentAt > lostAt && now - lostAt >= RELAY_HOLD_MS
}

/** How long a failed automatic Bluetooth retry waits before the next: 30 s, doubling, up to 10 min. */
export function autoRetryDelay (failures: number): number {
  return Math.min(10 * 60_000, 30_000 * 2 ** Math.max(0, failures - 1))
}

/**
 * KAN-14567. Time off each unsuccessful way, per printer. Trying another one, or the wait expiring, says
 * nothing about whether this one is fixed. Only a sustained connection on that way clears its history.
 */
export class AutoRouteWaits {
  private readonly waits = new Map<string, { failures: number, until: number }>()

  failed (id: string, way: Route, now: number): number {
    const name = way + ':' + key(id)
    const failures = (this.waits.get(name)?.failures ?? 0) + 1
    const delay = Math.min(600_000, Math.round(autoRetryDelay(failures) * (0.9 + Math.random() * 0.2)))
    this.waits.set(name, { failures, until: now + delay })
    return delay
  }

  waiting (id: string, way: Route, now: number): boolean {
    return now < (this.waits.get(way + ':' + key(id))?.until ?? 0)
  }

  shift (gap: number) {
    for (const wait of this.waits.values()) wait.until += gap
  }

  clear (id: string, way?: Route) {
    for (const route of way ? [way] : AUTO_ORDER) this.waits.delete(route + ':' + key(id))
  }
}

export interface AutoMove extends AbortController {
  /** KAN-14567: once release starts, a stop or a network return cannot undo the handover. */
  taken?: boolean
  /** Remaking the open printer's lost radio link on the same device. */
  reconnect?: boolean
}

/** A person's Try again starts the chosen printer afresh. Never inferred from an automatic open. */
const retryListeners = new Set<(key: string) => void>()

export function onTryAgain (listener: (key: string) => void): () => void {
  retryListeners.add(listener)
  return () => { retryListeners.delete(listener) }
}

// KAN-14567: the mounted Auto controller owns upgrades even between socket retries.
export function autoRunning () {
  return retryListeners.size > 0
}

export function retryAuto (printerId?: string | null) {
  if (printerId) retryListeners.forEach(listener => listener(key(printerId)))
}

/** The person asked to open this printer (null: one with no id, such as a bare address). */
export function noteUserOpen (printerId: string | null | undefined, marker = '?') {
  state.userTarget = printerId ? key(printerId) : marker
}

/**
 * The printer auto mode keeps looking after when its session is gone.
 *
 * - `autoId`: the open printer in auto mode, when there is one; it is the one.
 * - `otherOpen`: a printer is open that auto mode does not look after (a chosen
 *   route, or another printer): nothing to keep.
 * - The person asked to open a printer other than `prev`: they walked away
 *   from it, so it is forgotten and auto mode never dials it (even when what
 *   they opened fails, or while it is still opening).
 * - Otherwise `prev` stays: its route died under the person.
 */
export function nextAutoSeen (
  prev: string | null,
  s: { autoId: string | null; otherOpen: boolean; userTarget: string | null }
): string | null {
  const walkedAway = (id: string | null) => !!id && !!s.userTarget && id.toLowerCase() !== s.userTarget
  if (s.autoId) return walkedAway(s.autoId) ? null : s.autoId
  if (s.otherOpen) return null
  return walkedAway(prev) ? null : prev
}

/** The printer the person last asked to open. */
export function userOpenTarget (): string | null {
  return state.userTarget
}

export interface DropChoice {
  id: 'lan' | 'cloud' | 'ble';
  label: string;
}

/**
 * What the "Bluetooth dropped" sheet offers (Jack, 11 Nov: "connect local
 * network / cloud / try BT again"). Local network only when this page can
 * reach the printer there; the cloud and another try at Bluetooth always, so
 * the sheet never dead-ends.
 */
export function dropChoices (lanReachable: boolean, cloudUsable = true): DropChoice[] {
  const choices: DropChoice[] = []
  if (lanReachable) choices.push({ id: 'lan', label: 'Connect on local network' })
  // Not on this account (not owned, not shared): Muon3D cannot carry it, so it is not offered (KAN-3592).
  if (cloudUsable) choices.push({ id: 'cloud', label: 'Connect via cloud' })
  choices.push({ id: 'ble', label: 'Try Bluetooth again' })
  return choices
}

/**
 * Opens of a printer in flight (a person's, an automatic move, a Bluetooth retry). The one reconnect-on-online
 * owner (App) leaves the network's return alone while any is running (KAN-9446).
 */
const opens = Vue.observable({ running: 0 })

export function beginOpen () {
  opens.running++
}

export function endOpen () {
  opens.running = Math.max(0, opens.running - 1)
}

export function openInFlight (): boolean {
  return opens.running > 0
}

/** Set by the Auto controller while a way it moved to has opened over HTTP and its socket is still awaited. */
export const autoAwaiting = Vue.observable({ on: false })

/** Whether something is on its way to opening: an open that runs, or a move still awaited. */
export function openUnderWay (): boolean {
  return openInFlight() || autoAwaiting.on
}
