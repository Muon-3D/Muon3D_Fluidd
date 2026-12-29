import { describe, expect, it } from 'vitest'
import { macroMoves, macroParts } from '../moves'

// Macros as the M1's config has them, shortened. [name, G-code, waits while busy, the parts it needs]
const cases: Array<[string, string, boolean, string | null]> = [
  ['CENTER', 'G28 X Y STOW=0\nG90\nG1 X{x_center} Y{y_center} F7800', true, 'home_xy'],
  ['CHOME', 'G28 O STOW=0', true, 'home'],
  ['HOME', 'G28', true, 'home'],
  ['HOME_XY', 'G28 XY', true, 'home_xy'],
  ['Z_PARK', 'G1 Z{z_top} F600', true, 'home'],
  ['LED_MODE', 'G1X20Y15', true, 'home_xy'],
  ['GO', 'BED_MESH_CALIBRATE', true, 'home'],
  ['PARK', '', true, 'home'],
  ['BED_MESH_CALIBRATE', 'BED_MESH_CALIBRATE_BASE {rawparams}', true, 'home'],
  ['CALIBRATE_HEATING_BED', 'PID_CALIBRATE HEATER=heater_bed TARGET=60', true, null],
  ['PURGE_LINE', 'G1 X10 Y5 F6000\nG1 E20 F300', true, 'home_xy'],
  ['TEST_SPEED', '{% if not homed %}\n  G28 STOW=0\n{% endif %}\nG0 X10 Y10', true, 'home'],
  // Not a move of the head or the plate.
  ['PURGE', 'G1 E{params.LENGTH} F300', false, null],
  ['BUZZ_EXTRUDER', 'G1 E1 F300\nG1 E-1 F300', false, null],
  ['LED_MODE', 'SET_LED LED=strip', false, null],
  ['QUERY_ALL', 'QUERY_PROBE', false, null],
  // Needed while a print is paused or running.
  ['LOAD_FILAMENT', 'G28 X Y STOW=0\nG1 E60 F300', false, null],
  ['PAUSE', 'PAUSE_BASE\nG1 X10 Y10', false, null],
  ['CANCEL_PRINT', 'CANCEL_PRINT_BASE\nG1 Z140', false, null]
]

describe('macros that move', () => {
  it.each(cases)('%s', (name, gcode, waits, parts) => {
    expect(macroMoves(name, gcode)).toBe(waits)
    expect(macroParts(name, gcode)).toBe(parts)
  })
})

it.each(['SDCARD_PRINT_FILE FILENAME=test.gcode', 'PRINT_START BED=60', 'M23 test.gcode\nM24'])('recognises a print inside a stored macro with %s', code => {
  expect(macroParts('CUSTOM', code)).toBe('print')
})
