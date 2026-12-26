import { LETS_GO, type V3 } from '../rig'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * The glass plate comes off and goes back, its clip with it: it snaps up on its pin, comes out of the hooks at that angle
 * and goes away; it comes in at the angle, hooks in at the back and snaps down flat (rig.ts platePlace). With a finished
 * print on it, it goes off together with that, turned over; before it is put back the print falls off it, and it goes on
 * empty. In the middle of a print it goes back with what is on it, since the printer lets one do that and print on.
 * Not known: it stays where it was last seen, paler. Never "off" from a guess.
 */
interface PlateState { plate: MachineState['plate'], loaded: boolean, kept: boolean }

export const PLATE_OFF_MS = 2000
export const PLATE_ON_MS = 1900
export const PLATE_OFF_WITH_PRINT_MS = 2800
export const PLATE_ON_WITH_PRINT_MS = 4200
/** While it falls the plate comes this much further on its way; and it falls this far. */
const FALLING = 0.16
const FALL_MM = 300
/** The far corner of the plate while it is turned over beside the machine, to be kept in the picture. */
const CORNER: V3 = [262, 78, 150]
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }

const WORDS: Partial<Record<PlateState['plate'], string>> = { on: 'The build plate is on.', off: 'The build plate is off.', unknown: 'The printer is checking the build plate.' }

export const plate: Clip<PlateState, { off: number, seen: number }> = {
  name: 'plate',
  // `laid` is what the page knows of the drawing; a printer that keeps count of its plate says it itself.
  of: m => ({ plate: m.plate, loaded: m.laid ?? (m.part === 'growing' || m.part === 'left'), kept: m.part === 'growing' }),
  same: (a, b) => a.plate === b.plate,
  rest: ({ plate }, drawn) => plate === 'off' ? { off: 1, seen: 1 } : plate === 'unknown' ? { off: (drawn?.off ?? 0) > 0.5 ? 1 : 0, seen: 0.45 } : { off: 0, seen: 1 },
  move: (from, to) => {
    if (to.plate === 'off') return { name: 'remove', ms: to.loaded && !to.kept ? PLATE_OFF_WITH_PRINT_MS : PLATE_OFF_MS }
    if (to.plate === 'unknown') return { name: 'unsure', ms: 400 }
    if (from.plate !== 'off') return { name: 'settle', ms: 400 }
    return from.loaded ? { name: 'return-print', ms: PLATE_ON_WITH_PRINT_MS } : { name: 'return-empty', ms: PLATE_ON_MS }
  },
  show: ({ off, seen }, look, now, was) => {
    look.plateOff = off
    // It leaves the picture only on the last part of its way, with all that is on it.
    const there = off <= 0.82 ? 1 : 1 - (off - 0.82) / 0.18
    look.plateSeen *= seen * there
    // What it carries is what was on it when it was taken off.
    const taken = now.plate === 'off' ? now : was?.plate === 'off' ? was : null
    if (!taken?.loaded || off <= 0) {
      look.partSeen *= there
      return
    }
    look.plateOver = !taken.kept
    if (!taken.kept) look.watch = { amount: smooth(off / 0.4) * smooth((1 - off) / 0.12), keep: CORNER }
    if (taken.kept || now.plate === 'off') {
      look.partSeen = there
      return
    }
    // On its way back, past standing on its edge, the print lets go and is gone before the table.
    const fall = (LETS_GO - off) / FALLING
    look.partSeen = fall <= 0 ? there : Math.max(0, 1 - Math.max(0, fall - 0.6) / 0.4)
    if (fall > 0) look.partFallen = FALL_MM * fall * fall
  },
  word: ({ plate }) => plate === 'unsensed' ? 'on' : plate,
  say: ({ plate }) => WORDS[plate] ?? ''
}
