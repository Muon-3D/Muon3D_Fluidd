/**
 * Joining another network moves the printer off the link this page reaches it
 * on (and, on the hotspot, can move the hotspot's channel), so the answer to
 * POST /wifi/connect often never arrives. No answer is not a failure: ask the
 * printer which network it is on once it can be reached again.
 */

const DROPPED_CODES = new Set(['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ERR_CANCELED'])

/** The request got no answer from the printer: the link dropped, or a proxy in between gave up. */
export function linkDropped (error: unknown): boolean {
  const e = error as { name?: string, code?: string, message?: string, request?: unknown, response?: { status?: number } } | null
  if (!e || e.name === 'RemoteAuxRefused') return false
  const status = e.response?.status
  if (status !== undefined) return status === 502 || status === 504
  return DROPPED_CODES.has(e.code ?? '') || e.message === 'Network Error' || e.request !== undefined
}

/** What POST /wifi/connect answered: MuonOS says `restored` when the join failed and it went back. */
export function restoredFrom (data: unknown): { previous: string, warning: string } | null {
  const d = data as { status?: string, ssid?: string, warning?: string } | null
  if (d?.status !== 'restored') return null
  return { previous: String(d.ssid ?? ''), warning: String(d.warning ?? '') }
}

export type JoinOutcome = 'joined' | 'failed' | 'unknown'

export interface JoinCheck {
  outcome: JoinOutcome
  /** For `failed`: the network the printer answered on after the deadline, '' for none. */
  current: string
}

/**
 * MuonOS finishes a join, and any restore of the previous network, inside its
 * 60 s request deadline (PROXY_REQUEST_TIMEOUT_S). Until then the printer
 * answering on the old network, or on none, only means it is still switching.
 * 15 s more lets the link come back.
 */
export const JOIN_DEADLINE_MS = 75_000
export const JOIN_CHECK_EVERY_MS = 3000

/** The join POST gets MuonOS's 60 s request deadline plus 5 s; past that it counts as a dropped link. */
export const JOIN_POST_TIMEOUT_MS = 65_000
/** One /wifi/current probe: an unanswered one is a failed probe, not a wait without end. */
export const JOIN_PROBE_TIMEOUT_MS = 8000

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/**
 * `work`, or a dropped-link error (ECONNABORTED) once `ms` passes with no
 * answer. The request itself is not aborted: only the wait for it ends.
 */
export function withDeadline<T> (work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error(`No answer in ${ms} ms`), { code: 'ECONNABORTED', request: {} })), ms)
    work.then(
      value => { clearTimeout(timer); resolve(value) },
      error => { clearTimeout(timer); reject(error) }
    )
  })
}

/**
 * Asks `current` (GET /wifi/current) every few seconds from `since` (when the
 * join was sent). `joined` as soon as the printer is on `ssid`. `failed` only
 * when it answers after the deadline on another network, or on none. `unknown`
 * when it gave no answer after the deadline: this device can't reach it now.
 */
export async function confirmJoin (
  ssid: string,
  current: () => Promise<{ ssid?: string | null } | null | undefined>,
  {
    since = Date.now(),
    deadlineMs = JOIN_DEADLINE_MS,
    everyMs = JOIN_CHECK_EVERY_MS,
    wanted = () => true,
    probeMs = JOIN_PROBE_TIMEOUT_MS
  }: { since?: number, deadlineMs?: number, everyMs?: number, wanted?: () => boolean, probeMs?: number } = {}
): Promise<JoinCheck> {
  const target = ssid.trim()
  for (;;) {
    await sleep(everyMs)
    if (!wanted()) return { outcome: 'unknown', current: '' }
    const late = Date.now() - since >= deadlineMs
    try {
      const now = ((await withDeadline(current(), probeMs))?.ssid ?? '').trim()
      if (now === target) return { outcome: 'joined', current: now }
      if (late) return { outcome: 'failed', current: now }
    } catch {
      if (late) return { outcome: 'unknown', current: '' }
    }
  }
}

/**
 * Only a network that says it is open skips the password dialog (nmcli prints "--" for none).
 * A blank or unknown security is treated as secured: asking for a password is the safe mistake.
 */
export function isOpenNetwork (security?: string | null): boolean {
  return /^\s*(open|none|--)\s*$/i.test(security ?? '')
}
