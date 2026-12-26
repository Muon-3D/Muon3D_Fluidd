import { light, TEAL } from './look'
import type { V3 } from '../rig'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * A print left on the plate. No sensor sees it: it is "left" from the end of a print until somebody confirms the plate is
 * clear, and after a restart it isn't known. Left: the plate's edge stays lit. Confirmed clear: the print fades away.
 * Not known: a broken ring on the plate, in grey.
 */
type PartState = { part: MachineState['part'], heard: boolean }
type Drawn = { left: number, gone: number, doubt: number }

export const LEFT_MS = 900
export const CLEARED_MS = 1100

const GREY: V3 = [0.32, 0.40, 0.42]
const DOTS = 20

export const part: Clip<PartState, Drawn> = {
  name: 'part',
  // Before the printer has said anything, or with no connection, there is nothing to ask about.
  of: m => ({ part: m.part, heard: m.activity !== 'unknown' && m.activity !== 'offline' }),
  same: (a, b) => a.part === b.part && a.heard === b.heard,
  rest: ({ part, heard }) => ({ left: part === 'left' ? 1 : 0, gone: part === 'none' ? 1 : 0, doubt: part === 'unknown' && heard ? 1 : 0 }),
  move: (from, to) => {
    if (to.part === 'left') return { name: 'left', ms: LEFT_MS }
    if (to.part === 'none') return { name: 'cleared', ms: from.part === 'left' ? CLEARED_MS : 500 }
    return { name: 'change', ms: 500 }
  },
  show: ({ left, gone, doubt }, look, { part }, was) => {
    // It swells once as it is left, then stays.
    const edge = left * 0.45 + Math.sin(Math.PI * left) * 0.35
    light(look, 'glass', TEAL, edge)
    // Only a print that was there is seen to go; a plate that was simply clear is left to the live picture.
    if (part === 'none' && was?.part === 'left') look.partSeen *= 1 - gone
    if (part === 'none' && was?.part === 'left' && gone < 0.999) light(look, 'glass', TEAL, Math.sin(Math.PI * gone) * 0.7)
    if (doubt > 0.001 && look.plateOff < 0.5) {
      for (let i = 0; i < DOTS; i++) {
        const a = (i / DOTS) * Math.PI * 2
        look.rings.push({ x: 100 + 46 * Math.cos(a), y: 90 + 46 * Math.sin(a), size: 2.2, colour: GREY, amount: 0.75 * doubt, fill: 1 })
      }
    }
  },
  word: ({ part }) => part,
  say: (now, was) => {
    if (now.part === 'left') return 'A finished print is still on the plate.'
    if (now.part === 'none') return was.part === 'left' ? 'The plate is clear.' : ''
    if (now.part === 'unknown') return now.heard ? 'The printer can’t say whether a print is still on the plate.' : ''
    return ''
  }
}
