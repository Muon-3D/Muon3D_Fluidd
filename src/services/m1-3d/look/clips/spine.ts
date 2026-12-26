import { light, AMBER } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * The spine comes out of its socket and goes back, in the order the real parts allow: the lever opens first, then the
 * spine lifts; going back, it is pushed home before the lever can close. No place in between is ever reported.
 */
type SpineState = MachineState['spine']
/** `way`: 0 in and locked, 1 gone. Its first quarter is the lever, the rest the lift. */
type Drawn = { way: number, doubt: number }

export const SPINE_OUT_MS = 2000
export const SPINE_IN_MS = 1800
const LEVER_SHARE = 0.22

export const spine: Clip<SpineState, Drawn> = {
  name: 'spine',
  of: m => m.spine,
  rest: (now, drawn) => now === 'out'
    ? { way: 1, doubt: 0 }
    : now === 'unknown'
      ? { way: (drawn?.way ?? 0) > 0.5 ? 1 : 0, doubt: 1 }
      : { way: 0, doubt: 0 },
  move: (_, to) => to === 'out' ? { name: 'remove', ms: SPINE_OUT_MS } : to === 'in' ? { name: 'return', ms: SPINE_IN_MS } : { name: 'unsure', ms: 500 },
  show: ({ way, doubt }, look, now) => {
    if (now === 'unsensed') return
    const lever = Math.min(1, way / LEVER_SHARE)
    look.spineOut = Math.min(1, Math.max(0, (way - LEVER_SHARE) / (1 - LEVER_SHARE)))
    // The lever can't stay closed while the spine is on its way; otherwise it is the lever's own to show.
    look.leverOpen = Math.max(look.leverOpen, lever)
    // Nothing hangs where the spine was.
    if (look.spineOut > 0.2) look.strand = 0
    if (look.spineOut > 0.5) look.partSeen = 0
    // Its socket in the base is where it belongs again.
    light(look, 'socket', AMBER, look.spineOut * 0.6)
    light(look, 'spine', [0.36, 0.44, 0.46], doubt * 0.5)
  },
  word: now => now,
  say: (now) => now === 'out' ? 'The spine is out of the base.' : now === 'in' ? 'The spine is in the base.' : now === 'unknown' ? 'The printer can’t say whether the spine is in the base.' : ''
}
