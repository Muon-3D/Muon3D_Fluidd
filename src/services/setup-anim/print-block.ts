export const BUSY_LINE = 'The printer is busy, so this was not started. Try again when it has finished.'

/** Codes that only say the printer is still looking; a moment at start-up, not something to fix. */
const CHECKING = ['column_reading', 'plate_unknown']

/**
 * Checks the printer finishes by itself just after a part is fitted. No start is sent while one runs, and a waiting
 * print is kept for when they are done.
 */
export const PASSING = ['bed_power_starting', 'hotend_detecting']

/** The printer's missing codes, in a person's words (Klipper's m1_machine gives the codes; the words are Control's). */
const WORDS: Record<string, string> = {
  column_absent: 'Fit the Z column',
  column_unlocked: 'Push the Z column lever down',
  column_unknown: 'Push the Z column lever fully down',
  plate_absent: 'Fit the build plate',
  toolhead_disconnected: 'Connect the toolhead',
  hotend_detecting: 'Wait while the hot end is detected',
  hotend_failed: 'The hot end sensor has a fault',
  load_cell_fault: 'The load cell has a fault',
  filament_absent: 'Load filament',
  filament_not_grabbed: 'Pull the filament out and insert it again',
  bed_power_starting: 'Wait while the bed powers up',
  bed_power_inhibited: 'Bed power is held off',
  bed_power_fault: 'The bed has a power fault',
  fan_fault: 'The hot-end fan has a fault'
}

export const missingWords = (code: string): string => WORDS[code] ?? 'Something is missing. Check the printer\'s screen'

/** What the printer says a print still needs, without the codes that only mean "checking". */
export function missingForPrint (codes: unknown): string[] {
  return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string' && !CHECKING.includes(c) && c !== 'start_unconfirmed') : []
}

interface Status {
  m1_machine?: { missing?: { print?: unknown } | null, gate?: unknown, activity?: string } | null
  print_stats?: { state?: string }
}

/** Activities of `m1_machine` in which the printer takes no new print: homing and loading are `busy`. */
const BUSY_ACTIVITIES = ['busy', 'printing', 'paused', 'preparing', 'waiting']

/**
 * Why a print must not be started on a printer with this status (KAN-13018); null when it may. The one rule for every
 * way a start is sent. `state` is the printer's state where the caller knows more than `print_stats` ('busy'). `besides`
 * are codes the caller waits out itself.
 */
export function printBlock (status: unknown, state?: string, besides: string[] = []): string | null {
  const s = status as Status | null | undefined
  const missing = missingForPrint(s?.m1_machine?.missing?.print).filter(code => !besides.includes(code))
  if (missing.length) return `Not started. ${missing.map(missingWords).join('. ')}.`
  if (s?.m1_machine?.gate ||
    BUSY_ACTIVITIES.includes(s?.m1_machine?.activity ?? '') ||
    ['printing', 'paused', 'busy'].includes(state ?? s?.print_stats?.state ?? '')) return BUSY_LINE
  return null
}
