import { describe, expect, it } from 'vitest'
import { commandHelp, entryKind, entryText, explain, explainError, filterEntries, suggestions } from '../model'

describe('a console line', () => {
  it('reads as text, from the store\'s sanitised HTML', () => {
    expect(entryText('// probe: open<br />// done &amp; dusted')).toBe('// probe: open\n// done & dusted')
  })

  it('is a command, an error, a warning or information', () => {
    expect(entryKind({ type: 'command', message: 'G28' })).toBe('command')
    expect(entryKind({ type: 'response', message: '!! Must home axis first: 10.000 10.000 0.000' })).toBe('error')
    expect(entryKind({ type: 'response', message: '// TMC warning: stepper_x reports otpw' })).toBe('warning')
    expect(entryKind({ type: 'response', message: '// Klipper state: Ready' })).toBe('info')
  })
})

describe('filtering the log', () => {
  const entries = [
    { type: 'command' as const, message: 'G28' },
    { type: 'response' as const, message: '!! Move out of range: 300.000 0.000 0.000 [0.000]' },
    { type: 'response' as const, message: '// Warning: the fan is slow' },
    { type: 'response' as const, message: '// Mesh loaded' }
  ]

  it('keeps commands, warnings (with errors), or errors', () => {
    expect(filterEntries(entries, 'all', '')).toHaveLength(4)
    expect(filterEntries(entries, 'commands', '').map(e => e.message)).toEqual(['G28'])
    expect(filterEntries(entries, 'warnings', '')).toHaveLength(2)
    expect(filterEntries(entries, 'errors', '')).toHaveLength(1)
  })

  it('finds text in any case, after the filter', () => {
    expect(filterEntries(entries, 'all', 'MESH').map(e => e.message)).toEqual(['// Mesh loaded'])
    expect(filterEntries(entries, 'errors', 'mesh')).toHaveLength(0)
  })
})

// What a person reads under each error, whole. After a heat fault nobody is told to restart (review of #929).
const SEEN: Array<[string, string, string | null]> = [
  ['a nozzle that does not heat', '!! Heater extruder not heating at expected rate', "The nozzle didn't heat as expected, so the printer stopped to be safe. Parts may be very hot. Switch the printer off and let it cool. If it happens again, stop using it and contact support with code E-HEAT-01."],
  ['a bed that does not heat', '!! Heater heater_bed not heating at expected rate', "The heater bed didn't heat as expected, so the printer stopped to be safe. Parts may be very hot. Switch the printer off and let it cool. If it happens again, stop using it and contact support with code E-HEAT-01."],
  ['a temperature reading out of range', '!! ADC out of range', 'A temperature reading went out of range, so the printer stopped heating to be safe. Parts may be very hot. Switch the printer off and let it cool. If it happens again, stop using it and contact support with code E-TEMP-01.'],
  ['another heat fault', '!! Heater extruder temperature runaway', 'The printer reported a heating problem. Parts may be very hot. Switch the printer off and let it cool. If it happens again, stop using it and contact support with code E-GEN-00.'],
  ['a motor fault', "!! TMC 'stepper_x' reports error: GSTAT: 00000001", 'The X motor reported a problem. Restart the printer; if it happens again, contact support with code E-MOTOR-01.'],
  ['a lost board', "!! Lost communication with MCU 'toolhead'", "Part of the printer's electronics stopped answering, so it stopped to be safe. Restart the printer; if it happens again, contact support with code E-LINK-01."],
  ['a printer that fell behind', '!! Timer too close', 'The printer fell behind and stopped to be safe. Restart the printer; if it happens again, contact support with code E-TIME-01.'],
  ['another internal fault', '!! Internal error on command: "G1"', 'The printer reported a fault. Restart the printer; if it happens again, contact support with code E-GEN-00.'],
  ['a move before homing', '!! Must home axis first: 10.000 10.000 0.000', 'The printer needs to home before it can move. Press Home all on Control. (E-HOME-01)'],
  ['a move off the plate', '!! Move out of range: 300.000 0.000 0.000 [0.000]', 'A move went past the edge of the print area. Home the printer and try again. (E-MOVE-01)'],
  ['a cold nozzle', '!! Extrude below minimum temp', 'The nozzle is too cold to push filament. Heat it first. (E-COLD-01)'],
  ['a command it does not know', '!! Unknown command:"PRINT_STRAT"', "The printer doesn't know the command PRINT_STRAT. Check the spelling. (E-CMD-01)"],
  ['the emergency stop', '!! Shutdown due to M112 command', 'The printer was stopped with the emergency stop. Restart it when it is safe to.'],
  ['a command after the emergency stop', '!! Shutdown due to webhooks request', 'The printer was stopped with the emergency stop. Restart it when it is safe to.'],
  ['the printer\'s own sentence: not reached', '!! Nozzle did not reach 220 C', null],
  ['the printer\'s own sentence: the plate', '!! Fit the build plate', null]
]

describe('what a person reads under an error', () => {
  it.each(SEEN)('%s', (_, line, sentence) => {
    expect(explainError(line)).toBe(sentence)
  })

  it('gives Muon staff the code and the full account in developer mode', () => {
    expect(explainError('!! Heater extruder not heating at expected rate', true)).toBe(
      'E-HEAT-01: The nozzle heated slower than expected, so Klipper shut down to be safe. Check its heater and thermistor wiring, and that no fan blows on it.'
    )
    expect(explainError('!! Endstop x still triggered after retract', true)).toBe('E-GEN-00: !! Endstop x still triggered after retract')
  })

  it('leaves other lines alone', () => {
    expect(explain('// Klipper state: Ready')).toBeNull()
  })
})

describe('suggestions while typing', () => {
  const commands = { SET_FAN_SPEED: 'Set the speed of a named fan', SET_PIN: 'Set an output pin', G28: 'Home', SET_LED: 'Set an LED' }

  it('offers commands sent before, newest first, with how often', () => {
    const history = ['SET_FAN_SPEED FAN=part_fan SPEED=0.5', 'G28', 'SET_FAN_SPEED FAN=part_fan SPEED=0.5', 'SET_FAN_SPEED FAN=aux SPEED=1']
    expect(suggestions('set_fan', commands, history).slice(0, 2)).toEqual([
      { text: 'SET_FAN_SPEED FAN=part_fan SPEED=0.5', hint: 'used 2 times', from: 'history' },
      { text: 'SET_FAN_SPEED FAN=aux SPEED=1', hint: 'used before', from: 'history' }
    ])
  })

  it('then Klipper\'s commands while the first word is typed, shortest first, with their help', () => {
    expect(suggestions('SET_', commands, [])).toEqual([
      { text: 'SET_LED', hint: 'Set an LED', from: 'command' },
      { text: 'SET_PIN', hint: 'Set an output pin', from: 'command' },
      { text: 'SET_FAN_SPEED', hint: 'Set the speed of a named fan', from: 'command' }
    ])
  })

  it('offers no commands once parameters are being typed, nor the line itself', () => {
    expect(suggestions('SET_PIN PIN=', commands, [])).toEqual([])
    expect(suggestions('G28', commands, ['G28'])).toEqual([])
    expect(suggestions('  ', commands, ['G28'])).toEqual([])
  })

  it('offers a command once, from the history, when it was sent on its own', () => {
    expect(suggestions('SET_P', commands, ['SET_PIN'])).toEqual([{ text: 'SET_PIN', hint: 'used before', from: 'history' }])
  })

  it('gives the help of the command typed', () => {
    expect(commandHelp('set_pin PIN=beeper', commands)).toBe('Set an output pin')
    expect(commandHelp('NOPE', commands)).toBeNull()
  })
})
