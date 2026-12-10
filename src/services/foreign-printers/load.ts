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
export async function loadForeignRecords (onLate: () => void = () => {}, sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))): Promise<void> {
  const first = await readForeign()
  if (first) {
    setForeignRecords(first)
    return
  }
  foreignRegistry.loading = true
  void (async () => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      await sleep(RETRY_BACKOFF_MS[Math.min(attempt, RETRY_BACKOFF_MS.length - 1)])
      const late = await readForeign(DB_WRITE_TIMEOUT_MS)
      if (late) {
        mergeForeignRecords(late)
        foreignRegistry.loading = false
        onLate()
        return
      }
    }
    // Never answered: say so honestly by no longer claiming to load; the printers page shows what it has.
    foreignRegistry.loading = false
  })()
}
