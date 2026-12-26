import { light, AMBER, TEAL } from './look'
import type { V3 } from '../rig'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * The lever at the back, which locks the spine. It swings as the sensor says. While it is open it keeps a soft amber light
 * (the column is loose); when the sensor can't say, it stays where it was last seen, in grey.
 */
type LeverState = MachineState['lever']
type Drawn = { open: number, amber: number, doubt: number }

export const LEVER_OPEN_MS = 800
export const LEVER_CLOSE_MS = 700

const GREY: V3 = [0.36, 0.44, 0.46]

export const lever: Clip<LeverState, Drawn> = {
  name: 'lever',
  of: m => m.lever,
  rest: (now, drawn) => now === 'unsensed'
    ? { open: 0, amber: 0, doubt: 0 }
    : now === 'unknown'
      ? { open: drawn?.open ?? 0, amber: 0, doubt: 1 }
      : { open: now === 'open' ? 1 : 0, amber: now === 'open' ? 1 : 0, doubt: 0 },
  move: (_, to) => to === 'open' ? { name: 'open', ms: LEVER_OPEN_MS } : to === 'closed' ? { name: 'close', ms: LEVER_CLOSE_MS } : { name: 'unsure', ms: 500 },
  show: ({ open, amber, doubt }, look, now, was) => {
    if (now === 'unsensed') return
    look.leverOpen = open
    light(look, 'lever', AMBER, amber)
    // The lever is small and behind the glass: the spine it has let go of says it too, faintly.
    light(look, 'spine', AMBER, amber * 0.35)
    light(look, 'lever', GREY, doubt * 0.6)
    // Closing, it answers once as it comes home.
    if (now === 'closed' && was === 'open' && open > 0.001) light(look, 'lever', TEAL, Math.sin(Math.PI * (1 - open)) * 0.8)
  },
  word: now => now,
  say: (now, _, machine) => machine.spine === 'out' ? '' : now === 'open' ? 'The lever at the back is open.' : now === 'closed' ? 'The lever at the back is closed.' : now === 'unknown' ? 'The printer can’t say where the lever at the back is.' : ''
}
