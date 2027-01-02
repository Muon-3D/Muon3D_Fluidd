import { describe, expect, it } from 'vitest'
import getKlipperType from '../get-klipper-type'

describe('get-klipper-type', () => {
  it.each([
    'temperature_fan',
    'temperature_fan chamber',
    'controller_fan',
    'controller_fan steppers',
    'heater_fan',
    'heater_fan hotend',
    'power_fan',
    'fan_generic',
    'fan_generic part_fan',
    'fan'
  ])('%s is a fan', name => {
    expect(getKlipperType(name)).toBe('fan')
  })

  it.each([
    'temperature_sensor',
    'temperature_sensor bed_thermistor',
    'temperature_probe',
    'temperature_probe probe',
    'tmc2240',
    'tmc2240 stepper_x',
    'z_thermal_adjust',
    'z_thermal_adjust bed'
  ])('%s is a sensor', name => {
    expect(getKlipperType(name)).toBe('sensor')
  })

  it.each([
    'heater_generic',
    'heater_generic hotend',
    'extruder',
    'extruder1',
    'extruder2'
  ])('%s is a heater', name => {
    expect(getKlipperType(name)).toBe('heater')
  })

  it.each([
    'heater_bed',
    'heater_bed main'
  ])('%s is the bed', name => {
    expect(getKlipperType(name)).toBe('bed')
  })

  it('keeps the look-alikes apart: a heater fan is a fan and the bed heater is the bed', () => {
    expect(getKlipperType('heater_fan hotend')).toBe('fan')
    expect(getKlipperType('heater_bed')).toBe('bed')
    expect(getKlipperType('heater_generic hotend')).toBe('heater')
    expect(getKlipperType('temperature_fan chamber')).toBe('fan')
    expect(getKlipperType('temperature_sensor chamber')).toBe('sensor')
  })

  it.each([
    '',
    'heater',
    'stepper_x',
    'print_stats',
    'toolhead',
    'motion_report',
    'bed_mesh',
    'Fan',
    'FAN_GENERIC part_fan',
    ' fan_generic part_fan',
    'the extruder'
  ])('%j is no known type', name => {
    expect(getKlipperType(name)).toBe('')
  })
})
