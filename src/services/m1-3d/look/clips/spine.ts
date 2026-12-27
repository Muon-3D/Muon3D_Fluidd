import { light, GREY } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'
import { FOLD_MS, foldPlan, UNFOLD_MS } from './fold'

/**
 * The spine is lifted out of its seat, folds forward onto the middle of the base, and comes up again the same way. What stands in its way goes first (fold.ts), each
 * by its own clip. The printer's word for folded is that its connector has let go; no place in between is ever reported.
 */
type SpineState = MachineState['spine']
type Drawn = { fold: number, doubt: number }

export const spine: Clip<SpineState, Drawn> = {
  name: 'spine',
  of: m => m.spine,
  rest: (now, drawn) => now === 'folded'
    ? { fold: 1, doubt: 0 }
    : now === 'unknown'
      ? { fold: (drawn?.fold ?? 0) > 0.5 ? 1 : 0, doubt: 1 }
      : { fold: 0, doubt: 0 },
  move: (_, to, { was, busy }) => to === 'folded'
    ? { name: 'fold', ms: FOLD_MS, wait: foldPlan(was).spine }
    : to === 'up' ? { name: 'unfold', ms: UNFOLD_MS, wait: busy('flush') } : { name: 'unsure', ms: 500 },
  show: ({ fold, doubt }, look, now) => {
    if (now === 'unsensed') return
    look.spineFold = fold
    light(look, 'spine', GREY, doubt * 0.5)
  },
  word: now => now,
  say: now => now === 'folded' ? 'The spine is folded down.' : now === 'up' ? 'The spine is up.' : now === 'unknown' ? 'The printer can’t say whether the spine is up.' : ''
}
