import { macroGroupOf, macroTitle } from './arrange'
import { needParts } from '../setup-anim/gate'
import type { PartsAction } from '../setup-anim/parts'

/** Groups whose macros move the head or the plate, or calibrate. */
const MOVING_GROUPS = new Set(['moving', 'nozzle', 'calibration'])

/** The arguments of every G28 in a macro's G-code. */
const homesIn = (gcode: string): string[] => [...gcode.matchAll(/(?:^|[^\w.])G28(?![\w.])([^\n;%]*)/gi)].map(m => m[1])
const MOVE = /(?:^|[^\w.])G0?[0-3](?![\d.])[^\n;]*[\sXYZ][XYZ]\s*=?[-+\d.{]/i
/** Klipper's own commands that touch the plate or measure from it. */
const TOUCHES_PLATE = /(?:^|[^A-Z])(BED_MESH_CALIBRATE|PROBE|PROBE_CALIBRATE|PROBE_ACCURACY|Z_TILT_ADJUST|QUAD_GANTRY_LEVEL|SCREWS_TILT_CALCULATE)(?![A-Z])/i

/**
 * Whether a macro moves the head or the plate, so it waits while the printer is busy (KAN-13141): by its name, or, for
 * a name that says nothing and for a purge line, by its own G-code. The other filament macros and the print macros are
 * left out: loading, unloading and cutting stay available while a print is paused, and Pause, Resume and Cancel are for
 * a running print.
 */
export function macroMoves (name: string, gcode = ''): boolean {
  const group = macroGroupOf(name)
  if (MOVING_GROUPS.has(group)) return true
  return (group === 'other' || /^PURGE(_|$)/i.test(name)) && (homesIn(gcode).length > 0 || MOVE.test(gcode))
}

/** The parts a moving macro needs, as Home asks for them; null when its own G-code doesn't say it moves. */
export function macroParts (name: string, gcode = ''): PartsAction | null {
  if (!macroMoves(name, gcode)) return null
  const homes = homesIn(gcode)
  const onlyXY = (args: string) => /[XY]/i.test(args.replace(/\{[^}]*\}|\w+\s*=\s*\S+/g, '')) && !/(^|\s)Z/i.test(args)
  if (homes.some(args => !onlyXY(args)) || TOUCHES_PLATE.test(gcode)) return 'home'
  return homes.length || MOVE.test(gcode) ? 'home_xy' : null
}

/** A macro's own G-code, from the config the printer reports. */
function gcodeOf (status: unknown, name: string): string {
  const settings = (status as { configfile?: { settings?: Record<string, { gcode?: unknown }> } } | undefined)?.configfile?.settings ?? {}
  const key = Object.keys(settings).find(k => k.toUpperCase() === `GCODE_MACRO ${name.toUpperCase()}`)
  return String((key && settings[key]?.gcode) ?? '')
}

/** Whether this printer's macro of that name waits while the printer is busy. */
export const macroWaits = (status: unknown, name: string): boolean => macroMoves(name, gcodeOf(status, name))

/** Whether a moving macro is held for a missing part: the pop-up shows it, as for Home, and `again` makes the press once it is fitted. */
export function holdMacro (status: unknown, name: string, again: () => void): boolean {
  const action = macroParts(name, gcodeOf(status, name))
  return !!action && needParts(status, action, again, { line: `Run “${macroTitle(name)}” now? Keep hands clear.`, button: 'Run it' })
}
