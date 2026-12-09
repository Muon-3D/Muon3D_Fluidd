/**
 * Frame 2.14: "answered in 0.4 s". A found printer has an answer time only if it
 * first showed up while a search was running; one that was already there, or that
 * turned up after the search ended, has none and says nothing about it. After a minute
 * the time is not worth saying either.
 */

/** The answer times, with the printers in `tiles` that are new since `previous` added while a search runs. */
export function recordAnswers (
  answers: Record<string, number>,
  tiles: ReadonlyArray<{ key: string }>,
  previous: ReadonlyArray<{ key: string }> | undefined,
  searching: boolean,
  now: number
): Record<string, number> {
  if (!previous || !searching) return answers
  const before = new Set(previous.map(tile => tile.key))
  const next = { ...answers }
  for (const tile of tiles) {
    if (!before.has(tile.key) && !(tile.key in next)) next[tile.key] = now
  }
  return next
}

/** "answered in 0.4 s" for a printer that answered this search, or '' when it has no answer time. */
export function answeredLabel (answers: Record<string, number>, key: string, searchStartedAt: number): string {
  const at = answers[key]
  if (!at) return ''
  const took = at - searchStartedAt
  if (took < 0) return ''
  // A long search no longer says how fast this one was.
  return took < 60_000 ? `answered in ${(took / 1000).toFixed(1)} s` : ''
}
