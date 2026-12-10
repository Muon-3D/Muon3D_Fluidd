import { foreignRegistry, mergeForeignRecords, setForeignRecords } from './registry'
import { DB_WRITE_TIMEOUT_MS, readForeign } from './store'

/** Pauses between background attempts, then the last one for every attempt after (KAN-9701). */
export const RETRY_BACKOFF_MS = [0, 1000, 2000, 5000, 10000, 30000]
const MAX_ATTEMPTS = 40

/**
 * Reads the saved browser-only printers for start-up. Resolves after the FIRST attempt (about 1 s at most), so
 * mounting never waits longer. If the database did not answer, the registry is marked `loading` (not empty: the
 * Printers page and a printer's own address wait rather than say "none" or "not found") and the read goes on
 * in the background with backoff until it answers; the records are then merged in (a printer forgotten
 * meanwhile stays gone, one added meanwhile stays) and `onLate` runs.
 */
type Sleep = (ms: number) => Promise<void>
const realSleep: Sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let lateHandler: () => void = () => {}
let lateSleep: Sleep = realSleep

export async function loadForeignRecords (onLate: () => void = () => {}, sleep: Sleep = realSleep): Promise<void> {
  const first = await readForeign()
  if (first) {
    setForeignRecords(first)
    return
  }
  lateHandler = onLate
  lateSleep = sleep
  startBackgroundRead()
}

function startBackgroundRead (): void {
  foreignRegistry.loading = true
  foreignRegistry.unreadable = false
  void (async () => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      await lateSleep(RETRY_BACKOFF_MS[Math.min(attempt, RETRY_BACKOFF_MS.length - 1)])
      // The Printers page read them first (loadForeign): nothing left to wait for.
      if (!foreignRegistry.loading) return
      const late = await readForeign(DB_WRITE_TIMEOUT_MS)
      if (late) {
        mergeForeignRecords(late)
        foreignRegistry.loading = false
        lateHandler()
        return
      }
    }
    // Never answered: not "loading" any more, and not "none" either: the page says it could not read them, with a Retry.
    foreignRegistry.loading = false
    foreignRegistry.unreadable = true
  })()
}

/** The Retry after the budget ran out: the same background read again. */
export function retryForeignRecords (): void {
  startBackgroundRead()
}
