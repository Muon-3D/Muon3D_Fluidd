import type { Clip } from './play'
import { ASIDE_MS, foldPlan } from './fold'

/**
 * While the spine is folded it lies where the toolhead and the plate's carriage else are: the toolhead is at the side then and
 * the carriage at the spine's end. The printer can't report either place, but nowhere else is there room for them. Once the
 * spine is up again they stay there until the printer knows where they are, or homes them.
 */
interface Aside { folded: boolean, head: boolean, top: boolean }

export const aside: Clip<Aside, { head: number, top: number }> = {
  name: 'aside',
  of: ({ spine, homed, homing }) => {
    const looking = homing !== 'none' && homing !== 'unknown'
    return { folded: spine === 'folded', head: (homed.x && homed.y) || looking, top: homed.z || homing === 'z' }
  },
  same: (a, b) => a.folded === b.folded && a.head === b.head && a.top === b.top,
  rest: ({ folded, head, top }, drawn) => ({
    head: folded ? 1 : head ? 0 : (drawn?.head ?? 0) > 0.5 ? 1 : 0,
    top: folded ? 1 : top ? 0 : (drawn?.top ?? 0) > 0.5 ? 1 : 0
  }),
  move: (from, to, { was, busy }) => to.folded
    ? { name: 'aside', ms: ASIDE_MS, wait: foldPlan(was).aside }
    : { name: 'back', ms: ASIDE_MS, wait: from.folded ? 1700 : busy('spine') },
  show: ({ head, top }, look) => {
    look.headAside = head
    look.topAside = top
  },
  word: ({ folded }) => folded ? 'aside' : 'free'
}
