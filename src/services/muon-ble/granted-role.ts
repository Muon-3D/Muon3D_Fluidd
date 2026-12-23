/**
 * The role an Open printer granted this browser over Bluetooth (D-166, KAN-4309).
 *
 * muon-link admits a stranger on an Open printer as an OpenGuest with the
 * Operator role. No account holds such a printer, so `cloudState.printers`
 * has no entry with a role for it; this is where Control records what the
 * printer itself said, read from `GET /muon-link/pairing`. It lives in memory
 * only, per connect: a reload or a new connect asks the printer again, so a
 * printer that has since been locked down is never remembered as open.
 *
 * Only an answer of `entry: "open"` grants anything. A protected printer, a
 * refusal, a missing field or an unreadable answer records nothing. The role
 * is never above Operator: an explicit `role` in the answer can only lower it.
 *
 * KAN-12957: while the session is open the answer is followed, not read once.
 * A read that got no answer is not "no": it is asked again until the printer
 * has said, and meanwhile the page says it is checking. A printer whose level
 * changes is asked again at once.
 */
import Vue from 'vue'
import { entryOf, openByProtection, parsedProtection, PAIRING_PATH, PROTECTION_PATH } from './entry'
import { policyRefusedText } from '@/services/managed-transport/refusal'

export type GrantedRole = 'operator' | 'viewer'

/** What a control says while it is not known yet whether this person may use it. */
export const CHECKING_RIGHTS = 'Checking what you can do here…'

const granted = Vue.observable({
  roles: {} as Record<string, GrantedRole>,
  checking: {} as Record<string, boolean>
})

/** The role an Open printer's pairing answer grants a stranger; null when it grants none. */
export function grantedRoleOf (body: unknown): GrantedRole | null {
  if (entryOf(body) !== 'open') return null
  const role = (body as { role?: unknown } | null)?.role
  if (role === undefined || role === null) return 'operator'
  return role === 'operator' || role === 'viewer' ? role : null
}

/** What `printerId` granted this browser, or null. */
export function grantedRoleFor (printerId: string | null | undefined): GrantedRole | null {
  return printerId ? granted.roles[printerId.toLowerCase()] ?? null : null
}

/** True while the printer has not said yet what this browser may do: neither a yes nor a no. */
export function checkingRightsFor (printerId: string | null | undefined): boolean {
  return !!printerId && granted.checking[printerId.toLowerCase()] === true
}

export function forgetGrantedRole (printerId: string) {
  Vue.delete(granted.roles, printerId.toLowerCase())
}

/**
 * The waits while a session is followed; the last one repeats for as long as the printer has not answered. A hidden tab
 * asks nothing after its first question until it is looked at again.
 */
export const FOLLOW_DELAYS_MS = [400, 1200, 2500, 5000, 10_000, 20_000, 30_000]

/** An answer that has not come by now was lost: neither the transport nor the radio gives up by itself. */
export const GRANT_READ_TIMEOUT_MS = 8_000

type FetchPath = (path: string) => Promise<Response>
/**
 * The printer's word on this browser; `unread` when it has given none; `elsewhere` while the session is not carried over
 * Bluetooth, so that nothing it says is about a guest here.
 */
type Word = { role: GrantedRole | null } | 'unread' | 'elsewhere'

export interface FollowOptions {
  /**
   * True once the printer has let this browser in and the session really travels over Bluetooth (`bluetoothCarrying`),
   * not merely that the person chose Bluetooth. Only then may muon-link's Owner-only policy refusing the pairing read
   * mean "an Open printer's guest, not its owner". It is not enough alone: a Viewer admitted by a paired key on a
   * Protected printer is refused the same way, so the printer must also say it is Open (`/server/muon/protection`,
   * level 0). A printer that refuses that read too (older muon-link) grants nothing: read-only.
   */
  admitted?: () => boolean | Promise<boolean>
  /** Waits between tries; tests pass zeros. */
  delaysMs?: number[]
}

async function inTime (asked: Promise<Response>): Promise<Response> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      asked,
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('no answer in time')), GRANT_READ_TIMEOUT_MS) })
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** An Operator guest only where the printer itself says it is Open; a refusal or another level is a no, no answer is none. */
async function openGuestRole (fetchPath: FetchPath): Promise<Word> {
  const answer = await inTime(fetchPath(PROTECTION_PATH))
  if (answer.status >= 500) return 'unread'
  if (!answer.ok) return { role: null }
  const body = await answer.json()
  if (openByProtection(body)) return { role: 'operator' }
  // A 200 that names no level is a printer still starting, not a locked one.
  return parsedProtection(body) ? { role: null } : 'unread'
}

/** One read. A printer's own answer, a refusal included, is its word; nothing back, a 5xx or an unreadable body is not. */
async function readOnce (fetchPath: FetchPath, admitted: FollowOptions['admitted']): Promise<Word> {
  try {
    const answer = await inTime(fetchPath(PAIRING_PATH))
    if (answer.ok) return { role: grantedRoleOf(await answer.json()) }
    if (answer.status >= 500) return 'unread'
    if (answer.status === 403 && admitted && policyRefusedText(await answer.text().catch(() => ''))) {
      return await admitted() ? await openGuestRole(fetchPath) : 'elsewhere'
    }
    return { role: null }
  } catch {
    return 'unread'
  }
}

function record (printerId: string, role: GrantedRole | null) {
  if (role) Vue.set(granted.roles, printerId.toLowerCase(), role)
  else forgetGrantedRole(printerId)
}

export interface FollowedRights {
  /**
   * Asks the printer again now. `lost`: the printer has just said it is not open any more, so what it granted is taken
   * back at once and only a new yes brings it back.
   */
  ask (lost?: boolean): void;
  /** Ends it and forgets what was granted: the session is over, or another printer is open. */
  stop (): void;
}

/**
 * Follows what the printer lets this browser do for as long as the session lasts (KAN-12957). It starts as "checking"
 * and stays that until the printer has said yes or no, however long the printer takes to know it itself.
 */
export function followGrantedRole (printerId: string, fetchPath: FetchPath, options: FollowOptions = {}): FollowedRights {
  const id = printerId.toLowerCase()
  const delays = options.delaysMs ?? FOLLOW_DELAYS_MS
  let round = 0
  let stopped = false
  /** Ends the pause under way: its round is over, or the page is looked at again. */
  let wake: () => void = () => {}
  const pause = (ms: number) => new Promise<void>(resolve => {
    const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
    let over = false
    const done = () => {
      clearTimeout(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', seen)
      resolve()
    }
    const seen = () => { if (over && !hidden()) done() }
    const timer = setTimeout(() => { over = true; seen() }, ms)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', seen)
    wake = done
  })
  const settle = (role: GrantedRole | null) => {
    record(id, role)
    Vue.delete(granted.checking, id)
  }
  const run = async () => {
    const mine = ++round
    wake()
    const current = () => !stopped && mine === round
    // A yes that still stands is not taken away to be asked for again.
    if (!grantedRoleFor(id)) Vue.set(granted.checking, id, true)
    for (let attempt = 0; current(); attempt++) {
      const word = await readOnce(fetchPath, options.admitted)
      if (!current()) return
      if (typeof word === 'object') {
        settle(word.role)
        return
      }
      // Nothing to wait for while another way carries the session: asked again all the same, as it can come back.
      if (word === 'elsewhere') Vue.delete(granted.checking, id)
      await pause(delays[Math.min(attempt, delays.length - 1)])
    }
  }
  forgetGrantedRole(id)
  run()
  return {
    ask (lost = false) {
      if (stopped) return
      if (lost) forgetGrantedRole(id)
      run()
    },
    stop () {
      if (stopped) return
      stopped = true
      wake()
      settle(null)
    }
  }
}
