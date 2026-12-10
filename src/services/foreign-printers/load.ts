import { foreignRegistry, mergeForeignRecords, setForeignRecords } from './registry'
import { DB_WRITE_TIMEOUT_MS, readForeign } from './store'
import type { ForeignPrinterRecord } from './types'

/** Pauses between background attempts, then the last one for every attempt after (KAN-9701). */
export const RETRY_BACKOFF_MS = [0, 1000, 2000, 5000, 10000, 30000]
const MAX_ATTEMPTS = 40
/** The first read waits this long: a healthy database answers in a few ms, and the mount waits for no more than this (measured: 1.17 s mount healthy, +0.9 s with a 1 s wait). */
export const FIRST_READ_MS = 300

/** Starts the first read; call it at the top of start-up so it runs in step with appInit. */
export function startFirstRead (): Promise<ForeignPrinterRecord[] | null> {
  return readForeign(FIRST_READ_MS)
}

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

export async function loadForeignRecords (
  onLate: () => void = () => {},
  sleep: Sleep = realSleep,
  /** A read already under way (started at the top of start-up, in step with appInit), so its wait is not added to the mount. */
  started?: Promise<ForeignPrinterRecord[] | null>
): Promise<void> {
  const first = await (started ?? startFirstRead())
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
  ;(async () => {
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
  })().catch(() => {
    // A read that threw is the same as one that never answered: unreadable, with the Retry, never "none".
    foreignRegistry.loading = false
    foreignRegistry.unreadable = true
  })
}

/** The Retry after the budget ran out: the same background read again. */
export function retryForeignRecords (): void {
  startBackgroundRead()
}
