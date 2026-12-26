import { light, GREY, TEAL } from './look'
import type { V3 } from '../rig'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * Homing: a light on the part that is finding its end, one axis after the other. X is the head, Y the rail that carries
 * it, Z the plate that comes down to the nozzle. Once all three are found, all three answer once and go dark. Where they
 * are meanwhile is the printer's report alone; only the light is the clip's.
 */
interface HomingState { axis: MachineState['homing'], all: boolean }
type Lights = { x: number, y: number, z: number, done: number, doubt: number }

export const HOMING_AXIS_MS = 500
export const HOMED_MS = 1300

const AXES = ['x', 'y', 'z'] as const
const isAxis = (a: HomingState['axis']): a is 'x' | 'y' | 'z' => (AXES as readonly string[]).includes(a)

export const homing: Clip<HomingState, Lights> = {
  name: 'homing',
  of: m => ({ axis: m.homing, all: m.homed.x && m.homed.y && m.homed.z }),
  same: (a, b) => a.axis === b.axis && a.all === b.all,
  // Not known: the part that was finding its end keeps its light, in grey.
  rest: ({ axis }, drawn) => axis === 'unknown'
    ? { x: drawn?.x ?? 0, y: drawn?.y ?? 0, z: drawn?.z ?? 0, done: 0, doubt: 1 }
    : { x: axis === 'x' ? 1 : 0, y: axis === 'y' ? 1 : 0, z: axis === 'z' ? 1 : 0, done: 0, doubt: 0 },
  move: (from, to) => {
    if (isAxis(to.axis)) return { name: `home-${to.axis}`, ms: HOMING_AXIS_MS }
    // Only a homing that found all three is answered; one that was given up just goes dark.
    if (isAxis(from.axis) && to.axis === 'none' && to.all) return { name: 'homed', ms: HOMED_MS, from: { done: 1 } }
    return { name: 'rest', ms: 350 }
  },
  show: ({ x, y, z, done, doubt }, look) => {
    const ink = TEAL.map((v, i) => v + (GREY[i] - v) * doubt) as V3
    // It swells and fades as `done` runs out.
    const answer = Math.sin(Math.PI * done) * 0.6
    light(look, 'head', ink, x * 0.75 + answer)
    light(look, 'rail', ink, y * 0.8 + answer)
    light(look, 'bed', ink, z * 0.7 + answer)
    light(look, 'glass', ink, z * 0.6 + answer)
  },
  word: ({ axis }) => axis,
  say: (now, was) => {
    if (isAxis(now.axis)) return `Homing the ${now.axis.toUpperCase()} axis.`
    if (!isAxis(was.axis) || now.axis === 'unknown') return ''
    return now.all && now.axis === 'none' ? 'Homing is done.' : 'Homing has stopped.'
  }
}
