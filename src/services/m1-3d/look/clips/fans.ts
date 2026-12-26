import { light, RED, TEAL } from './look'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * The fans turn while the printer reports them on: the part fan in the head at its speed, the base's while the printer is
 * cooling down in a pause. A latched fan fault is red on the head, and needs a hand. Nothing turns on a printer that has
 * stopped or is out of reach.
 */
type FanState = { fan: MachineState['fan'], cooling: boolean, fault: boolean }
type Drawn = { head: number, base: number, red: number, headSpin?: number, baseSpin?: number }

export const FAN_MS = 600
/** Radians a second at full speed: seen as turning at 20 pictures a second, never as running backwards. */
const TURN = 7

export const fans: Clip<FanState, Drawn> = {
  name: 'fans',
  of: m => ({ fan: m.fan, cooling: m.cooling, fault: m.fanFault }),
  same: (a, b) => a.fan === b.fan && a.cooling === b.cooling && a.fault === b.fault,
  rest: ({ fan, cooling, fault }) => ({ head: fan === 'unknown' || fault ? 0 : fan, base: cooling ? 1 : 0, red: fault ? 1 : 0 }),
  move: () => ({ name: 'spin', ms: FAN_MS }),
  show: ({ head, red, headSpin, baseSpin }, look, now) => {
    look.headFan = headSpin ?? 0
    look.baseFan = baseSpin ?? 0
    light(look, 'head', RED, red * 0.5)
    light(look, 'head', TEAL, head * 0.18)
    light(look, 'base', TEAL, now.cooling && !now.fault ? 0.25 : 0)
  },
  loop: ({ fan, cooling, fault }, ms, machine) => {
    if (machine.activity === 'stopped' || machine.activity === 'offline') return null
    const head = fan !== 'unknown' && !fault ? fan : 0
    if (!head && !cooling) return null
    return { headSpin: head ? (ms / 1000) * TURN * (0.35 + 0.65 * head) : 0, baseSpin: cooling ? (ms / 1000) * TURN * 0.6 : 0 }
  },
  word: ({ fan, cooling, fault }) => fault ? 'fault' : fan === 'unknown' ? 'unknown' : fan > 0 || cooling ? 'on' : 'off',
  say: (now, was) => {
    if (now.fault) return was.fault ? '' : 'A fan has failed.'
    const on = (s: FanState) => s.fan !== 'unknown' && s.fan > 0
    if (on(now) !== on(was)) return on(now) ? 'The part fan is on.' : 'The part fan is off.'
    return now.cooling && !was.cooling ? 'The printer is cooling down.' : ''
  }
}
