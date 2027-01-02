/** The most jobs asked for in one go; a reply that says there are more is shown as the latest of them. */
export const YEAR_LIMIT = 5000

const pad = (n: number) => String(n).padStart(2, '0')

/** The local calendar day of a moment, as YYYY-MM-DD. */
export function dayKey (date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Days back to the Monday 52 weeks before this week, in the device's calendar. */
export const daysBack = (now: Date) => 52 * 7 + ((now.getDay() + 6) % 7)

/** Unix seconds of the first day of the year ending on `now`: ask the printer for jobs since then. */
export function yearSince (now: Date = new Date()): number {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack(now))
  return Math.floor(first.getTime() / 1000)
}
