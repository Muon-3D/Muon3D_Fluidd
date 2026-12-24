/** Which typed G-code starts a print, so a typed line goes through the same check as a button (KAN-13311). */
import { commandOf } from '@/services/console/typed-gcode'
import { isStopLine } from './interrupt'

const lines = (script: string) => script.split(/[\r\n]+/).map(line => line.trim())

/** The commands of the real lines: a comment or a blank line is none. */
const commands = (script: string) => lines(script).map(commandOf).filter(Boolean)

/** M23 counts on its own: picking another file ends a paused print. */
export function typedStartsPrint (script: string): boolean {
  return commands(script).some(c => c === 'SDCARD_PRINT_FILE' || c === 'M23' || c === 'M24')
}

/** Any real line is the emergency stop: the submission goes at once, whole, with no check before it. */
export function typedHasStop (script: string): boolean {
  return lines(script).some(isStopLine)
}

/** Nothing but the emergency stop: pressed as the stop button is. */
export function typedIsOnlyStop (script: string): boolean {
  const real = lines(script).filter(line => commandOf(line) || isStopLine(line))
  return real.length === 1 && isStopLine(real[0])
}

/** M24 with no file named: on a paused print this is a resume, not a start. */
export function typedIsResume (script: string): boolean {
  const all = commands(script)
  return all.includes('M24') && !all.includes('M23') && !all.includes('SDCARD_PRINT_FILE')
}
