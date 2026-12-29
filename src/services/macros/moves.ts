import { pyStrip } from '@/services/console/python-space'
import type { PartsAction } from '../setup-anim/parts'

/** Only literal command positions count. Never search a message for another command. */
interface Instruction {
  name: string
  args: string
}

export interface CommandCheck {
  name: string
  immediate: boolean
  interrupts: boolean
  filament: boolean
  action: PartsAction | null
  uncertain: boolean
  /** Definitions actually reached, for the final comparison after a wait. */
  bodies: string[]
}

const interrupts = /^(?:M0|M1|M25|M524|PAUSE(?:_BASE)?|BASE_PAUSE|CANCEL(?:_PRINT(?:_BASE)?|_AND_CLOSE)?|BASE_CANCEL_PRINT|SDCARD_RESET_FILE|ABORT(?:_PRINT)?|STOP_PRINT|_CANCEL_CALIBRATE_PROBE|_CANCEL_M600|FILAMENT_INSERT_CANCEL)$/
const printing = /^(?:PRINT_START|START_PRINT|SDCARD_PRINT_FILE|M23|M24)$/
const filament = /^(?:M600|M701|M702|_DO_UNLOAD_M600|_RUNOUT_UNLOAD)$|(?:^|_)(?:(?:LOAD|UNLOAD|CHANGE|CUT|PURGE|INSERT|SWAP)_FILAMENT|FILAMENT_(?:LOAD|UNLOAD|CHANGE|CUT|PURGE|INSERT|SWAP|GRAB|QUICK_LOAD|FULL_PURGE|RUNOUT))(?:_|$)/
const job = /^(?:RESUME|END_PRINT|PRINT_END|M600|(?:LOAD|UNLOAD|CUT)_FILAMENT)$/
const calibration = /CALIBRAT|^(?:G29|TEST_RESONANCES|PROBE(?:_ACCURACY)?|BED_SCREWS_ADJUST|Z_TILT_ADJUST|QUAD_GANTRY_LEVEL|SCREWS_TILT_CALCULATE|TESTZ)$/
const stationary = new Set([
  'G4', 'G90', 'G91', 'G92', 'M18', 'M82', 'M83', 'M84', 'M105', 'M114', 'M115', 'M117', 'M118',
  'M220', 'M221', 'M400', 'STATUS', 'HELP', 'RESPOND', 'GET_POSITION', 'QUERY_PROBE', 'QUERY_ENDSTOPS',
  'SET_LED', 'SET_LED_EFFECT', 'STOP_LED_EFFECTS', 'SET_PIN', 'SET_GCODE_VARIABLE', 'SAVE_GCODE_STATE', 'SET_FILAMENT_SENSOR', 'SAVE_VARIABLE',
  'SET_PRESSURE_ADVANCE', 'SET_VELOCITY_LIMIT', 'SET_INPUT_SHAPER', 'SET_PRINT_MODE', 'EXCLUDE_OBJECT',
  'TEMPERATURE_WAIT', 'RESTART', 'FIRMWARE_RESTART', 'SAVE_CONFIG', 'ACCEPT', 'CLEAR_PAUSE'
])

// Keep a numeric argument in quotes, but never interpret the contents of a
// string, a Jinja statement, or a template's diagnostic as a command.
function withoutStrings (source: string) {
  return source.replace(/"([^"\\\n]|\\.)*"|'([^'\\\n]|\\.)*'/g, token => {
    const value = token.slice(1, -1)
    return /^[+-]?[\d.]+$/.test(value) ? value : '?'
  })
}

function instruction (source: string): Instruction | null {
  const line = pyStrip(withoutStrings(source).split(/[;#]/, 1)[0]).toUpperCase().replace(/^N\s*\d+\s*/, '').replace(/\*\d+$/, '')
  if (!line || line.startsWith('?')) return null
  const name = /^(?:[GM]\d+(?:\.\d+)?|[A-Z_][A-Z_0-9]*)/.exec(line)?.[0] ?? ''
  return { name, args: line.slice(name.length).trim() }
}

function bodyLines (body: string) {
  return withoutStrings(body)
    .replace(/\{#[\s\S]*?#\}/g, ' ')
    .replace(/[;#].*$/gm, '')
    // A template function or captured string defines a value. Only a
    // subsequent use in command position could run a computed command.
    .replace(/\{%-?\s*macro\b[\s\S]*?\{%-?\s*endmacro\s*-?%\}/g, ' ')
    .replace(/\{%-?\s*set\s+\w+\s*-?%\}[\s\S]*?\{%-?\s*endset\s*-?%\}/g, ' ')
    // Both arms can contain a command even when the template occupies one line.
    .replace(/\{%[\s\S]*?%\}/g, tag => /^\{%-?\s*(?:else|elif)\b/.test(tag) ? '\n' : ' ')
    .replace(/\{action_(?:respond_info|raise_error)\([\s\S]*?\)\s*\}/g, ' ')
    .split('\n')
}

const heater = /^M(?:104|109|140|141|190|191)(?:\.1)?$/
const fan = /^M106(?:\.1)?$/
const temperature = /^(?:SET_HEATER_TEMPERATURE(?:_BASE)?|SET_TEMPERATURE_FAN_TARGET)$/
const fanSpeed = /^(?:SET_PART_FAN|SET_FAN_SPEED)$/

/** Klipper takes the last value for a repeated parameter. */
function off ({ name, args }: Instruction): boolean {
  if (/^(?:M107(?:\.1)?|TURN_OFF_HEATERS)$/.test(name)) return true
  const value = args.replace(/\{\s*([+-]?[\d.]+)\s*\}/g, '$1')
  const zero = (v: string) => /^[+-]?(?:0+\.?0*|\.0+)$/.test(v)
  if (heater.test(name) || fan.test(name)) {
    const settings = [...value.matchAll(/([SR])\s*=?\s*([^A-Z\s]*)/g)]
    const s = settings.filter(m => m[1] === 'S').pop() ?? settings.pop()
    return s ? zero(s[2]) : heater.test(name) && /^(?:T\s*\d+)?$/.test(value)
  }
  if (temperature.test(name) || fanSpeed.test(name)) {
    const prefix = temperature.test(name) ? 'TARGET=' : 'SPEED='
    const last = value.split(/\s+/).filter(token => token.startsWith(prefix)).pop()
    return last ? zero(last.slice(prefix.length)) : name === 'SET_HEATER_TEMPERATURE' && !value.includes('{')
  }
  return false
}

function literalMove ({ name, args }: Instruction): CommandCheck['action'] {
  if (/^G28(?:\.1)?$/.test(name)) {
    const axes = args.split(/\s+/).filter(t => /^(?:[XYZ]+|[XYZ][+-]?[\d.]+)$/.test(t)).join('')
    return axes && !axes.includes('Z') ? 'home_xy' : 'home'
  }
  if (/^G0?[0-3]$/.test(name)) {
    const axes = args.replace(/\{[^}]*\}/g, '?')
    if (/(?:^|\s)\?|Z\s*=?\s*[-+\d.?]/.test(axes)) return 'home'
    if (/[XY]\s*=?\s*[-+\d.?]/.test(axes) || /[23]$/.test(name)) return 'home_xy'
    return null // Extruder or feed rate only.
  }
  if (name === 'RESTORE_GCODE_STATE' || name === 'SET_GCODE_OFFSET') return /\bMOVE=(?!0(?:\s|$))/.test(args) ? 'home' : null
  if (name === 'MUON_JOG' && /\bSTOP=1(?:\s|$)/.test(args)) return null
  if (stationary.has(name) || interrupts.test(name) || job.test(name) ||
    heater.test(name) || fan.test(name) || temperature.test(name) || fanSpeed.test(name)) return null
  // Unknown commands can be implemented in Python, or computed at run time.
  return 'home'
}

/**
 * Follow literal calls, including calls in conditional blocks, once each.
 * A macro is one instruction on the wire. Even a branch that parks or homes
 * cannot hold back a pause, cancellation or switch-off in that macro.
 */
export function commandReader (status: unknown, checkingRights = false) {
  const settings = (status as { configfile?: { settings?: Record<string, { gcode?: unknown }> } } | undefined)?.configfile?.settings
  const definitions = new Map<string, string>()
  for (const [key, entry] of Object.entries(settings ?? {})) {
    if (typeof entry?.gcode !== 'string') continue
    if (/^gcode_macro /i.test(key)) definitions.set(key.slice(12).toUpperCase(), entry.gcode)
    if (/^delayed_gcode /i.test(key)) definitions.set(key.toUpperCase(), entry.gcode)
  }

  return (line: string): CommandCheck | null => {
    const root = instruction(line)
    if (!root) return null
    const check: CommandCheck = { name: root.name, action: null, uncertain: false, immediate: false, interrupts: false, filament: false, bodies: [] }
    const queue = [{ cmd: root, motion: true, immediate: true }]
    const seen = new Set<string>()
    for (const { cmd, motion, immediate } of queue) {
      const { name, args } = cmd
      if (immediate && interrupts.test(name)) check.interrupts = true
      if (immediate && (check.interrupts || off(cmd))) check.immediate = true
      if (filament.test(name)) check.filament = true
      if (printing.test(name)) check.action = 'print'
      const delayed = name === 'UPDATE_DELAYED_GCODE'
      const id = delayed ? 'DELAYED_GCODE ' + (/\bID=([A-Z_0-9]+)\b/.exec(args)?.[1] ?? '') : name
      const body = definitions.get(id)
      // G28 is overridden on the M1. Its helpers include a Z lift even for
      // XY-only homes. The call site selects the list, including inside CENTER.
      const home = name === 'G28'
      // A timer is not an immediate off. Nor may a positive fan or heater
      // request use a protective branch of its override to gain permission
      // (e.g. M106.1 S0 when the toolhead is unplugged).
      const followImmediate = immediate && !delayed && !(checkingRights &&
        (heater.test(name) || fan.test(name) || temperature.test(name) || fanSpeed.test(name)) && !off(cmd))
      const key = String(motion) + String(followImmediate) + id
      if (body && !seen.has(key)) {
        seen.add(key)
        check.bodies.push(body)
        for (const part of bodyLines(body)) {
          const call = instruction(part)
          if (call) queue.push({ cmd: call, motion: motion && !home, immediate: followImmediate })
        }
      }
      if (check.action === 'print' || !motion) continue
      if (calibration.test(name)) check.uncertain = true
      if (body && !home) continue
      const move = literalMove(cmd)
      if (!move) continue
      if (move === 'home' || !check.action) check.action = move
      if (!/^G(?:28(?:\.1)?|0?[0-3])$/.test(name) || args.includes('{')) check.uncertain = true
      if (/\{\s*(?:RAW)?PARAMS\b/.test(args)) check.action = 'home'
    }
    if (check.immediate || job.test(root.name)) {
      check.action = null
      check.uncertain = false
    } else if (check.uncertain && !check.action) check.action = 'home'
    return check
  }
}

export function macroBody (status: unknown, name: string): string {
  return commandReader(status)(name)?.bodies.join('\n') ?? ''
}

export function macroParts (name: string, gcode = ''): PartsAction | null {
  return commandReader({ configfile: { settings: { ['gcode_macro ' + name]: { gcode } } } })(name)?.action ?? null
}

export function macroMoves (name: string, gcode = ''): boolean {
  return !!macroParts(name, gcode)
}
