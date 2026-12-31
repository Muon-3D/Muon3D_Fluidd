import { describe, expect, it } from 'vitest'
import { inspectTypedGcode } from '../typed-gcode'

const config = {
  settings: { 'filament_switch_sensor loader': {}, 'filament_motion_sensor runout': {} },
  config: { 'filament_switch_sensor loader': { insert_gcode: 'INSERT_FILAMENT_SENSOR' } }
}

describe('Klipper typed sensor preflight', () => {
  it.each([
    '  set_filament_sensor\tSeNsOr=loader\tEnAbLe="-0" # comment',
    "SET_FILAMENT_SENSOR SENSOR='loader' ENABLE='+00'",
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=1 ENABLE=0',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0 ; ENABLE=1',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0 # ENABLE=1',
    'N3SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0*99',
    'M105\r\nSET_FILAMENT_SENSOR SENSOR=loader ENABLE=0\r\nM105',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE="0',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0_0',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0.0',
    'SET_FILAMENT_SENSOR SENSOR=load\\er ENABLE=0',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE = 0'
  ])('refuses disabling or ambiguous sensor syntax: %s', script => {
    expect(inspectTypedGcode(script, config).refusal).toMatch(/^Not sent\./)
  })

  it.each([
    '; SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0\nM105',
    'QUERY_FILAMENT_SENSOR SENSOR=loader',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0 ENABLE=1',
    'SET_FILAMENT_SENSOR SENSOR=runout ENABLE=0 ; SENSOR=loader',
    'SET_FILAMENT_SENSOR SENSOR="runout" ENABLE="0"',
    'SET_FILAMENT_SENSOR SENSOR=runout ENABLE=0 # SENSOR=loader',
    'RESPOND MSG="SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0"'
  ])('allows a query, enable, known runout-only off or inert text: %s', script => {
    expect(inspectTypedGcode(script, config).refusal).toBeNull()
  })

  it.each(['RESTART', 'firmware_restart'])('recognises recovery restarts: %s', script => {
    expect(inspectTypedGcode(script, config)).toEqual({ refusal: null, restarts: true, onlyRestarts: true, savesConfig: false, namesRestart: true, firmware: script === 'firmware_restart', onlyRecovery: true })
  })

  it.each([
    ['FIRMWARE_RESTART', true], ['restart', true], ['STATUS', true], ['M112', true], ['N3 STATUS*7', true],
    ['STATUS\nFIRMWARE_RESTART', true], ['G28', false], ['FIRMWARE_RESTART\nG28', false], ['SAVE_CONFIG', false], ['M1120', false],
    ['FIRMWARE_RESTART 1', false], ['STATUS 1', false], ['STATUS FOO=1', true], ['; G28', false], ['N1 ; note', false], ['', false]
  ])('after a shutdown only recovery commands pass (KAN-2040): %s', (script, only) => {
    expect(inspectTypedGcode(script as string, config).onlyRecovery).toBe(only)
  })

  it('names a FIRMWARE_RESTART line also when a sensor refusal ends the reading before it (KAN-15204)', () => {
    const batch = inspectTypedGcode('SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0\nFIRMWARE_RESTART', config)
    expect(batch.namesRestart).toBe(true)
    expect(batch.firmware).toBe(true)
    expect(batch.onlyRestarts).toBe(false)
  })

  it('distinguishes SAVE_CONFIG from recovery-only batches', () => {
    expect(inspectTypedGcode('N2 SAVE_CONFIG*34', config)).toEqual({ refusal: null, restarts: true, onlyRestarts: false, savesConfig: true, namesRestart: false, firmware: false, onlyRecovery: false })
    expect(inspectTypedGcode('RESTART\nSAVE_CONFIG', config)).toEqual({ refusal: null, restarts: true, onlyRestarts: false, savesConfig: true, namesRestart: true, firmware: false, onlyRecovery: false })
  })
})
