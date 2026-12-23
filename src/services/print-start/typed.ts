/** Which typed G-code starts a print, so a typed line goes through the same check as a button (KAN-13311). */
import { commandOf } from '@/services/console/typed-gcode'

const commands = (script: string) => script.split(/[\r\n]+/).map(line => commandOf(line.trim()))

/** M23 alone only picks a file; with a start in the same submission the start word is found anyway. */
export function typedStartsPrint (script: string): boolean {
  return commands(script).some(c => c === 'SDCARD_PRINT_FILE' || c === 'M24')
}

/** M24 with no file named: on a paused print this is a resume, not a start. */
export function typedIsResume (script: string): boolean {
  const all = commands(script)
  return all.includes('M24') && !all.includes('M23') && !all.includes('SDCARD_PRINT_FILE')
}
