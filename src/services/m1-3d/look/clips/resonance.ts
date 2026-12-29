import type { V3 } from '../rig'
import { GREY, light, TEAL } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * Tuning the resonance: the light and the sound of it. The head slides to and fro along the axis that is tuned; that is where it
 * really is, so it isn't this clip's (../../tuning-slide.ts). What the printer listens for lies on top of the slide and is far
 * too small to be seen, a tenth of a millimetre: it is hinted at by faint waves over the glass above the nozzle, the closer
 * together the higher the frequency the printer writes, and by a light on what vibrates: the head for X, the rail with it for Y.
 */
type Shaking = MachineState['shaking']
/** `on`: how much of it is seen; `x`, `y`: which axis; `run`: how far the waves have run out, in wavelengths. */
type Drawn = { on: number, x: number, y: number, run: number }

export const START_MS = 450
export const END_MS = 900

/** From one wave to the next at 1 Hz, mm, how far they run out over the glass, and how many leave the nozzle in a second. */
const [WAVE, FAR, LEAVE] = [900, 60, 1.6]
const SILENT_S = 1.5

export const resonance: Clip<Shaking, Drawn> = {
  name: 'resonance',
  of: m => m.shaking,
  same: (a, b) => a?.axis === b?.axis && a?.hz === b?.hz,
  rest: (now, drawn) => now
    ? { on: 1, x: now.axis === 'x' ? 1 : 0, y: now.axis === 'y' ? 1 : 0, run: now.hz * LEAVE / 2 }
    : { x: 0, y: 0, run: 0, ...drawn, on: 0 },
  move: (from, to) => {
    if (!to) return { name: 'still', ms: END_MS }
    // Another axis comes in anew.
    const anew = from?.axis !== to.axis || to.hz < from.hz
    return { name: `tune-${to.axis}`, ms: START_MS, from: { ...(anew && { on: 0 }), x: to.axis === 'x' ? 1 : 0, y: to.axis === 'y' ? 1 : 0, run: to.hz * LEAVE / 2 } }
  },
  // The printer says a new frequency every half second.
  loop: (now, ms) => now ? { run: (now.hz + Math.min(SILENT_S, ms / 1000) * 2) * LEAVE / 2 } : null,
  show: ({ on, x, y, run }, look, now, was) => {
    const hz = (now ?? was)?.hz
    if (!hz || on <= 0.001) return
    const ink = TEAL.map((v, i) => v + (GREY[i] - v) * (1 - Math.max(x, y))) as V3
    light(look, 'head', ink, on * (0.22 + 0.22 * x))
    light(look, 'rail', ink, on * (0.06 + 0.36 * y))
    const apart = WAVE / hz
    for (let size = (run % 1) * apart; size < FAR; size += apart) {
      look.waves.push({ size, colour: ink, amount: 0.3 * on * (1 - size / FAR) ** 1.4 * Math.min(1, size / 5) })
    }
  },
  word: now => now ? `tuning-${now.axis}` : 'none',
  say: (now, was) => {
    if (now?.axis === was?.axis) return ''
    if (!now) return 'Tuning the resonance is over.'
    return now.axis === 'x'
      ? 'Tuning the resonance: the toolhead slides from side to side.'
      : now.axis === 'y' ? 'Tuning the resonance: the toolhead slides back and forth.' : 'Tuning the resonance.'
  }
}
