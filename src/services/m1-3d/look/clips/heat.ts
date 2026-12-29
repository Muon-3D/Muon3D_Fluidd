import { heaterTile } from '@/services/heater'
import { light, AMBER, GREY } from './look'
import type { V3 } from '../rig'
import type { Clip } from './play'
import type { Heat, MachineState } from './state'

/**
 * Heat on the parts that have it: the toolhead and the plate glow amber as they warm, stronger while a heater is bringing
 * them up, and keep a faint glow while they are still hot after it is off. It goes by the temperatures the printer reports.
 * A temperature that isn't known never looks or sounds cold: the glow stays as strong as it was, but dull and greyish, and
 * a grey light says that nobody can tell.
 */
type Levels = { head: number, bed: number, headDoubt: number, bedDoubt: number }
/** `null`: not known. */
interface HeatState { head: number | null, bed: number | null, heating: boolean, cooling: boolean }

export const HEAT_MS = 1200

/** 0 cold, 1 hot, in steps, so that a degree more doesn't draw the picture again. */
function level (h: MachineState['nozzle'], cold: number, hot: number): number | null {
  if (h === 'unknown') return null
  const k = Math.min(1, Math.max(0, (h.now - cold) / (hot - cold)))
  return Math.min(1, Math.round(k * 10) / 10 + (rising(h) ? 0.3 : 0))
}
const status = (h: Heat | 'unknown') => h === 'unknown' ? h : h.status ?? heaterTile(h.now, h.target).status
const rising = (h: Heat | 'unknown') => status(h) === 'heating'
const known = ({ head, bed }: HeatState): boolean => head !== null && bed !== null
/** Amber that has gone dull: as warm as it was seen last. */
const dull = (doubt: number): V3 => AMBER.map((v, i) => v + (GREY[i] - v) * 0.55 * doubt) as V3

export const heat: Clip<HeatState, Levels> = {
  name: 'heat',
  of: m => {
    const absent = m.plate === 'off'
    return {
      head: level(m.nozzle, 45, 220),
      bed: absent ? 0 : level(m.bed, 33, 75),
      heating: rising(m.nozzle) || (!absent && rising(m.bed)),
      cooling: status(m.nozzle) === 'cooling' || (!absent && status(m.bed) === 'cooling')
    }
  },
  same: (a, b) => a.head === b.head && a.bed === b.bed && a.heating === b.heating && a.cooling === b.cooling,
  rest: ({ head, bed }, drawn) => ({ head: head ?? drawn?.head ?? 0, bed: bed ?? drawn?.bed ?? 0, headDoubt: head === null ? 1 : 0, bedDoubt: bed === null ? 1 : 0 }),
  move: (_, to) => known(to) ? { name: 'warm', ms: HEAT_MS } : { name: 'unsure', ms: 400 },
  show: ({ head, bed, headDoubt, bedDoubt }, look) => {
    light(look, 'head', dull(headDoubt), head * 0.5)
    light(look, 'head', GREY, headDoubt * 0.3)
    light(look, 'glass', dull(bedDoubt), bed * 0.6)
    light(look, 'glass', GREY, bedDoubt * 0.35)
    // The nozzle's own glow and the light in the glass's edge are dull with them.
    look.nozzle *= 1 - 0.45 * headDoubt
    look.edge = look.edge.map(v => v * (1 - 0.45 * bedDoubt)) as V3
  },
  word: s => !known(s) ? 'unknown' : s.heating ? 'heating' : s.cooling ? 'cooling' : s.head || s.bed ? 'hot' : 'cold',
  say: (now, was, machine) => {
    if (now.cooling) return ''
    if (now.heating) return was.heating ? '' : 'Heating up.'
    // Nothing is said about what isn't known, nor that it has cooled if nobody saw it hot just before.
    if (!known(now) || !known(was)) return ''
    const hot = !!now.head || !!now.bed
    // A removed plate no longer reports its heat. Leave the removal announcement in place.
    if (machine.plate === 'off') return ''
    if (was.heating) return hot ? 'Heated.' : ''
    return !hot && (was.head || was.bed) ? 'The toolhead and the plate have cooled.' : ''
  }
}
