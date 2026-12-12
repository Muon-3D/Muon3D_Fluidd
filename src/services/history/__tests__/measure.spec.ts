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

  it('says how far a cancelled print got, by filament used of the plan', () => {
    expect(historyStatus('cancelled', 420, 4200)).toEqual({ kind: 'stopped', text: 'Stopped at 10%', tone: 'err' })
    expect(historyStatus('cancelled', 1, 3).text).toBe('Stopped at 33%')
    expect(historyStatus('cancelled', 2, 3).text).toBe('Stopped at 67%')
  })

  it('caps a cancelled print at 100% when more was used than planned', () => {
    expect(historyStatus('cancelled', 5000, 4200).text).toBe('Stopped at 100%')
    expect(historyStatus('cancelled', 4200, 4200).text).toBe('Stopped at 100%')
  })

  it('just says Stopped when the share cannot be worked out', () => {
    expect(historyStatus('cancelled').text).toBe('Stopped')
    expect(historyStatus('cancelled', 420).text).toBe('Stopped')
    expect(historyStatus('cancelled', undefined, 4200).text).toBe('Stopped')
    expect(historyStatus('cancelled', 0, 4200).text).toBe('Stopped')
    expect(historyStatus('cancelled', 420, 0).text).toBe('Stopped')
  })

  it('ignores filament figures for every other status', () => {
    expect(historyStatus('completed', 1, 9999).text).toBe('Finished')
    expect(historyStatus('error', 1, 9999).text).toBe('Failed')
    expect(historyStatus('in_progress', 1, 9999).text).toBe('Printing')
  })

  it('shows an unknown status as it is, tone off', () => {
    expect(historyStatus('something_new')).toEqual({ kind: 'other', text: 'something_new', tone: 'off' })
    expect(historyStatus('Completed')).toEqual({ kind: 'other', text: 'Completed', tone: 'off' })
    expect(historyStatus('')).toEqual({ kind: 'other', text: '', tone: 'off' })
  })
})

describe('grams', () => {
  it('weighs a metre of default 1.75 mm PLA at about 3 g', () => {
    // pi * (1.75/2)^2 * 1.24 / 1000 per mm, x 1000 mm.
    expect(grams(1000)).toBeCloseTo(Math.PI * 0.875 ** 2 * 1.24, 10)
    expect(grams(1000)).toBeCloseTo(2.98, 1)
    expect(grams(0)).toBe(0)
  })

  it('uses the slicer diameter and density when it said them', () => {
    expect(grams(1000, { filament_diameter: 2.85, filament_density: 1.27 }))
      .toBeCloseTo(1000 * Math.PI * (2.85 / 2) ** 2 * 1.27 / 1000, 10)
    expect(grams(1000, { filament_diameter: 1.75, filament_density: 1.24 })).toBeCloseTo(grams(1000), 10)
  })

  it('falls back to 1.75 mm PLA for missing, zero or NaN slicer figures', () => {
    const fallback = grams(1000)
    expect(grams(1000, {})).toBe(fallback)
    expect(grams(1000, { filament_diameter: 0, filament_density: 0 })).toBe(fallback)
    expect(grams(1000, { filament_diameter: NaN, filament_density: NaN })).toBe(fallback)
    expect(grams(1000, undefined)).toBe(fallback)
  })

  it('scales linearly with the length', () => {
    expect(grams(2000)).toBeCloseTo(2 * grams(1000), 10)
    expect(grams(500)).toBeCloseTo(grams(1000) / 2, 10)
  })
})

describe('filamentGrams', () => {
  it('prefers the slicer weight, scaled by the share of the planned length used', () => {
    expect(filamentGrams(6900, { filament_weight_total: 40, filament_total: 13800 })).toEqual({ grams: 20, estimated: false })
    expect(filamentGrams(13800, { filament_weight_total: 40, filament_total: 13800 })).toEqual({ grams: 40, estimated: false })
    expect(filamentGrams(0, { filament_weight_total: 40, filament_total: 13800 })).toEqual({ grams: 0, estimated: false })
    expect(filamentGrams(99999, { filament_weight_total: 40, filament_total: 13800 }).grams).toBeCloseTo(40 * 99999 / 13800, 10)
  })

  it('falls back to the length estimate, flagged estimated, without both slicer figures', () => {
    for (const meta of [
      undefined,
      {},
      { filament_weight_total: 40 },
      { filament_total: 13800 },
      { filament_weight_total: 40, filament_total: 0 },
      { filament_weight_total: 0, filament_total: 13800 },
      { filament_weight_total: NaN, filament_total: 13800 }
    ] as const) {
      const out = filamentGrams(1000, meta)
      expect(out.estimated, JSON.stringify(meta)).toBe(true)
      expect(out.grams).toBeCloseTo(grams(1000), 10)
    }
  })

  it('is not estimated when nothing was used', () => {
    expect(filamentGrams(0)).toEqual({ grams: 0, estimated: false })
    expect(filamentGrams(0, {})).toEqual({ grams: 0, estimated: false })
    expect(filamentGrams(undefined as unknown as number)).toEqual({ grams: 0, estimated: false })
    expect(filamentGrams(NaN)).toEqual({ grams: 0, estimated: false })
  })

  it('passes the slicer diameter and density to the fallback estimate', () => {
    const meta = { filament_diameter: 2.85, filament_density: 1.27 }
    expect(filamentGrams(1000, meta)).toEqual({ grams: grams(1000, meta), estimated: true })
  })
})
