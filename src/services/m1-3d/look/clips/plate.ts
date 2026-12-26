import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * The glass plate comes off and goes back: tipped up at its clip, then lifted clear. With a print on it, it goes slower.
 * Not known: it stays where it was last seen, paler. Never "off" from a guess.
 */
interface PlateState { plate: MachineState['plate'], loaded: boolean }

export const PLATE_OFF_MS = 1800
export const PLATE_ON_MS = 1400
export const PLATE_ON_WITH_PRINT_MS = 2200

const WORDS: Partial<Record<PlateState['plate'], string>> = { on: 'The build plate is on.', off: 'The build plate is off.', unknown: 'The printer is checking the build plate.' }

export const plate: Clip<PlateState, { off: number, seen: number }> = {
  name: 'plate',
  of: m => ({ plate: m.plate, loaded: m.part === 'growing' || m.part === 'left' }),
  same: (a, b) => a.plate === b.plate,
  rest: ({ plate }, drawn) => plate === 'off' ? { off: 1, seen: 1 } : plate === 'unknown' ? { off: (drawn?.off ?? 0) > 0.5 ? 1 : 0, seen: 0.45 } : { off: 0, seen: 1 },
  move: (from, to) => {
    if (to.plate === 'off') return { name: 'remove', ms: PLATE_OFF_MS }
    if (to.plate === 'unknown') return { name: 'unsure', ms: 400 }
    if (from.plate !== 'off') return { name: 'settle', ms: 400 }
    return to.loaded ? { name: 'return-print', ms: PLATE_ON_WITH_PRINT_MS } : { name: 'return-empty', ms: PLATE_ON_MS }
  },
  show: ({ off, seen }, look) => {
    look.plateOff = off
    // It leaves the picture only on the last part of its way.
    const there = off <= 0.7 ? 1 : 1 - (off - 0.7) / 0.3
    look.plateSeen *= seen * there
    look.partSeen *= there
  },
  word: ({ plate }) => plate === 'unsensed' ? 'on' : plate,
  say: ({ plate }) => WORDS[plate] ?? ''
}
