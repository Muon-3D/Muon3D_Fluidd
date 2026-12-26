import { besideSpool, light, TEAL } from './look'
import type { V3 } from '../rig'
import type { Clip } from './play'
import type { MachineState } from './state'
import { thread } from './filament'
import { SPOOL_MS } from './fold'

/**
 * Another filament: the old one comes out, its spool comes off, a new spool in the new colour goes on, and the new filament
 * goes in. No sensor sees a spool; it is the record of what is loaded that changes. The sensor may tell its part of it at the
 * same time, before or after: then that part is shown by it (filament.ts), and only what is missing is shown here, so that it
 * is one sequence whatever comes first:
 * - `whole`: nothing but the record has changed, and nothing is being printed;
 * - `spool`: the filament is out, or has only just been put in: the spool alone, and the filament waits for it;
 * - `run`: in the middle of a print, or when a new one had been put in before its record was changed. The new colour runs from
 *   the spool to the nozzle. Nothing comes off then: nobody should think that the print has lost its filament.
 */
export type Change = 'whole' | 'spool' | 'run'
type Loaded = { colour: MachineState['colour'], material: MachineState['material'], change: Change }

export const RUN_MS = 3200
export const WHOLE_MS = 8000
/** Of the whole of it: the old one is out, the old spool is off, the new one is on. */
const [OUT, OFF, ON] = [0.20, 0.46, 0.73]

const linear = (hex: number): V3 => [16, 8, 0].map(s => (((hex >> s) & 255) / 255) ** 2.2) as V3
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }

/** What there is to show when the record changes. `outSince`: the sensor has seen no filament since the record was last changed. */
export function changeOf (was: MachineState, now: MachineState, outSince: boolean): Change {
  const out = now.filament === 'empty' || (was.filament === 'empty' && now.filament === 'loaded')
  // Also in a pause: with the filament reported out, somebody is changing it.
  if (out && now.activity !== 'printing') return 'spool'
  if (now.part === 'growing' || ['printing', 'paused', 'preparing'].includes(now.activity)) return 'run'
  if (now.filament === 'loaded') return outSince ? 'run' : 'whole'
  // Nobody can tell whether there is any in it: then nothing is claimed of it.
  return 'spool'
}

export const colour: Clip<Loaded, { run: number }> = {
  name: 'colour',
  of: m => ({ colour: m.colour, material: m.material, change: m.change ?? 'run' }),
  same: (a, b) => a.colour === b.colour && a.material === b.material,
  rest: () => ({ run: 1 }),
  // From or to "not known" is a load or a restart, not a change of one filament for another.
  move: (from, to) => from.colour === 'unknown' || to.colour === 'unknown'
    ? null
    : to.change === 'run'
      ? { name: 'change', ms: RUN_MS, from: { run: 0 } }
      : { name: to.change === 'whole' ? 'change-whole' : 'change-spool', ms: to.change === 'whole' ? WHOLE_MS : SPOOL_MS, from: { run: 0 } },
  show: ({ run }, look, now, was, machine) => {
    if (now.colour === 'unknown') return
    look.ink = linear(now.colour)
    const running = run < 1 && !!was && was.colour !== 'unknown'
    look.inkBefore = running ? linear(was.colour as number) : look.ink
    if (!running || now.change === 'run') {
      look.inkAt = running ? run : 1
      if (running) light(look, 'spool', TEAL, Math.sin(Math.PI * run) * 0.18)
      return
    }
    // The way of the spool alone, 0 to 1: off by the middle of it, on again at its end.
    const whole = now.change === 'whole'
    const spool = whole ? run < OFF ? (run - OUT) / (OFF - OUT) / 2 : 0.5 + (run - OFF) / (ON - OFF) / 2 : run
    const changed = spool >= 0.5
    look.inkAt = 1
    if (!changed) look.ink = look.inkBefore
    else look.inkBefore = look.ink
    look.spoolOff = Math.max(look.spoolOff, smooth(changed ? (1 - spool) * 2 : spool * 2))
    // It is there before the spool lifts, and until that hangs again.
    besideSpool(look, whole ? Math.min((run - OUT * 0.55) / 0.08, (ON + 0.05 - run) / 0.07) : Math.min(run / 0.1, (1 - run) / 0.1))
    // Out before the spool can come off, in only once the new one hangs there.
    const way = whole ? run < OUT ? 1 - run / OUT : run > ON ? (run - ON) / (1 - ON) : 0 : look.spoolOff > 0 ? 0 : 1
    if (way < 1) thread(look, Math.min(look.loaded, way), machine.filament)
  },
  word: ({ colour, material }) => `${colour === 'unknown' ? 'unknown' : `#${colour.toString(16).padStart(6, '0')}`} ${material}`,
  say: (now, was) => {
    if (now.colour === 'unknown' || was.colour === 'unknown') return ''
    return now.material !== 'unknown' ? `The filament is now recorded as ${now.material}${now.colour !== was.colour ? ', in another colour' : ''}.` : 'The filament’s colour has changed.'
  }
}
