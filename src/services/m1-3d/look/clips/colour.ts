import { light, TEAL } from './look'
import type { V3 } from '../rig'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * Another colour or material in the record of what is loaded: the new filament follows the old one through the hose, from
 * the reel to the nozzle. Also in the middle of a print. No sensor sees this; it is the record that changed.
 */
type Loaded = { colour: MachineState['colour'], material: MachineState['material'] }

export const RUN_MS = 3200

const linear = (hex: number): V3 => [16, 8, 0].map(s => (((hex >> s) & 255) / 255) ** 2.2) as V3

export const colour: Clip<Loaded, { run: number }> = {
  name: 'colour',
  of: m => ({ colour: m.colour, material: m.material }),
  same: (a, b) => a.colour === b.colour && a.material === b.material,
  rest: () => ({ run: 1 }),
  // From or to "not known" is a load or a restart, not a change of one filament for another.
  move: (from, to) => from.colour !== 'unknown' && to.colour !== 'unknown' ? { name: 'change', ms: RUN_MS, from: { run: 0 } } : null,
  show: ({ run }, look, now, was) => {
    if (now.colour === 'unknown') return
    look.ink = linear(now.colour)
    const running = run < 1 && !!was && was.colour !== 'unknown'
    look.inkBefore = running ? linear(was.colour as number) : look.ink
    look.inkAt = running ? run : 1
    if (running) light(look, 'spool', TEAL, Math.sin(Math.PI * run) * 0.18)
  },
  word: ({ colour, material }) => `${colour === 'unknown' ? 'unknown' : `#${colour.toString(16).padStart(6, '0')}`} ${material}`,
  say: (now, was) => {
    if (now.colour === 'unknown' || was.colour === 'unknown') return ''
    return now.material !== 'unknown' ? `The filament is now recorded as ${now.material}${now.colour !== was.colour ? ', in another colour' : ''}.` : 'The filament’s colour has changed.'
  }
}
