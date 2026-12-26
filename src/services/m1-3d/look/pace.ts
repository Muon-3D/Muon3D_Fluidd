/**
 * Without a graphics chip the processor draws, and everything else on the page needs it too: the stop, the readings, the
 * clicks. So after each piece of drawing it is left alone for a while, and the longer the piece took, the slower the
 * computer and the longer the share that is left: about a third of the time on a quick one, two thirds on a slow one.
 */
export function restAfter (ms: number): number {
  return ms * Math.min(2, Math.max(0.6, ms / 60))
}
