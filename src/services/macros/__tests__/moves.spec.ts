import { describe, expect, it } from 'vitest'
import { commandReader, macroMoves, macroParts } from '../moves'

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
  ['CALIBRATE_HEATING_BED', 'PID_CALIBRATE HEATER=heater_bed TARGET=60', true, 'home'],
  ['PURGE_LINE', 'G1 X10 Y5 F6000\nG1 E20 F300', true, 'home_xy'],
  ['TEST_SPEED', '{% if not homed %}\n  G28 STOW=0\n{% endif %}\nG0 X10 Y10', true, 'home'],
  // Not a move of the head or the plate.
  ['PURGE', 'G1 E20 F300', false, null],
  ['BUZZ_EXTRUDER', 'G1 E1 F300\nG1 E-1 F300', false, null],
  ['LED_MODE', 'SET_LED LED=strip', false, null],
  ['QUERY_ALL', 'QUERY_PROBE', false, null],
  // A paused filament change is exempt at the button, not in the parser.
  ['LOAD_FILAMENT', 'G28 X Y STOW=0\nG1 E60 F300', true, 'home_xy'],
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

describe('literal commands', () => {
  it('does not assume a templated extruder argument is just a number', () => {
    const gcode = 'G1 E{params.LENGTH} F300'
    expect(macroParts('PURGE', gcode)).toBe('home')
    expect(commandReader({})(gcode)?.uncertain).toBe(true)
  })

  it.each([
    'RESPOND TYPE=command MSG="action:prompt_footer_button Cancel|CANCEL_AND_CLOSE|error"',
    'RESPOND MSG="G28; PAUSE"', 'M117 G28', 'M118 M107', '# CANCEL_PRINT', '; G1 X3',
    '{% set text = "M107" %}', '{% set example =\n  "BED_MESH_CALIBRATE" %}',
    '{action_respond_info("G28")}', '{action_raise_error("PAUSE")}', '{# G1 Z4 #}'
  ])('ignores %s', body => {
    expect(macroMoves('MESSAGE', body)).toBe(false)
    expect(macroParts('MESSAGE', body)).toBeNull()
  })

  it.each(['M104S0', 'M104 S0.0', 'N2 m25*17', 'M140', 'M106 S0', 'SET_FAN_SPEED FAN=part SPEED=0', 'SET_HEATER_TEMPERATURE HEATER=extruder TARGET=0', 'M107.1', 'CANCEL_AND_CLOSE', '_CANCEL_CALIBRATE_PROBE', 'ABORT_PRINT', 'PAUSE_BASE'])('prioritises %s even inside a moving macro', line => {
    expect(macroMoves('PARK', 'G28\n' + line)).toBe(false)
  })

  it.each(['M104 S0.5', 'M104 S0 S220', 'M106', 'SET_FAN_SPEED FAN=part SPEED=0.6', 'SET_HEATER_TEMPERATURE HEATER=extruder TARGET=210', 'M250', 'M1070', 'M117 CANCEL_PRINT', 'RESPOND MSG="M107"', 'SET_PAUSE_NEXT_LAYER ENABLE=1 MACRO=PAUSE'])('does not mistake %s for a cancellation or shutdown', line => {
    expect(macroMoves('PARK', 'G28\n' + line)).toBe(true)
  })
})

describe('M1 command boundaries', () => {
  it.each([
    '{% if ready %} G28 {% else %} PAUSE {% endif %}',
    'G1 Z2\nM104 T0',
    'G1 Z2\nM104 T1 S0 T0',
    'G1 Z2\nSET_HEATER_TEMPERATURE HEATER=extruder'
  ])('keeps a literal switch-off or pause in %s', body => {
    expect(macroMoves('RUN', body)).toBe(false)
  })

  it.each([
    'G28\nRESPOND MSG="{% if ready %} PAUSE {% endif %}"',
    'G28\n# {% if ready %} M107 {% endif %}',
    'G28\n; {% else %} M107',
    'G28\nM104 S120 T0',
    'G28\nSET_HEATER_TEMPERATURE HEATER=extruder TARGET=0 TARGET=210'
  ])('does not invent a switch-off or pause from %s', body => {
    expect(macroMoves('RUN', body)).toBe(true)
  })

  it('can follow a lighting timer without assuming other timers are safe', () => {
    const read = commandReader({
      configfile: {
        settings: {
          'gcode_macro led_mode': { gcode: 'SET_LED_EFFECT EFFECT=ready\nUPDATE_DELAYED_GCODE ID=LED_TIMEOUT_HANDLER DURATION={m * 60}' },
          'delayed_gcode led_timeout_handler': { gcode: 'STOP_LED_EFFECTS FADETIME=0.25' },
          'delayed_gcode park': { gcode: 'G28' }
        }
      }
    })
    expect(read('LED_MODE')?.action).toBeNull()
    expect(read('UPDATE_DELAYED_GCODE ID=PARK DURATION=2')?.action).toBe('home')
    expect(read('UPDATE_DELAYED_GCODE ID=OTHER DURATION=2')?.uncertain).toBe(true)
  })

  it('reads the LED effect command, not the template function used to compute a colour', () => {
    const body = '{% macro rgb(x) %}\n{ (x + 1) / 100 },{ x }\n{% endmacro %}\nSET_LED_EFFECT EFFECT=mode R={rgb(1)}'
    expect(macroParts('LED_MODE', body)).toBeNull()
  })

  it.each([
    '{% macro hint() %}\nPAUSE\n{% endmacro %}\nRESPOND MSG="{hint()}"',
    '{% set note %}\nM107\n{% endset %}\nRESPOND MSG="{note}"'
  ])('a message template cannot exempt a real move in %s', body => {
    expect(macroParts('MOVE', body + '\nG28 X')).toBe('home_xy')
  })

  it('treats computed commands in command position as uncertain', () => {
    expect(macroParts('RUN', '{% macro cmd() %}G28 X{% endmacro %}\n{cmd()}')).toBe('home')
  })
})
