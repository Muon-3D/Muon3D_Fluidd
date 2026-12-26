import { light, AMBER } from './look'
import type { Clip } from './play'
import type { Heat, MachineState } from './state'

/**
 * Heat on the parts that have it: the toolhead and the plate glow amber as they warm, stronger while a heater is bringing
 * them up, and keep a faint glow while they are still hot after it is off. It goes by the temperatures the printer reports.
 */
type Levels = { head: number, bed: number }
type HeatState = Levels & { heating: boolean }

export const HEAT_MS = 1200

/** 0 cold, 1 hot, in steps, so that a degree more doesn't draw the picture again. */
function level (h: MachineState['nozzle'], cold: number, hot: number): number {
  if (h === 'unknown') return 0
  const k = Math.min(1, Math.max(0, (h.now - cold) / (hot - cold)))
  return Math.round(k * 10) / 10
}
const rising = (h: Heat | 'unknown') => h !== 'unknown' && h.target > h.now + 3

export const heat: Clip<HeatState, Levels> = {
  name: 'heat',
  of: m => ({
    head: Math.min(1, level(m.nozzle, 45, 220) + (rising(m.nozzle) ? 0.3 : 0)),
    bed: Math.min(1, level(m.bed, 33, 75) + (rising(m.bed) ? 0.3 : 0)),
    heating: rising(m.nozzle) || rising(m.bed)
  }),
  same: (a, b) => a.head === b.head && a.bed === b.bed && a.heating === b.heating,
  rest: ({ head, bed }) => ({ head, bed }),
  move: () => ({ name: 'warm', ms: HEAT_MS }),
  show: ({ head, bed }, look) => {
    light(look, 'head', AMBER, head * 0.5)
    light(look, 'glass', AMBER, bed * 0.6)
  },
  word: ({ head, bed, heating }) => heating ? 'heating' : head > 0 || bed > 0 ? 'hot' : 'cold',
  say: (now, was) => {
    if (now.heating) return was.heating ? '' : 'Heating up.'
    const hot = now.head > 0 || now.bed > 0
    if (was.heating) return hot ? 'Heated.' : ''
    return !hot && (was.head > 0 || was.bed > 0) ? 'The toolhead and the plate have cooled.' : ''
  }
}
