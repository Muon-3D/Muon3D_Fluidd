import { describe, expect, it } from 'vitest'
import { filamentGrams, grams, historyStatus } from '../measure'

describe('historyStatus', () => {
  it.each([
    ['completed', { kind: 'finished', text: 'Finished', tone: 'ok' }],
    ['in_progress', { kind: 'printing', text: 'Printing', tone: 'run' }],
    ['printing', { kind: 'printing', text: 'Printing', tone: 'run' }],
    ['klippy_shutdown', { kind: 'failed', text: 'Failed', tone: 'err' }],
    ['klippy_disconnect', { kind: 'failed', text: 'Failed', tone: 'err' }],
    ['server_exit', { kind: 'failed', text: 'Failed', tone: 'err' }],
    ['interrupted', { kind: 'failed', text: 'Failed', tone: 'err' }],
    ['error', { kind: 'failed', text: 'Failed', tone: 'err' }]
  ] as const)('%s reads as %j', (status, expected) => {
    expect(historyStatus(status)).toEqual(expected)
  })

  it('ignores filament figures except for a cancelled print', () => {
    expect(historyStatus('completed', 1, 100)).toEqual({ kind: 'finished', text: 'Finished', tone: 'ok' })
    expect(historyStatus('printing', 1, 100)).toEqual({ kind: 'printing', text: 'Printing', tone: 'run' })
  })

  it('says how far a cancelled print got, rounded and capped at 100%', () => {
    expect(historyStatus('cancelled', 420, 4200)).toEqual({ kind: 'stopped', text: 'Stopped at 10%', tone: 'err' })
    expect(historyStatus('cancelled', 1, 3).text).toBe('Stopped at 33%')
    expect(historyStatus('cancelled', 2, 3).text).toBe('Stopped at 67%')
    expect(historyStatus('cancelled', 5000, 4200).text).toBe('Stopped at 100%')
  })

  it('just says Stopped when the filament figures cannot give a share', () => {
    expect(historyStatus('cancelled').text).toBe('Stopped')
    expect(historyStatus('cancelled', 420).text).toBe('Stopped')
    expect(historyStatus('cancelled', undefined, 4200).text).toBe('Stopped')
    expect(historyStatus('cancelled', 420, undefined).text).toBe('Stopped')
    expect(historyStatus('cancelled', 0, 4200).text).toBe('Stopped')
    expect(historyStatus('cancelled', 420, 0).text).toBe('Stopped')
  })

  it('shows an unknown status as it is, case-sensitively', () => {
    expect(historyStatus('something_new')).toEqual({ kind: 'other', text: 'something_new', tone: 'off' })
    expect(historyStatus('Completed')).toEqual({ kind: 'other', text: 'Completed', tone: 'off' })
    expect(historyStatus('')).toEqual({ kind: 'other', text: '', tone: 'off' })
  })
})

describe('grams', () => {
  it('is zero for no filament', () => {
    expect(grams(0)).toBe(0)
    expect(grams(0, { filament_diameter: 2.85, filament_density: 1.27 })).toBe(0)
  })

  it('defaults to 1.75 mm PLA at 1.24 g/cm³', () => {
    expect(grams(1000)).toBeCloseTo(2.9825, 3)
    expect(grams(1000, {})).toBeCloseTo(2.9825, 3)
  })

  it('uses the slicer diameter and density when said', () => {
    expect(grams(1000, { filament_diameter: 2.85, filament_density: 1.27 })).toBeCloseTo(8.1018, 3)
  })

  it('falls back to the defaults for zero or missing diameter and density', () => {
    expect(grams(1000, { filament_diameter: 0, filament_density: 0 })).toBeCloseTo(2.9825, 3)
    expect(grams(1000, { filament_diameter: 2.85 })).toBeCloseTo(grams(1000, { filament_diameter: 2.85, filament_density: 1.24 }), 10)
  })
})

describe('filamentGrams', () => {
  it('scales the slicer weight by the share of the planned length used', () => {
    expect(filamentGrams(6900, { filament_weight_total: 40, filament_total: 13800 })).toEqual({ grams: 20, estimated: false })
    expect(filamentGrams(13800, { filament_weight_total: 40, filament_total: 13800 })).toEqual({ grams: 40, estimated: false })
  })

  it('weighs nothing for no filament used, still on the slicer figure', () => {
    expect(filamentGrams(0, { filament_weight_total: 40, filament_total: 13800 })).toEqual({ grams: 0, estimated: false })
    expect(filamentGrams(0, undefined)).toEqual({ grams: 0, estimated: false })
  })

  it('estimates from length, flagged, when either slicer figure is missing or not positive', () => {
    for (const meta of [
      undefined,
      {},
      { filament_weight_total: 40 },
      { filament_total: 13800 },
      { filament_weight_total: 0, filament_total: 13800 },
      { filament_weight_total: 40, filament_total: 0 },
      { filament_weight_total: -40, filament_total: 13800 },
      { filament_weight_total: 40, filament_total: -13800 }
    ] as Array<Parameters<typeof filamentGrams>[1]>) {
      const out = filamentGrams(1000, meta)
      expect(out.estimated).toBe(true)
      expect(out.grams).toBeCloseTo(grams(1000, meta), 10)
    }
  })

  it('passes a custom diameter and density through to the estimate', () => {
    const meta = { filament_diameter: 2.85, filament_density: 1.27 }
    expect(filamentGrams(1000, meta).grams).toBeCloseTo(8.1018, 3)
  })
})
