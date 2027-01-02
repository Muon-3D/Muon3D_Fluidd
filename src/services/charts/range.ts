/** The time range the header shares with every chart. */
export const CHART_RANGES = [
  { value: 60, label: '1 min' },
  { value: 600, label: '10 min' },
  { value: 3600, label: '1 h' }
]

/** The ranges, those longer than the printer keeps turned off. */
export function chartRanges (retentionSeconds: number): Array<{ value: number, label: string, disabled?: boolean, title?: string }> {
  const keep = Math.max(60, Math.floor(retentionSeconds || 0))
  return CHART_RANGES.map(r => r.value > keep
    ? { ...r, disabled: true, title: `The printer keeps the last ${rangeText(keep)}` }
    : r)
}

/** The range in force: the one picked, or the longest the printer keeps. */
export function effectiveRange (picked: number, retentionSeconds: number): number {
  const keep = Math.max(60, Math.floor(retentionSeconds || 0))
  return Math.min(picked, keep)
}

/** "minute", "10 minutes", "hour". */
export function rangeText (seconds: number): string {
  if (seconds >= 3600) {
    const h = Math.round(seconds / 3600)
    return h === 1 ? 'hour' : `${h} hours`
  }
  const m = Math.max(1, Math.round(seconds / 60))
  return m === 1 ? 'minute' : `${m} minutes`
}
