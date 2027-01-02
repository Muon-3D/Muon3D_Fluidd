import { describe, expect, it } from 'vitest'
import getKlipperType from '../get-klipper-type'

describe('get-klipper-type', () => {
  it.each([
    'temperature_fan chamber',
    'controller_fan board',
    'heater_fan hotend',
    'power_fan psu',
    'fan_generic cabinet',
    'fan'
  ])('maps %s to a fan', (name) => {
    expect(getKlipperType(name)).toBe('fan')
  })

  it.each([
    'temperature_sensor chamber',
    'temperature_probe bed_probe',
    'tmc2240 stepper_x',
    'z_thermal_adjust'
  ])('maps %s to a sensor', (name) => {
    expect(getKlipperType(name)).toBe('sensor')
  })

  it.each([
    'heater_generic hotend',
    'extruder',
    'extruder1'
  ])('maps %s to a heater', (name) => {
    expect(getKlipperType(name)).toBe('heater')
  })

  it('maps heater_bed to a bed, not the heater it resembles', () => {
    expect(getKlipperType('heater_bed')).toBe('bed')
  })

  it('returns an empty string for names it does not know, including empty', () => {
    expect(getKlipperType('led')).toBe('')
    expect(getKlipperType('probe')).toBe('')
    expect(getKlipperType('stepper_x')).toBe('')
    expect(getKlipperType('')).toBe('')
  })

  it('matches by prefix, case-sensitively', () => {
    expect(getKlipperType('fan_generic cabinet_fans')).toBe('fan')
    expect(getKlipperType('Fan')).toBe('')
    expect(getKlipperType('EXTRUDER')).toBe('')
  })
})
