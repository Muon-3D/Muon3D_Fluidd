import { typedStartsPrint } from '@/services/print-start/typed'
import { macroGroupOf } from './arrange'
import type { PartsAction } from '../setup-anim/parts'

const touch = /\b(?:BED_MESH_CALIBRATE|BED_SCREWS_ADJUST|PROBE(?:_CALIBRATE|_ACCURACY)?|Z_TILT_ADJUST|QUAD_GANTRY_LEVEL|SCREWS_TILT_CALCULATE|TESTZ)(?![A-Z])/i
const move = /\bG0?[0-3](?![\d.])[^;\n]*?[XYZ]\s*=?\s*[-+\d.{]/i

/** Printer callbacks for a running job must remain available, including filament changes. */
function jobCommand (name: string) {
  return /^(?:PAUSE|RESUME|CANCEL_PRINT|END_PRINT|PRINT_END|M600|(?:LOAD|UNLOAD|CUT)_FILAMENT)$/i.test(name)
}

/** Inspect both the advertised name and the moves in the printer's definition. */
export function macroParts (name: string, gcode = ''): PartsAction | null {
  if (jobCommand(name)) return null
  if (/^(?:PRINT_START|START_PRINT)$/i.test(name)) return 'print'
  const code = gcode.replace(/[;#].*$/gm, '')
  if (typedStartsPrint(code) || /\b(?:PRINT_START|START_PRINT)\b/i.test(code)) return 'print'
  if (touch.test(name) || touch.test(code) || /\bG0?[0-3](?![\d.])[^\n]*Z\s*=?\s*[-+\d.{]/i.test(code)) return 'home'
  const homes = [...code.matchAll(/\bG28(?![\d.])([^\n%]*)/gi)]
  for (const [, args] of homes) {
    const axes = args.replace(/\{[^}]*\}|\w+\s*=\s*\S+/g, '')
    if (!/[XY]/i.test(axes) || /Z/i.test(axes)) return 'home'
  }
  if (homes.length || move.test(code)) return 'home_xy'
  if (/\bPID_CALIBRATE\b/i.test(code)) return null
  return ['moving', 'nozzle', 'calibration'].includes(macroGroupOf(name)) ? 'home' : null
}

export function macroMoves (name: string, gcode = ''): boolean {
  return !!macroParts(name, gcode) || macroGroupOf(name) === 'calibration'
}

export function macroBody (status: unknown, name: string): string {
  const settings = (status as { configfile?: { settings?: Record<string, { gcode?: unknown }> } } | undefined)?.configfile?.settings ?? {}
  const key = (word: string) => 'gcode_macro ' + word.toLowerCase()
  const queue = [key(name)]
  const seen = new Set<string>()
  const lines: string[] = []
  // Follow literal macro calls once each. A pair of macros can call each other.
  while (queue.length) {
    const next = queue.pop()!
    if (seen.has(next)) continue
    seen.add(next)
    const body = settings[next]?.gcode
    if (typeof body !== 'string') continue
    lines.push(body)
    for (const line of body.split('\n')) {
      const nested = key(line.trim().split(/\s/)[0])
      if (settings[nested]) queue.push(nested)
    }
  }
  return lines.join('\n')
}
