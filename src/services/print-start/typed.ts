/** Which typed G-code starts a print, so a typed line goes through the same check as a button (KAN-13311). */
import { commandOf } from '@/services/console/typed-gcode'
import { isStopLine } from './interrupt'

/** The lines as the printer splits them. */
const lines = (script: string) => script.split('\n').map(line => line.trim())

/** The commands of the real lines: a comment or a blank line is none. */
const commands = (script: string) => lines(script).map(commandOf).filter(Boolean)

/** M23 counts on its own: picking another file ends a paused print. */
export function typedStartsPrint (script: string): boolean {
  return commands(script).some(c => c === 'SDCARD_PRINT_FILE' || c === 'M23' || c === 'M24')
}

/** The printer reads a line as the emergency stop: the stop goes, then the submission, whole, with no check before it. */
export function typedHasStop (script: string): boolean {
  return commands(script).includes('M112')
}

/**
 * A line a person means as a stop and the printer would not read as one
 * ("M 112"): the real stop is sent by itself, and the text is not sent.
 */
export function typedLooksLikeStop (script: string): boolean {
  return !typedHasStop(script) && lines(script).some(isStopLine)
}

/** Nothing but the emergency stop: pressed as the stop button is. */
export function typedIsOnlyStop (script: string): boolean {
  const all = commands(script)
  return all.length === 1 && all[0] === 'M112'
}

/** M24 with no file named: on a paused print this is a resume, not a start. */
export function typedIsResume (script: string): boolean {
  const all = commands(script)
  return all.includes('M24') && !all.includes('M23') && !all.includes('SDCARD_PRINT_FILE')
}
