import i18n from '@/plugins/i18n'
import { currentReading, lastReading, readingState } from '@/util/last-reading'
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
