import { describe, it, expect, vi } from 'vitest'
import {
  leanSubscription,
  objectsToShape,
  shapeQuery,
  subscribeLean,
  fetchHeavyFields,
  COMMANDS_QUERY,
  HEAVY_FIELDS_QUERY,
  bluetoothSettings,
  stillLoading
} from '../lean-subscribe'

// The object list Newt's Klipper gave on 10 Dec, trimmed to one of each kind.
const OBJECTS = [
  'webhooks', 'configfile', 'gcode', 'mcu', 'mcu rpi', 'mcu toolhead', 'heaters', 'heater_bed', 'extruder',
  'muon_hotend extruder', 'toolhead', 'print_stats', 'virtual_sdcard', 'system_stats', 'tmc_driver_monitor',
  'z_power', 'temperature_sensor toolhead_fan_air', 'gcode_macro LED_MODE', 'motion_report'
]

const FIELDS: Record<string, string[]> = {
  mcu: ['mcu_version', 'last_stats', 'mcu_constants'],
  'mcu rpi': ['mcu_version', 'last_stats'],
  'mcu toolhead': ['mcu_version', 'last_stats'],
  heater_bed: ['temperature', 'target', 'power', 'pid_profile', 'control_stats'],
  extruder: ['temperature', 'target', 'power', 'can_extrude', 'control_stats'],
  'muon_hotend extruder': ['temperature', 'target', 'control_stats'],
  toolhead: ['homed_axes', 'position', 'print_time', 'estimated_print_time', 'stalls', 'max_velocity'],
  z_power: ['state', 'z', 'xy_allowed', 'current', 'power', 'present_ratio', 'last_pgood_glitch_age']
}

describe('the Bluetooth subscription (KAN-9668)', () => {
  it('leaves out the diagnostics objects and the once-fetched G-code list', () => {
    const subscription = leanSubscription(OBJECTS, FIELDS)
    expect(subscription).not.toHaveProperty('system_stats')
    expect(subscription).not.toHaveProperty('tmc_driver_monitor')
    expect(subscription).not.toHaveProperty('gcode')
  })

  it('subscribes to configfile without its ~290 KB config and settings', () => {
    expect(leanSubscription(OBJECTS, FIELDS).configfile).toEqual(['save_config_pending', 'save_config_pending_items', 'warnings'])
    expect(HEAVY_FIELDS_QUERY).toContain('configfile=config,settings')
    // The commands by themselves and first: a page without them has no print modes (KAN-13768).
    expect(HEAVY_FIELDS_QUERY).not.toContain('gcode')
    expect(COMMANDS_QUERY).toContain('gcode=commands')
  })

  it('leaves out the fields that change on every update, and keeps the rest', () => {
    const subscription = leanSubscription(OBJECTS, FIELDS)
    expect(subscription.toolhead).toEqual(['homed_axes', 'position', 'max_velocity'])
    expect(subscription.mcu).toEqual(['mcu_version', 'mcu_constants'])
    expect(subscription['mcu rpi']).toEqual(['mcu_version'])
    expect(subscription.heater_bed).toEqual(['temperature', 'target', 'power', 'pid_profile'])
    expect(subscription['muon_hotend extruder']).toEqual(['temperature', 'target'])
    expect(subscription.z_power).toEqual(['state', 'z', 'xy_allowed'])
  })

  it('subscribes to every other object whole', () => {
    const subscription = leanSubscription(OBJECTS, FIELDS)
    for (const name of ['webhooks', 'heaters', 'print_stats', 'virtual_sdcard', 'temperature_sensor toolhead_fan_air', 'gcode_macro LED_MODE', 'motion_report']) {
      expect(subscription[name]).toBeNull()
    }
  })

  it('subscribes a shaped object whole when its field names are unknown, so nothing is lost', () => {
    const subscription = leanSubscription(OBJECTS, {})
    expect(subscription.toolhead).toBeNull()
    expect(subscription.heater_bed).toBeNull()
  })

  it('asks only for the objects it shapes, names encoded', () => {
    expect(objectsToShape(OBJECTS).sort()).toEqual(Object.keys(FIELDS).sort())
    expect(shapeQuery(OBJECTS)).toContain('mcu%20rpi')
    expect(shapeQuery(['webhooks', 'print_stats'])).toBeNull()
  })

  it('subscribes with the asked field names', async () => {
    const subscribe = vi.fn()
    const query = vi.fn(async () => Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, Object.fromEntries(v.map(f => [f, 0]))])))
    await subscribeLean(OBJECTS, { query, subscribe })
    expect(query).toHaveBeenCalledTimes(1)
    expect(subscribe).toHaveBeenCalledWith(leanSubscription(OBJECTS, FIELDS))
  })

  it('still subscribes when the ask fails, with the shaped objects whole', async () => {
    const subscribe = vi.fn()
    await subscribeLean(OBJECTS, { query: vi.fn(async () => { throw new Error('403') }), subscribe })
    expect(subscribe).toHaveBeenCalledWith(leanSubscription(OBJECTS, {}))
  })

  it('KAN-13768: what has not come yet is still loading, not missing', () => {
    expect(stillLoading({ socket: { acceptingNotifications: false } })).toBe(true)
    expect(stillLoading({ socket: { acceptingNotifications: true } })).toBe(false)
    bluetoothSettings.pending = true
    expect(stillLoading({ socket: { acceptingNotifications: true } })).toBe(true)
    bluetoothSettings.pending = false
  })

  it('tries the heavy fields again before giving up', async () => {
    const status = { configfile: { settings: {} } }
    const query = vi.fn()
      .mockRejectedValueOnce(new Error('dropped'))
      .mockResolvedValueOnce(status)
    expect(await fetchHeavyFields({ query }, 3, 0)).toBe(status)
    expect(query).toHaveBeenCalledWith(HEAVY_FIELDS_QUERY)
    expect(await fetchHeavyFields({ query: vi.fn().mockRejectedValue(new Error('no')) }, 2, 0)).toBeNull()
  })
})
