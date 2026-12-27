import { light, AMBER, RED, TEAL, type Part } from './look'
import { machineFaults } from '@/services/machine-faults/faults'
import type { Clip } from './play'
import type { MachineState } from './state'

/**
 * What the printer is doing as a whole. Paused: a calm amber at the head and the knob. Stopped: everything holds where it
 * was, paler. Out of reach, or nothing heard from it yet: pale and still. Updating: the screen and the knob breathe.
 */
type Activity = { activity: MachineState['activity'], reason: string | null }
type Drawn = { pause: number, halt: number, away: number, unsure: number, update: number, breath?: number }

export const PAUSE_MS = 700
export const PALE_MS = 900
export const BACK_MS = 600

export const activity: Clip<Activity, Drawn> = {
  name: 'activity',
  of: m => ({ activity: m.activity, reason: m.pauseReason }),
  same: (a, b) => a.activity === b.activity,
  rest: ({ activity }) => ({ pause: activity === 'paused' ? 1 : 0, halt: activity === 'stopped' ? 1 : 0, away: activity === 'offline' ? 1 : 0, unsure: activity === 'unknown' ? 1 : 0, update: activity === 'updating' ? 1 : 0 }),
  move: (_, to) => ({ name: to.activity, ms: to.activity === 'paused' ? PAUSE_MS : to.activity === 'stopped' || to.activity === 'offline' ? PALE_MS : BACK_MS }),
  show: ({ pause, halt, away, unsure, update, breath }, look, { activity }, _, machine) => {
    // A fault says its own place, in red.
    if (!machine.faults.length) light(look, 'head', AMBER, pause * 0.3)
    light(look, 'knob', AMBER, pause * 0.85)
    light(look, 'screen', AMBER, pause * 0.6)
    // The picture holds at once; only the paleness comes in softly.
    look.hold = activity === 'stopped' || activity === 'offline' || activity === 'unknown'
    look.pale = Math.max(look.pale, halt * 0.45, away * 0.6, unsure * 0.4)
    light(look, 'base', RED, halt * 0.35)
    const glow = update * (0.35 + 0.45 * (breath ?? 0.5))
    light(look, 'screen', TEAL, glow)
    light(look, 'knob', TEAL, glow)
  },
  // Few steps: these parts stand, and a computer without a graphics chip draws them anew for each.
  loop: ({ activity }, ms) => activity === 'updating' ? { breath: Math.round((0.5 - 0.5 * Math.cos(ms / 2400 * Math.PI * 2)) * 8) / 8 } : null,
  word: ({ activity }) => activity,
  say: (now, was, machine) => {
    if (now.activity === 'paused') return machine.faults.length ? '' : now.reason === 'filament_out' ? 'Paused: the filament has run out.' : 'The print is paused.'
    if (now.activity === 'stopped') return 'The printer has stopped.'
    if (now.activity === 'offline') return 'No connection to the printer.'
    if (now.activity === 'updating') return 'The printer is updating.'
    if (now.activity === 'unknown') return 'Waiting for the printer to report.'
    if (was.activity === 'offline') return 'The printer is connected again.'
    if (was.activity === 'paused' && now.activity === 'printing') return 'Printing again.'
    return was.activity === 'updating' ? 'The update is over.' : ''
  }
}

/** Which part a fault is about. A code nobody here knows is on the base, where the printer's own screen says more. */
const AT: Record<string, Part[]> = { bed_power_fault: ['bed', 'glass'], hotend_failed: ['head'], fan_fault: ['head'] }

export const FAULT_MS = 900

export const fault: Clip<readonly string[], { on: number }> = {
  name: 'fault',
  of: m => m.faults,
  same: (a, b) => a.join() === b.join(),
  rest: faults => ({ on: faults.length ? 1 : 0 }),
  move: (from, to) => to.length ? { name: 'show', ms: FAULT_MS, from: { on: 0 } } : { name: 'clear', ms: BACK_MS },
  show: ({ on }, look, faults, was) => {
    const about = faults.length ? faults : was ?? []
    // Comes up past its own strength once, then stands.
    const amount = 0.7 * on + 0.3 * Math.sin(Math.PI * on)
    for (const part of new Set(about.flatMap(code => AT[code] ?? ['base', 'screen']))) light(look, part, RED, part === 'glass' || part === 'bed' ? amount : amount * 0.8)
  },
  word: faults => faults.join() || 'none',
  say: (now, was) => now.length ? machineFaults({ m1_machine: { faults: now } }).map(f => f.text).join(' ') : was.length ? 'The fault is cleared.' : ''
}
