/**
 * A confirmation is tied to what was on screen when it opened. By the "yes" the page may show another printer or
 * another job; then nothing is to be sent, and `line` says why, naming the printer. Not for the emergency stop, which
 * has no confirmation.
 */
export interface OnScreen {
  printerKey: string
  printerName: string
  /** The job the question was about; left out where it is not about a job. */
  jobId?: string | null
  /** Seconds that job has run, where known: the same file started again counts from less. */
  elapsed?: number
}

export type BoundCheck = { ok: true } | { ok: false, reason: 'printer' | 'job', line: string }

export function checkBound (asked: OnScreen, now: OnScreen): BoundCheck {
  if (now.printerKey !== asked.printerKey) {
    return { ok: false, reason: 'printer', line: `You switched to ${now.printerName}, so nothing was sent to ${asked.printerName}.` }
  }
  if (asked.jobId && (now.jobId !== asked.jobId || (now.elapsed ?? 0) < (asked.elapsed ?? 0))) {
    return { ok: false, reason: 'job', line: `The print on ${asked.printerName} changed before you confirmed, so nothing was sent.` }
  }
  return { ok: true }
}
