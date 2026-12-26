import type { Clip } from './play'
import { light, GREY, TEAL } from './look'
import type { MachineState } from './state'

/**
 * The hose comes off and goes back on, at both its ends: first the connector on the toolhead is drawn out, then the one in
 * the base's wall, then all of it is laid down on the table at the machine's left, where it stays for as long as the printer
 * says that it is off (rig.ts plugAt, rootAt). The printer only reports the toolhead's end; the other comes off with it.
 * While the button beside the connector is held it has come loose. A tiny lamp in the connector is on only while it is
 * known to be plugged in. Not known: it stays where it was, and the connector is lit in grey.
 */
type S = MachineState['connector']

export const CONNECTOR_OFF_MS = 2800
export const CONNECTOR_ON_MS = 2600
/** Loose: the button is held, and the end has come this far out. */
const LOOSE = 0.045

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
  show: ({ off, unsure, held }, look, now, _, machine) => {
    look.hoseOff = off
    look.plugged = (now === 'on' || now === 'unsensed') && off <= 0 && machine.activity !== 'offline' ? 1 : 0
    light(look, 'connector', TEAL, held * 0.25)
    light(look, 'button', TEAL, held)
    light(look, 'connector', GREY, unsure * 0.5)
  },
  word: s => WORD[s],
  say: s => SAY[s] ?? ''
}
