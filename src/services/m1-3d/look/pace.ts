/**
 * Without a graphics chip the processor draws, on every core it has, and everything else on the page needs it too: the stop,
 * the readings, the clicks. So after each piece of drawing it is left alone for longer than that took: drawing never gets
 * more than 40 % of the time, and on a slow computer a third.
 */
export function restAfter (ms: number): number {
  return ms * Math.min(2, Math.max(1.5, ms / 60))
}
