import { sensorCommand, type SensorConfigFile } from '@/services/control/model'
import { pyFirstWord, pyStrip } from './python-space'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export interface TypedBatch {
  refusal: string | null;
  restarts: boolean;
  onlyRestarts: boolean;
  savesConfig: boolean;
  /** A line is RESTART or FIRMWARE_RESTART. `restarts` above is true for SAVE_CONFIG as well. */
  namesRestart: boolean;
  /** A line is FIRMWARE_RESTART. */
  firmware: boolean;
  /** Every command is one Klipper still takes after a shutdown or error (KAN-2040). */
  onlyRecovery: boolean;
}

/** What still works once Klipper has shut down or stopped with an error: the restarts, STATUS and the emergency stop (KAN-2040). */
export const RECOVERY_COMMANDS = ['FIRMWARE_RESTART', 'RESTART', 'STATUS', 'M112'] as const

export function isRecoveryCommand (command: string): boolean {
  // Exact names: Klipper reads "FIRMWARE_RESTART 1" as another command, so it is not a recovery one.
  return (RECOVERY_COMMANDS as readonly string[]).includes(pyStrip(command).toUpperCase())
}

/**
 * A line's command exactly as Klipper reads it (gcode.py, _process_commands),
 * numbered lines included; not macro expansion. Nothing is tidied: to Klipper
 * "M 24" is not M24. The one exception is Klipper's own (cmd_default): M117,
 * M118 and M23 run by their first word, so "M23 20mm_cube.gcode" is M23.
 */
export function commandOf (line: string): string {
  const parts = pyStrip(line).split(';', 1)[0].toUpperCase().split(/([A-Z_]+|[A-Z*])/)
  const command = pyStrip((parts.slice(0, 2).join('') === 'N' ? parts.slice(3, 5) : parts.slice(0, 3)).join(''))
  // Klipper looks for the first word only when the command holds a plain space.
  const first = command.includes(' ') ? pyFirstWord(command) : command
  return ['M117', 'M118', 'M23'].includes(first) ? first : command
}

/** POSIX-style quotes/comments for sensor arguments. Escapes are refused conservatively. */
function parameters (raw: string): Record<string, string> | null {
  const tokens: string[] = []
  let token = ''
  let quote = ''
  for (const char of raw) {
    if (char === '\\') return null
    if (quote) {
      if (char === quote) quote = ''
      else token += char
    } else if (char === '"' || char === "'") quote = char
    else if (char === '#' || char === ';') break
    else if (/\s/.test(char)) {
      if (token) tokens.push(token)
      token = ''
    } else token += char
  }
  if (quote) return null
  if (token) tokens.push(token)
  const result: Record<string, string> = {}
  for (const token of tokens) {
    const equal = token.indexOf('=')
    if (equal < 1) return null
    // Klipper uses the last duplicate key, with case-insensitive parameter names.
    result[token.slice(0, equal).toUpperCase()] = token.slice(equal + 1)
  }
  return result
}

/** Preflight the entire submission before sending a single line. */
export function inspectTypedGcode (script: string, configfile?: SensorConfigFile): TypedBatch {
  let restarts = false
  let onlyRestarts = true
  let savesConfig = false
  let onlyRecovery = true
  let hasCommand = false
  // Read over every line first: a refusal below ends the loop early.
  const named = script.split('\n').map(line => commandOf(pyStrip(line)))
  const firmware = named.includes('FIRMWARE_RESTART')
  const namesRestart = firmware || named.includes('RESTART')
  for (const original of script.split('\n')) {
    const line = pyStrip(original)
    const command = commandOf(line)
    if (!command) continue
    hasCommand = true
    if (!isRecoveryCommand(command)) onlyRecovery = false
    if (['RESTART', 'FIRMWARE_RESTART'].includes(command)) {
      restarts = true
      continue
    }
    if (command === 'SAVE_CONFIG') {
      restarts = true
      savesConfig = true
      onlyRestarts = false
      continue
    }
    onlyRestarts = false
    if (command !== 'SET_FILAMENT_SENSOR') continue
    let start = command.length
    let end = line.length
    if (!line.toUpperCase().startsWith(command)) {
      start += line.toUpperCase().indexOf(command)
      const checksum = line.lastIndexOf('*')
      if (checksum >= 0 && /^\d+$/.test(line.slice(checksum + 1))) end = checksum
    }
    const args = parameters(line.slice(start, end))
    if (!args?.SENSOR || !/^[+-]?\d+$/.test(args.ENABLE ?? '')) {
      return { refusal: `Not sent. Check the sensor name and ENABLE value. ${PRODUCT_FULL} cannot safely check this sensor command.`, restarts, onlyRestarts, savesConfig, namesRestart, firmware, onlyRecovery }
    }
    if (!sensorCommand(args.SENSOR, Number(args.ENABLE) !== 0, configfile)) {
      return { refusal: `Not sent. This sensor starts the automatic filament load, or its settings have not loaded yet. ${PRODUCT_FULL} keeps it on.`, restarts, onlyRestarts, savesConfig, namesRestart, firmware, onlyRecovery }
    }
  }
  // A script with nothing to run (only comments) is not a recovery one.
  return { refusal: null, restarts, onlyRestarts, savesConfig, namesRestart, firmware, onlyRecovery: hasCommand && onlyRecovery }
}
