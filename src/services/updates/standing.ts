import type { AuxUpdateStatus } from './model'
import { CHECK_FAILED, INSTALL_FAILED, noSlotRecord, reasonCode, reasonFor, type UpdateError } from './reasons'

/** Something about updates that didn't work: what, why, when, and the code for support. */
export interface Problem {
  title: string;
  reason: string;
  code: string;
  at: string | null;
}

/** What may be said about a printer's updates from what it reported, and no more. */
export interface Standing {
  /** Only after a check that worked, with nothing on offer and nothing wrong. */
  upToDate: boolean;
  /** A check is running now. */
  checking: boolean;
  /** The printer reports its checks and has never finished one. */
  neverChecked: boolean;
  /** When the last check that worked ended. */
  checkedAt: string | null;
  check: Problem | null;
  install: Problem | null;
}

function problem (title: string, code: string, at: string | null | undefined, check = false): Problem {
  const reason = reasonFor(code, check)
  return { title: reason.title ?? title, reason: reason.text, code, at: at ?? null }
}

/** The last install, when it failed. Also for one the session says failed. */
export function installProblem (status: AuxUpdateStatus | null, error?: UpdateError | null): Problem | null {
  if (!status) return null
  const phase = status.install?.phase
  if (phase !== 'failed' && status.state !== 'failed' && !error) return null
  if (phase !== 'failed' && !error && status.last_error?.kind === 'commit') {
    return problem(INSTALL_FAILED, 'commit', status.last_error.occurred_at ?? status.commit?.last_failure)
  }
  const why = error ?? status.install?.error ?? status.last_error ?? (status.error ? { message: status.error } : null)
  const said = reasonCode(why)
  // A printer that sends `reason` knows why; only an older one is judged by its slots.
  const code = said === 'worker_refused' && !(why && 'reason' in why) && noSlotRecord(status) ? 'no_slot_record' : said
  return problem(INSTALL_FAILED, code, status.install?.finished_at ?? why?.occurred_at)
}

function checkProblem (status: AuxUpdateStatus): Problem | null {
  const check = status.check
  if (!check || check.state === 'running') return null
  // Older printers call a check that found an offer they can't take "succeeded", with the reason only in its error.
  if (check.state === 'failed' || check.error) {
    return problem(CHECK_FAILED, reasonCode(check.error), check.error?.occurred_at ?? check.last_failure, true)
  }
  if (check.state !== 'succeeded' && (check.last_success || check.last_failure)) {
    return problem(CHECK_FAILED, 'check_unfinished', check.last_started, true)
  }
  return null
}

export function standingOf (status: AuxUpdateStatus | null): Standing {
  const check = status?.check
  const problems = { check: status ? checkProblem(status) : null, install: installProblem(status) }
  const nothingOnOffer = !!status && !status.update_available && (!status.target_version || status.target_version === status.current_version)
  return {
    upToDate: check?.state === 'succeeded' && nothingOnOffer && !problems.check && !problems.install,
    checking: check?.state === 'running',
    neverChecked: !!check && check.state !== 'running' && check.state !== 'succeeded' && check.state !== 'failed' && !check.last_success && !check.last_failure,
    checkedAt: check ? check.last_success ?? null : null,
    ...problems
  }
}

/**
 * Whether `now` is the answer to a check asked for after `before` was read.
 * The printer answers the request at once with its old status and checks
 * afterwards, so its old answer must not be shown as the new one.
 */
export function checkAnswered (before: AuxUpdateStatus | null, now: AuxUpdateStatus | null): boolean {
  if (!now) return false
  if (!now.check) return true
  return now.check.state !== 'running' && now.check.last_started !== before?.check?.last_started
}

/** "5 min ago"; empty when there is no time to tell. */
export function agoText (at: string | null | undefined, now = Date.now()): string {
  const then = at ? Date.parse(at) : NaN
  if (!Number.isFinite(then)) return ''
  const minutes = Math.round((now - then) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`
}
