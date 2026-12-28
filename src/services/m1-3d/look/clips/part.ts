import { light, GREY, TEAL } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * A print left on the plate. No sensor sees it: it is "left" from the end of a print until somebody confirms the plate is
 * clear, and after a restart it isn't known. Left: the plate's edge stays lit. Confirmed clear: the print fades away.
 * Not known: a broken ring on the plate, in grey; a plate without it would look clear.
 */
type PartState = MachineState['part']
type Drawn = { left: number, gone: number, doubt: number }

export const LEFT_MS = 900
export const CLEARED_MS = 1100

const DOTS = 20

export const part: Clip<PartState, Drawn> = {
  name: 'part',
  of: m => m.part,
  rest: part => ({ left: part === 'left' ? 1 : 0, gone: part === 'none' ? 1 : 0, doubt: part === 'unknown' ? 1 : 0 }),
  move: (from, to) => {
    if (to === 'left') return { name: 'left', ms: LEFT_MS }
    if (to === 'none') return { name: 'cleared', ms: from === 'left' ? CLEARED_MS : 500 }
    return { name: 'change', ms: 500 }
  },
  show: ({ left, gone, doubt: unsure }, look, part, was) => {
    // The plate was off and is back without it, but nobody has told the printer yet: that is for a person to say.
    const taken = part === 'left' && look.plateOff <= 0 && look.partSeen === 0
    const doubt = taken ? left : unsure
    // It swells once as it is left, then stays.
    const edge = left * 0.85 + Math.sin(Math.PI * left) * 0.15
    light(look, 'glass', TEAL, taken ? 0 : edge)
    // Only a print that was there is seen to go; a plate that was simply clear is left to the live picture.
    if (part === 'none' && was === 'left') look.partSeen *= 1 - gone
    if (part === 'none' && was === 'left' && gone < 0.999) light(look, 'glass', TEAL, Math.sin(Math.PI * gone) * 0.7)
    if (doubt > 0.001 && look.plateOff < 0.5) {
      for (let i = 0; i < DOTS; i++) {
        const a = (i / DOTS) * Math.PI * 2
        look.rings.push({ x: 100 + 46 * Math.cos(a), y: 90 + 46 * Math.sin(a), size: 3, colour: GREY, amount: doubt, fill: 1 })
      }
    }
  },
  word: part => part,
  say: (now, was) => now === 'left'
    ? 'A finished print is still on the plate.'
    : now === 'none'
      ? was === 'left' ? 'The plate is clear.' : ''
      : now === 'unknown' ? 'The printer can’t say whether a print is still on the plate.' : ''
}
