import type { Clip } from './play'
import type { MachineState } from './state'
import { FLUSH_MS, FOLD_MS, foldPlan } from './fold'

/**
 * The folded machine at its smallest: with the hose unplugged, the toolhead slides over from the side until it lies against
 * the spine. Only once the spine lies there; and it is back at the side before the spine moves again, or as soon as the hose
 * is plugged in. Not known whether it is: the toolhead stays where it was, at first at the side.
 */
interface Flush { folded: boolean, connector: MachineState['connector'] }

export const flush: Clip<Flush, { flush: number }> = {
  name: 'flush',
  of: m => ({ folded: m.spine === 'folded', connector: m.connector }),
  same: (a, b) => a.folded === b.folded && a.connector === b.connector,
  rest: ({ folded, connector }, drawn) => ({ flush: !folded ? 0 : connector === 'off' ? 1 : connector === 'unknown' && (drawn?.flush ?? 0) > 0.5 ? 1 : 0 }),
  move: (from, to, { was, busy }) => ({
    name: to.folded && to.connector === 'off' ? 'flush' : 'side',
    ms: FLUSH_MS,
    wait: !to.folded ? 0 : from.folded ? busy('spine') : foldPlan(was).spine + FOLD_MS
  }),
  show: ({ flush }, look) => { look.headFlush = flush },
  word: ({ folded, connector }) => folded && connector === 'off' ? 'flush' : 'side'
}
