import type { V3 } from '../rig'
import { GREY, light, TEAL } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * Tuning the resonance: the printer shakes its toolhead along one axis, faster and faster, and listens. X shakes the head along
 * its rail, Y the rail with the head on it. The real way is a few hundredths of a millimetre, 30 to 110 times a second: nobody
 * could see it. So it is drawn larger and slower, but in step with the frequency the printer reports: the faster it shakes,
 * the shorter the way, and the closer together the waves that run out over the glass above the nozzle.
 */
type Shaking = MachineState['shaking']
/** `on`: how much of it is seen; `x`, `y`: which axis; `swings`: how many times the drawn head has gone there and back. */
type Drawn = { on: number, x: number, y: number, swings: number }

export const START_MS = 450
export const END_MS = 900

/** One swing is drawn for so many real ones. */
const SLOWER = 16
/** The way it is drawn to each side at 30 Hz, mm; it goes with 1/f, as the real one does. */
const WAY = 1.5
/** From one wave to the next at 1 Hz, mm, and how far they run out over the glass. */
const [WAVE, FAR] = [900, 78]
/** The printer says each whole frequency, half a second apart: so many swings have been drawn when it says this one. */
const swingsAt = (hz: number) => hz * (hz - 1) / 2 * 0.5 / SLOWER
/** Nothing new for so long: it stands still. */
const SILENT_S = 1.5

export const resonance: Clip<Shaking, Drawn> = {
  name: 'resonance',
  of: m => m.shaking,
  same: (a, b) => a?.axis === b?.axis && a?.hz === b?.hz,
  rest: (now, drawn) => now
    ? { on: 1, x: now.axis === 'x' ? 1 : 0, y: now.axis === 'y' ? 1 : 0, swings: swingsAt(now.hz) }
    : { x: 0, y: 0, swings: 0, ...drawn, on: 0 },
  move: (from, to) => {
    if (!to) return { name: 'still', ms: END_MS }
    // Another axis begins from the slowest again: it comes in anew, and doesn't run back down.
    const anew = from?.axis !== to.axis || to.hz < from.hz
    return { name: `shake-${to.axis}`, ms: START_MS, from: { ...(anew && { on: 0 }), x: to.axis === 'x' ? 1 : 0, y: to.axis === 'y' ? 1 : 0, swings: swingsAt(to.hz) } }
  },
  loop: (now, ms) => now ? { swings: swingsAt(now.hz) + now.hz / SLOWER * Math.min(SILENT_S, ms / 1000) } : null,
  show: ({ on, x, y, swings }, look, now, was) => {
    const hz = (now ?? was)?.hz
    if (!hz || on <= 0.001) return
    const side = WAY * 30 / hz * on * Math.sin(2 * Math.PI * swings)
    look.shake = [side * x, side * y]
    const ink = TEAL.map((v, i) => v + (GREY[i] - v) * (1 - Math.max(x, y))) as V3
    // The light on what shakes swells with each swing.
    const hum = on * (0.75 + 0.25 * Math.cos(4 * Math.PI * swings))
    light(look, 'head', ink, hum * (0.35 + 0.40 * x))
    light(look, 'rail', ink, hum * (0.10 + 0.65 * y))
    const apart = WAVE / hz
    for (let size = (swings % 1) * apart; size < FAR; size += apart) {
      look.waves.push({ size, colour: ink, amount: 0.62 * on * (1 - size / FAR) ** 1.4 * Math.min(1, size / 5) })
    }
  },
  word: now => now ? `shaking-${now.axis}` : 'none',
  say: (now, was) => {
    if (now?.axis === was?.axis) return ''
    if (!now) return 'Tuning the resonance is over.'
    return now.axis === 'x'
      ? 'Tuning the resonance: shaking the toolhead from side to side.'
      : now.axis === 'y' ? 'Tuning the resonance: shaking the toolhead back and forth.' : 'Tuning the resonance.'
  }
}
