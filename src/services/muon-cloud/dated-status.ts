import i18n from '@/plugins/i18n'
import { watchEffect } from 'vue'
import { presenceClock, presenceState } from './local-presence'
import { CURRENT_MS, currentReading, lastReading, readingState } from '@/util/last-reading'
import type { PrinterStatus } from './status'

/** A failure updates the poll time, never the time of the observation. */
export function datedStatus (status: PrinterStatus | undefined, now: number, lost = false) {
  if (!status) return
  const at = status.reachable ? status.updatedAt : status.lastContactAt
  if (!lost && status.reachable && (status.via !== 'relay' || currentReading(at, now))) return
  const state = readingState(status.state)
  if (!state) return
  return { state, at, label: lastReading(state, status.progress, at, now, i18n) }
}

/** The switcher and file picker can stay open across the boundary between presence ticks. */
export function watchReadingAge (read: () => Record<string, PrinterStatus>) {
  return watchEffect(cleanup => {
    const now = presenceClock()
    let delay = Infinity
    for (const status of Object.values(read())) {
      if (status?.reachable && status.via === 'relay' && currentReading(status.updatedAt, now)) {
        delay = Math.min(delay, status.updatedAt + CURRENT_MS - now)
      }
    }
    if (!Number.isFinite(delay)) return
    const timer = window.setTimeout(() => { presenceState.now = Date.now() }, delay)
    cleanup(() => window.clearTimeout(timer))
  })
}
