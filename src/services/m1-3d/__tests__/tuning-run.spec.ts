import { describe, expect, it } from 'vitest'
import type { ConsoleLine } from '../mesh-run'
import { shakingSeen, TUNING_SILENT_S } from '../tuning-run'

const line = (time: number, message: string): ConsoleLine => ({ time, message: `// ${message}` })
const sweep = (from: number, to: number, at: number) => Array.from({ length: to - from + 1 }, (_, i) => line(at + Math.floor(i / 2), `Testing frequency ${from + i} Hz`))
/** What an M1 writes at a print's start: X, worked out, then Y. */
const START = [
  line(10, 'FINETUNE_RESONANCE: sweeping, first request this Klipper session'),
  line(11, 'Disabled [input_shaper] for resonance testing'),
  ...sweep(31, 90, 11),
  line(41, 'Re-enabled [input_shaper]'), line(42, 'Calculating the best input shaper parameters for x axis'), line(48, 'Recommended shaper_type_x = ei, shaper_freq_x = 58.0 Hz'),
  ...sweep(45, 115, 50),
  line(86, 'Re-enabled [input_shaper]')
]
const at = (now: number, lines = START, busy = true) => shakingSeen(lines.filter(l => l.time! <= now), busy, now)

describe('the resonance being tuned', () => {
  it('from the first frequency to the last, X and then Y, and not while it is worked out', () => {
    expect(at(10.5)).toBeNull()
    for (let t = 11; t < 41; t++) expect(at(t)).toEqual({ axis: 'x', hz: 32 + (t - 11) * 2, first: 31 })
    expect([at(41), at(45), at(49)]).toEqual([null, null, null])
    for (let t = 50; t < 85; t++) expect(at(t)).toEqual({ axis: 'y', hz: 46 + (t - 50) * 2, first: 45 })
    expect(at(86)).toBeNull()
  })

  it('a sweep that isn’t trusted begins again: the full one has a first frequency of its own', () => {
    const again = [line(1, 'FINETUNE_RESONANCE: sweeping, requested'), ...sweep(47, 67, 2), line(13, 'FINETUNE_RESONANCE: X narrow sweep not trusted, the peak is at its edge: sweeping the full band'), ...sweep(30, 36, 14)]
    expect(at(12, again)).toEqual({ axis: 'x', hz: 67, first: 47 })
    expect(at(17, again)).toEqual({ axis: 'x', hz: 36, first: 30 })
  })

  it('is over when nothing more comes, or the printer does nothing', () => {
    expect(at(20)).not.toBeNull()
    expect(at(20 + TUNING_SILENT_S + 1, START.filter(l => l.time! <= 20))).toBeNull()
    expect(at(20, START, false)).toBeNull()
  })

  it('knows the axis from what is said, and says so when nobody does', () => {
    expect(at(7, [line(5, 'Testing axis y'), ...sweep(30, 33, 6)])!.axis).toBe('y')
    expect(at(7, [{ time: 5, message: 'SHAPER_CALIBRATE AXIS=Y' }, ...sweep(30, 33, 6)])!.axis).toBe('y')
    expect(at(7, sweep(30, 33, 6))!.axis).toBe('unknown')
  })

  it('stored values, nothing shakes: nothing is shown', () => {
    expect(at(3, [line(2, 'FINETUNE_RESONANCE: reusing stored calibration, 3 prints since the last sweep')])).toBeNull()
  })
})
