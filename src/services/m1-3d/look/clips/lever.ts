import { light, AMBER, GREY, TEAL } from './look'
import type { V3 } from '../rig'
import type { Clip } from './play'
import type { MachineState } from './state'
import { foldPlan, LEVER_MS } from './fold'

/**
 * The lever at the back, which locks the spine. It swings as the sensor says. While it is open it keeps a soft amber light
 * (the column is loose); when the sensor can't say, it stays where it was last seen, in grey. Folded down, the spine is out
 * of the lever's hold: then it is open, and nothing more is said about it.
 */
type LeverState = MachineState['lever'] | 'folded'
/** `way`: how far the showing of a change is, 1 once it is over. */
type Drawn = { open: number, amber: number, doubt: number, way: number }

export const LEVER_OPEN_MS = 3200
export const LEVER_CLOSE_MS = 3000
/** Where the camera goes to see it: round to the foot of the spine, from a little lower, and closer. */
const VIEW = { yaw: 0.45, pitch: 0.24, at: [8, -100, -105] as V3, closer: 1.55 }
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }

export const lever: Clip<LeverState, Drawn> = {
  name: 'lever',
  of: m => m.spine === 'folded' ? 'folded' : m.lever,
  rest: (now, drawn) => now === 'unsensed'
    ? { open: 0, amber: 0, doubt: 0, way: 1 }
    : now === 'folded'
      ? { open: 1, amber: 0, doubt: 0, way: 1 }
      : now === 'unknown'
        ? { open: drawn?.open ?? 0, amber: 0, doubt: 1, way: 1 }
        : { open: now === 'open' ? 1 : 0, amber: now === 'open' ? 1 : 0, doubt: 0, way: 1 },
  // The camera comes only for a lever seen to go from one end to the other, not for one merely read again.
  move: (from, to, { was, busy, drawn }) => to === 'folded'
    ? drawn.open > 0.5 ? { name: 'settle', ms: 500 } : { name: 'open', ms: LEVER_MS, from: { way: 0 }, wait: foldPlan(was).lever }
    : from === 'closed' && to === 'open'
      ? { name: 'open', ms: LEVER_OPEN_MS, from: { way: 0 } }
      // Never down before the spine has sunk into its seat.
      : (from === 'open' || from === 'folded') && to === 'closed' ? { name: 'close', ms: LEVER_CLOSE_MS, from: { way: 0 }, wait: busy('spine') } : { name: 'settle', ms: 500 },
  show: ({ open, amber, doubt, way }, look, now, was) => {
    if (now === 'unsensed') return
    // The camera arrives, then the lever swings, then the camera goes back.
    look.leverOpen = smooth((open - 0.25) / 0.5)
    light(look, 'lever', AMBER, amber)
    // The lever is small and behind the glass: the spine it has let go of says it too, faintly.
    light(look, 'spine', AMBER, amber * 0.35)
    light(look, 'lever', GREY, doubt * 0.6)
    // Closing, it answers once as it comes home.
    if (now === 'closed' && (was === 'open' || was === 'folded') && open > 0.001) light(look, 'lever', TEAL, Math.sin(Math.PI * (1 - open)) * 0.8)
    const near = smooth(way / 0.3) * smooth((1 - way) / 0.3)
    if (near > 0) {
      light(look, 'lever', now === 'closed' ? TEAL : AMBER, near * 0.8)
      look.watch = { ...VIEW, amount: near }
    }
  },
  word: now => now === 'folded' ? 'open' : now,
  say: now => now === 'open' ? 'The lever at the back is open.' : now === 'closed' ? 'The lever at the back is closed.' : now === 'unknown' ? 'The printer can’t say where the lever at the back is.' : ''
}
