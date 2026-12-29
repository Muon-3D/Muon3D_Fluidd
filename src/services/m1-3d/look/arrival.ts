import { RESTING, type ModelPlacement } from '../pose'

/** So long from the still picture's place to the reported one. */
export const ARRIVE_MS = 800
/** Reported this much further than before (model units, as in smooth-placement.ts), the printer itself moves. */
const MOVED = 0.0005

const AXES = ['headX', 'headZ', 'z'] as const
const apart = (a: ModelPlacement, b: ModelPlacement) => Math.max(...AXES.map(k => Math.abs(a[k] - b[k])))

/**
 * When the live view takes over from the still picture (StageStill.vue), the head and the plate stand where they stand there,
 * and glide to where the printer says. Once for a view. It is no movement of the printer's and must never pass for one, so the
 * reported place counts at once
 * - when the printer moves by itself meanwhile, or
 * - when it isn't simply at rest or printing (`may`): stopped, paused, with a fault, or nobody knows.
 */
export class Arrival {
  private to: ModelPlacement | null = null
  private since: number | null = null
  private over = false

  /**
   * Where to draw them at `now`. `place`: where they are drawn otherwise, `reported`: the same before it is smoothed; `seen`:
   * the first picture is on the page, so the way can begin.
   */
  step (place: ModelPlacement, reported: ModelPlacement, may: boolean, seen: boolean, now: number): ModelPlacement {
    if (this.over) return place
    this.to ??= { ...reported }
    if (seen) this.since ??= now
    const k = this.since === null ? 0 : (now - this.since) / ARRIVE_MS
    if (!may || k >= 1 || apart(reported, this.to) > MOVED || apart(place, RESTING) < MOVED) {
      this.over = true
      return place
    }
    const gone = k * k * (3 - 2 * k)
    const at = { ...place }
    for (const axis of AXES) at[axis] = RESTING[axis] + (place[axis] - RESTING[axis]) * gone
    return at
  }

  get moving (): boolean {
    return !this.over
  }
}
