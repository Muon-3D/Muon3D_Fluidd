import { foreignRegistry, mergeForeignRecords, setForeignRecords } from './registry'
import { DB_WRITE_TIMEOUT_MS, readForeignOutcome } from './store'
import type { ForeignReadOutcome } from './store'

/** Pauses between background attempts, then the last one for every attempt after (KAN-9701). */
export const RETRY_BACKOFF_MS = [0, 1000, 2000, 5000, 10000, 30000]
/** Slow or blocked opens are waited on for this long in all, then the registry falls back to its empty state (KAN-9701). */
export const SLOW_READ_BUDGET_MS = 30000
const MAX_ATTEMPTS = 12
/** The first read waits this long: a healthy database answers in a few ms, and the mount waits for no more than this (measured: 1.17 s mount healthy, +0.9 s with a 1 s wait). */
export const FIRST_READ_MS = 300

/** The 300 ms budget limits the mount, not the useful lifetime of the read.
 * Race only at handoff. When both have settled, the first entry (the answer)
 * wins, even if the deadline passed while appInit was still running. */
export function startFirstRead () {
  const read = readForeignOutcome(DB_WRITE_TIMEOUT_MS).catch(() => ({ status: 'failed' as const }))
  const deadline = new Promise<ForeignReadOutcome>(resolve => {
    setTimeout(() => resolve({ status: 'slow' }), FIRST_READ_MS)
  })
  return () => Promise.race([read, deadline])
}

/**
 * Reads the saved browser-only printers for start-up. Resolves after the FIRST attempt (0.3 s at most), so
 * mounting never waits longer. If the database did not answer, the registry is marked `loading` (not empty: the
 * Printers page and a printer's own address wait rather than say "none" or "not found") and the read goes on
 * in the background with backoff until it answers; the records are then merged in (a printer forgotten
 * meanwhile stays gone, one added meanwhile stays) and `onLate` runs.
 *
 * Only a SLOW database (open timed out, or blocked by another tab) is waited on, and for at most
 * `SLOW_READ_BUDGET_MS` in all. A FAILED one (error, blocked storage, no IndexedDB) is an answer: no saved
 * printers, `loading` cleared, so the welcome screen and "not found" behave as without this feature.
 */
type Sleep = (ms: number) => Promise<void>
const realSleep: Sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let lateHandler: () => void = () => {}
let lateSleep: Sleep = realSleep

export async function loadForeignRecords (
  onLate: () => void = () => {},
  sleep: Sleep = realSleep,
  /** A read already under way (started at the top of start-up, in step with appInit), so its wait is not added to the mount. */
  started?: Promise<ForeignReadOutcome>
): Promise<void> {
  const first = await (started ?? readForeignOutcome(FIRST_READ_MS))
  if (first.status === 'ok') {
    setForeignRecords(first.records)
    return
  }
  if (first.status === 'failed') {
    foreignRegistry.loading = false
    foreignRegistry.unreadable = false
    return
  }
  lateHandler = onLate
  lateSleep = sleep
  startBackgroundRead()
}

function startBackgroundRead (): void {
  foreignRegistry.loading = true
  foreignRegistry.unreadable = false
  const giveUp = () => {
    // Failed, or still not answering after the budget: the normal empty state (no saved printers).
    if (foreignRegistry.loading) foreignRegistry.loading = false
  }
  ;(async () => {
    const deadline = Date.now() + SLOW_READ_BUDGET_MS
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const wait = Math.min(RETRY_BACKOFF_MS[Math.min(attempt, RETRY_BACKOFF_MS.length - 1)], deadline - Date.now())
      if (wait < 0) break
      await lateSleep(wait)
      // The Printers page read them first (loadForeign): nothing left to wait for.
      if (!foreignRegistry.loading) return
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      const outcome = await readForeignOutcome(Math.min(DB_WRITE_TIMEOUT_MS, remaining))
      if (outcome.status === 'ok') {
        mergeForeignRecords(outcome.records)
        foreignRegistry.loading = false
        lateHandler()
        return
      }
      if (outcome.status === 'failed') break
    }
    giveUp()
  })().catch(giveUp)
}

/** The Retry after the budget ran out: the same background read again. */
export function retryForeignRecords (): void {
  startBackgroundRead()
}
