import { missingFor } from './parts'

export const BUSY_LINE = 'The printer is busy, so this was not started. Try again when it has finished.'
export const PARTS_LINE = 'Not started: a part is missing. Fit it, then start again.'

/**
 * Why a print must not be started on a printer with this status (KAN-13018); null when it may. The one rule for every
 * way a start is sent. `state` is the printer's state where the caller knows more than `print_stats` ('busy').
 */
export function printBlock (status: unknown, state?: string): string | null {
  if (missingFor(status, 'print').length) return PARTS_LINE
  const s = status as { m1_machine?: { gate?: unknown } | null, print_stats?: { state?: string } } | null | undefined
  if (s?.m1_machine?.gate || ['printing', 'paused', 'busy'].includes(state ?? s?.print_stats?.state ?? '')) return BUSY_LINE
  return null
}
