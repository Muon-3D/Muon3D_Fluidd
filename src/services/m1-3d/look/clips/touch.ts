import type { V3 } from '../rig'
import { light } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * One touch of the plate with the nozzle: a spot where it touched, and a ring running out from it. The nozzle itself is
 * where the printer says; the clip only marks the place.
 */
type TouchState = MachineState['touch']

export const TOUCH_MS = 1300
const INK: V3 = [0.10, 0.78, 0.72]
const BRIGHT: V3 = [0.45, 1, 0.92]
const GLOW = [13, 21, 29, 37]

export const touch: Clip<TouchState, { t: number }> = {
  name: 'touch',
  of: m => m.touch,
  same: (a, b) => a?.no === b?.no,
  rest: () => ({ t: 1 }),
  move: (_, to) => to ? { name: 'touch', ms: TOUCH_MS, from: { t: 0 } } : { name: 'fade', ms: 300 },
  show: ({ t }, look, now, was, machine) => {
    const at = now ?? was
    // While the plate is measured, the measurement shows each touch itself.
    if (!at || t >= 1 || (machine.mesh && !machine.mesh.over)) return
    // The player eases `t`: the ring leaves the nozzle softly, runs out to a quarter of the plate's width and stops.
    const fade = 1 - t * t * t
    const come = Math.min(1, t * 8)
    look.rings.push({ x: at.x, y: at.y, size: 8 + 32 * t, colour: BRIGHT, amount: fade * come, fill: 0.3 })
    look.rings.push({ x: at.x, y: at.y, size: 8 - 3 * t, colour: BRIGHT, amount: fade * come, fill: 1 })
    // The glass lights up where it was touched: soft, from discs laid over each other, and gone with the ring.
    for (const size of GLOW) look.rings.push({ x: at.x, y: at.y, size, colour: INK, amount: 0.17 * Math.sin(Math.PI * Math.min(1, t * 1.15)) * come, fill: 1 })
    light(look, 'glass', INK, 0.8 * Math.sin(Math.PI * t))
    // The nozzle's end of the head answers with it, faintly.
    light(look, 'head', INK, 0.25 * Math.sin(Math.PI * t))
  },
  word: now => now ? 'touching' : 'none',
  say: (now, was) => now?.homing && !was ? 'The nozzle is touching the plate to find its height.' : ''
}
