import { describe, expect, it } from 'vitest'
import { commandOf } from '@/services/console/typed-gcode'
import { typedHasStop, typedLooksLikeStop, typedStartsPrint } from '../typed'

/**
 * Each line with the command the pinned Klipper reads in it (gcode.py, run
 * under Python 3), and what Control does: 'stop' is a real M112, 'look' only
 * looks like one, 'start' is checked against the printer first.
 */
const TABLE: Array<[line: string, command: string, decision: 'stop' | 'look' | 'start' | 'none']> = [
  ['M112', 'M112', 'stop'],
  ['\x1cM112', 'M112', 'stop'],
  ['\x1dM112', 'M112', 'stop'],
  ['\x1eM112', 'M112', 'stop'],
  ['\x1fM112', 'M112', 'stop'],
  ['M112\x1f', 'M112', 'stop'],
  ['\x85M112', 'M112', 'stop'],
  ['\xa0M112', 'M112', 'stop'],
  ['\u2028M112', 'M112', 'stop'],
  ['\u3000M112', 'M112', 'stop'],
  ['\ufeffM112', '\ufeffM112', 'look'],
  ['\u200bM112', '\u200bM112', 'look'],
  ['\tM112', 'M112', 'stop'],
  ['\x0bM112', 'M112', 'stop'],
  ['\x0cM112', 'M112', 'stop'],
  ['\rM112', 'M112', 'stop'],
  ['N10\x1cM112', 'M112', 'stop'],
  ['\x1cN10 M112', 'M112', 'stop'],
  ['M112\x1c; x', 'M112', 'stop'],
  ['\x1cSDCARD_PRINT_FILE FILENAME=x', 'SDCARD_PRINT_FILE', 'start'],
  ['\x1fM23 x', 'M23', 'start'],
  ['\x85M24', 'M24', 'start'],
  ['\ufeffSDCARD_PRINT_FILE FILENAME=x', '\ufeffSDCARD_PRINT_FILE', 'none'],
  ['\xa0SDCARD_RESET_FILE', 'SDCARD_RESET_FILE', 'none'],
  ['\x1cM 112', 'M 112', 'look'],
  ['M\x1c112', 'M\x1c112', 'look'],
  // With a character of no width: not M112 to the printer, M112 to a person.
  ['\u200cM112', '\u200cM112', 'look'],
  ['\u200dM112', '\u200dM112', 'look'],
  ['\u2060M112', '\u2060M112', 'look'],
  ['M\u200b112', 'M\u200b112', 'look'],
  ['M\ufeff112', 'M\ufeff112', 'look'],
  ['M1\u200c12', 'M1\u200c12', 'look'],
  ['M11\u200d2', 'M11\u200d2', 'look'],
  ['M\u2060112', 'M\u2060112', 'look'],
  ['M112\u200b', 'M112\u200b', 'look']
]

describe('a line trimmed as Klipper trims it', () => {
  it.each(TABLE)('%j is %j (%s)', (line, command, decision) => {
    expect(commandOf(line)).toBe(command)
    expect(typedHasStop(line)).toBe(decision === 'stop')
    expect(typedLooksLikeStop(line)).toBe(decision === 'look')
    expect(typedStartsPrint(line)).toBe(decision === 'start')

    // Inside a script, with a start line before and after it.
    const script = `SDCARD_PRINT_FILE FILENAME=a.gcode\n${line}\nM24`
    expect(typedHasStop(script)).toBe(decision === 'stop')
    expect(typedLooksLikeStop(script)).toBe(decision === 'look')
    expect(typedStartsPrint(script)).toBe(true)
  })
})
