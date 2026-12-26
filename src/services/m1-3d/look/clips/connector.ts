import type { Clip } from './play'
import { light, GREY, TEAL } from './look'
import type { MachineState } from './state'

/**
 * The hose's connector comes off the toolhead and goes back on: drawn out to the front, then laid down on the table at
 * the machine's left, where it stays for as long as the printer says it is off (rig.ts plugAt). While its button is held it has come loose. Not known: it stays where it was, and the connector is lit in grey.
 */
type S = MachineState['connector']

export const CONNECTOR_OFF_MS = 1900
export const CONNECTOR_ON_MS = 1800
/** Loose: the button is held, and the end has come this far out. */
const LOOSE = 0.05

const WORD: Record<S, string> = { on: 'connected', off: 'disconnected', unlocking: 'unlocking', unknown: 'unknown', unsensed: 'connected' }
const SAY: Partial<Record<S, string>> = { on: 'The toolhead is connected.', off: 'The toolhead is disconnected.', unlocking: 'The toolhead’s connector is being unlocked.', unknown: 'The printer can’t tell whether the toolhead is connected.' }

export const connector: Clip<S, { off: number, unsure: number, held: number }> = {
  name: 'toolhead',
  of: m => m.connector,
  rest: (s, drawn) => ({
    off: s === 'off' ? 1 : s === 'unlocking' ? LOOSE : s === 'unknown' ? ((drawn?.off ?? 0) > 0.5 ? 1 : 0) : 0,
    unsure: s === 'unknown' ? 1 : 0,
    held: s === 'unlocking' ? 1 : 0
  }),
  move: (from, to) => {
    if (to === 'off') return { name: 'detach', ms: CONNECTOR_OFF_MS }
    if (to === 'unlocking') return { name: 'loosen', ms: 280 }
    if (to === 'unknown') return { name: 'unsure', ms: 400 }
    return from === 'off' ? { name: 'attach', ms: CONNECTOR_ON_MS } : { name: 'settle', ms: 280 }
  },
  show: ({ off, unsure, held }, look) => {
    look.hoseOff = off
    light(look, 'connector', TEAL, held * 0.45)
    light(look, 'connector', GREY, unsure * 0.5)
  },
  word: s => WORD[s],
  say: s => SAY[s] ?? ''
}
