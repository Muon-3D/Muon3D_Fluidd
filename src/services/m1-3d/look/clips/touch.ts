import type { V3 } from '../rig'
import { light } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * One touch of the plate with the nozzle: a spot where it touched, and a ring running out from it. The nozzle itself is
 * where the printer says; the clip only marks the place.
 */
type TouchState = MachineState['touch']

export const TOUCH_MS = 900
const INK: V3 = [0.10, 0.78, 0.72]

export const touch: Clip<TouchState, { t: number }> = {
  name: 'touch',
  of: m => m.touch,
  same: (a, b) => a?.no === b?.no,
  rest: () => ({ t: 1 }),
  move: (_, to) => to ? { name: 'touch', ms: TOUCH_MS, from: { t: 0 } } : { name: 'fade', ms: 300 },
  show: ({ t }, look, now, was) => {
    const at = now ?? was
    if (!at || t >= 1) return
    const left = 1 - t
    // The player eases `t`, so the ring starts softly, runs, and comes to a stop as it goes out.
    look.rings.push({ x: at.x, y: at.y, size: 4 + 20 * t, colour: INK, amount: 0.95 * left, fill: 0 })
    look.rings.push({ x: at.x, y: at.y, size: 4.6 - 1.6 * t, colour: INK, amount: Math.min(1, 1.6 * left), fill: 1 })
    // The nozzle's end of the head answers with it, faintly.
    light(look, 'head', INK, 0.25 * Math.sin(Math.PI * t))
  },
  word: now => now ? 'touching' : 'none',
  say: (now, was) => now?.homing && !was ? 'The nozzle is touching the plate to find its height.' : ''
}
