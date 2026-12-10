import { afterEach, describe, expect, it } from 'vitest'
import { noGoFromSettings } from '../safe-move'
import { bluetoothSettings } from '@/services/muon-ble/lean-subscribe'

// One notch, as the M1's printer.cfg declares it.
const SETTINGS = {
  bed_mesh: { no_go_region_1_min: [75, 0], no_go_region_1_max: [125, 34], no_go_boundary_tolerance: 10, no_go_traverse_z: 6 }
}

describe('the no-go regions every head move is planned with (KAN-9668)', () => {
  afterEach(() => { bluetoothSettings.pending = false })

  it('are unknown until the printer config has loaded', () => {
    expect(noGoFromSettings(undefined)).toBe('invalid')
    expect(noGoFromSettings({})).toBe('invalid')
  })

  it('are unknown over Bluetooth while the printer settings are still on their way, defaults or not', () => {
    bluetoothSettings.pending = true
    expect(noGoFromSettings(SETTINGS)).toBe('invalid')
    // The store's defaults: bed_mesh empty, which alone would read as "no notch at all".
    expect(noGoFromSettings({ bed_mesh: {}, printer: {} })).toBe('invalid')
  })

  it('are read from the settings once they have landed', () => {
    expect(noGoFromSettings(SETTINGS)).toEqual({ regions: [{ min: [75, 0], max: [125, 34] }], tolerance: 10, traverseZ: 6 })
    expect(noGoFromSettings({ bed_mesh: {} })).toBeNull()
  })
})
