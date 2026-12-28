import { describe, expect, it } from 'vitest'
import { LiveSync } from '../live-sync'
import { FITTED } from '../look/clips/examples'
import { plainLook } from '../look/clips/look'
import type { MachineState } from '../look/clips/state'
import { slideAt, tuningSettings } from '../tuning-slide'

/**
 * What Klipper's own generator makes of an M1's settings, run once (SweepingVibrationsTestGenerator, 47 to 67 Hz, 2 Hz a second):
 * millimetres from the place, every tenth of a second. The vibration that is measured is in it, a few hundredths of a millimetre.
 */
const GENERATOR = [0, 2.1, 8.1, 14.9, 17.9, 16.9, 11.9, 2.9, -7.9, -14.9, -17.9, -16.8, -11.8, -2.8, 8.0, 15.0, 17.9, 16.9, 11.8, 2.8, -7.9, -14.9, -17.9, -16.8, -11.7, -2.7, 7.9, 14.9, 18.0, 16.9, 11.8]
/** The same from 9 s on, where that sweep is at 65 Hz; and of the full one of Y (45 to 115 Hz) from 22.5 s on, at 90 Hz. */
const LATE = [11.8, 2.9, -7.9, -14.8, -17.9, -16.8, -11.8, -2.8, 8.0, 14.9, 17.9]
const AT_90_HZ = [-14.9, -17.8, -16.8, -11.8, -2.7, 8.0, 14.9, 17.9, 16.9, 11.9, 2.9, -7.9, -14.9]

const pose = { x: 100, y: 100, z: 20, led: false, progress: 0 }
const START = 10_000
/** The lines run ahead of the motion; so long after the first one the slide begins here. */
const LAG = 700
/** A printer that tunes one axis from `first` Hz on, drawn every 10 ms; `reported`: it says four times a second where its head is. */
function tune (sync: LiveSync, { axis = 'x' as 'x' | 'y', first = 47, last = 67, at = START, lag = LAG, reported = false } = {}) {
  const i = axis === 'x' ? 0 : 1
  const whole = (last - first) / 2
  const real = (t: number) => slideAt(Math.min(whole, (t - at - lag) / 1000))
  const drawn: Array<{ t: number, x: number, y: number }> = []
  let shaking = null as MachineState['shaking']
  for (let t = at; t < at + lag + whole * 1000 + 1500; t += 10) {
    // Two lines a second, each whole frequency; the last ones come before their motion does.
    const hz = Math.min(last, first + Math.floor((t - at) / 500))
    const next: MachineState['shaking'] = t - at < whole * 1000 + 300 ? { axis, hz, first } : null
    if (next?.hz !== shaking?.hz || !next !== !shaking) sync.setMachine({ ...FITTED, activity: 'moving', shaking: next }, t)
    shaking = next
    if (reported && (t - at) % 250 === 130) {
      const live: [number, number, number] = [100, 100, 20]
      live[i] += real(t)
      const moving = t > at + lag && t < at + lag + whole * 1000
      sync.observe({ at: t, live, velocity: moving ? 80 : 0, extruderVelocity: 0, target: live, speedFactor: 1, filePosition: null })
    }
    const { x, y } = sync.frame(t).drawn
    drawn.push({ t, x: x! - 100, y: y! - 100 })
  }
  return { drawn, real, off: (t: number) => drawn.find(d => d.t >= t)! }
}
/** A page that hears nothing of where the head is, but the place it was sent to. */
const fresh = () => {
  const sync = new LiveSync()
  sync.setPose(pose)
  sync.setMachine({ ...FITTED, activity: 'moving' }, START - 500)
  sync.frame(START - 300)
  return sync
}

describe('the toolhead while the resonance is tuned', () => {
  it('goes the way Klipper’s generator sends it, X and Y, within half a millimetre', () => {
    for (const axis of ['x', 'y'] as const) {
      const { off } = tune(fresh(), { axis })
      const other = axis === 'x' ? 'y' : 'x'
      GENERATOR.forEach((mm, k) => {
        expect(Math.abs(off(START + LAG + k * 100)[axis] - mm)).toBeLessThan(0.5)
        expect(Math.abs(off(START + LAG + k * 100)[other])).toBeLessThan(0.01)
      })
      LATE.slice(0, 10).forEach((mm, k) => expect(Math.abs(off(START + LAG + 9000 + k * 100)[axis] - mm)).toBeLessThan(0.5))
    }
  })

  it('slides at the same pace whatever the frequency: 1.2 s to and fro at 47 Hz and at 90', () => {
    const { off } = tune(fresh(), { axis: 'y', first: 45, last: 115 })
    AT_90_HZ.forEach((mm, k) => expect(Math.abs(off(START + LAG + 22_500 + k * 100).y - mm)).toBeLessThan(0.5))
    for (const from of [1000, 22_500]) for (let k = 0; k < 12; k++) expect(off(START + LAG + from + k * 100).y).toBeCloseTo(off(START + LAG + from + 1200 + k * 100).y, 1)
  })

  it('does X, goes back to the middle, and does Y', () => {
    const sync = fresh()
    const x = tune(sync)
    const at = x.drawn.at(-1)!.t + 1000
    expect(Math.abs(x.drawn.at(-1)!.x)).toBeGreaterThan(10)
    const y = tune(sync, { axis: 'y', first: 64, last: 84, at })
    // Before the slide of Y begins the head stands at the place.
    expect(Math.hypot(y.off(at + LAG - 50).x, y.off(at + LAG - 50).y)).toBeLessThan(0.1)
    expect(Math.max(...y.drawn.filter(d => d.t > at + LAG).map(d => Math.abs(d.x)))).toBeLessThan(0.1)
    expect(Math.max(...y.drawn.map(d => d.y))).toBeGreaterThan(17.5)
  })

  it('a sweep that isn’t trusted is done again, the whole of it: from the middle once more', () => {
    const sync = fresh()
    const { drawn } = tune(sync)
    const at = drawn.at(-1)!.t + 500
    const { off } = tune(sync, { first: 30, last: 90, at })
    expect(Math.abs(off(at + LAG - 50).x)).toBeLessThan(0.1)
    GENERATOR.slice(0, 12).forEach((mm, k) => expect(Math.abs(off(at + LAG + k * 100).x - mm)).toBeLessThan(0.5))
  })

  it('stands still when the stored values are used again', () => {
    const sync = fresh()
    for (let t = START; t < START + 5000; t += 50) {
      sync.setMachine({ ...FITTED, activity: 'moving', shaking: null }, t)
      expect(sync.frame(t).drawn).toMatchObject({ x: 100, y: 100 })
    }
  })

  it('never jumps, also when a new frequency is said or a report comes', () => {
    for (const reported of [false, true]) {
      const { drawn } = tune(fresh(), { reported, lag: reported ? 1150 : LAG })
      drawn.slice(1).forEach((d, k) => expect(Math.hypot(d.x - drawn[k].x, d.y - drawn[k].y)).toBeLessThan(2))
    }
  })

  it('stays where it has stopped, until it is sent somewhere', () => {
    for (const reported of [false, true]) {
      const sync = fresh()
      const { drawn, real } = tune(sync, { reported })
      const stopped = drawn.at(-1)!
      expect(Math.abs(stopped.x - real(Infinity))).toBeLessThan(0.7)
      // The commanded place comes later; it is the same.
      sync.setPose({ ...pose, x: 100 + real(Infinity) })
      for (let t = stopped.t; t < stopped.t + 8000; t += 200) expect(Math.abs(sync.frame(t).drawn.x! - 100 - real(Infinity))).toBeLessThan(0.7)
      sync.setPose({ ...pose, x: 30 })
      sync.observe({ at: stopped.t + 9000, live: [30, 100, 20], velocity: 0, extruderVelocity: 0, target: [30, 100, 20], speedFactor: 1, filePosition: null })
      expect(sync.frame(stopped.t + 10_000).drawn.x).toBeCloseTo(30, 0)
    }
  })

  it('is in step with the head the printer reports, however late that began', () => {
    for (const lag of [300, 900, 1250, 1500]) {
      const { drawn, real } = tune(fresh(), { reported: true, lag })
      const after = drawn.filter(d => d.t > START + lag + 3000 && d.t < START + lag + 9800)
      expect(Math.max(...after.map(d => Math.abs(d.x - real(d.t))))).toBeLessThan(1.5)
    }
  })

  it('begins with the printer: it stands as long as that is reported to stand, and is in step within a second', () => {
    // A real one says only what changes: one report that it stands, then nothing until it moves.
    for (const lag of [400, 750, 1100, 1500]) {
      const sync = fresh()
      const real = (t: number) => slideAt((t - START - lag) / 1000)
      // From the end of X back to the middle, while the first line of Y is there already.
      const place = (t: number): [number, number, number] => [100 + 18 * Math.max(0, 1 - (t - START) / 200), 100 + real(t), 20]
      sync.observe({ at: START - 100, live: place(START), velocity: 0, extruderVelocity: 0, target: [100, 100, 20], speedFactor: 1, filePosition: null })
      const off: Array<{ t: number, mm: number }> = []
      for (let t = START; t < START + lag + 4000; t += 10) {
        if (t === START || (t - START) % 500 === 0) sync.setMachine({ ...FITTED, activity: 'moving', shaking: { axis: 'y', hz: 64 + (t - START) / 500, first: 64 } }, t)
        const stands = t - START > 200 && t < START + lag
        if ((t - START) % 250 === 130 && !(stands && t - START > 500)) sync.observe({ at: t, live: place(t), velocity: stands ? 0 : 90, extruderVelocity: 0, target: [100, 100, 20], speedFactor: 1, filePosition: null })
        const { y } = sync.frame(t).drawn
        if (t < START + lag) expect(Math.abs(y! - 100)).toBeLessThan(0.5)
        else off.push({ t: t - START - lag, mm: Math.abs(y! - 100 - real(t)) })
      }
      expect(Math.max(...off.filter(o => o.t > 1000).map(o => o.mm))).toBeLessThan(1)
    }
  })

  it('with less motion the head stands at its place', () => {
    const sync = fresh()
    sync.clips.reducedMotion = true
    const { drawn } = tune(sync)
    expect(Math.max(...drawn.map(d => Math.hypot(d.x, d.y)))).toBeLessThan(0.01)
  })

  it('an emergency stop ends it at once: nothing slides on by itself', () => {
    const sync = fresh()
    sync.setMachine({ ...FITTED, activity: 'moving', shaking: { axis: 'x', hz: 47, first: 47 } }, START)
    sync.frame(START + 1500)
    sync.setMachine({ ...FITTED, activity: 'stopped', shaking: { axis: 'x', hz: 50, first: 47 } }, START + 1510)
    expect(sync.tuning.moving).toBe(false)
    // The picture is held where it was drawn (look.hold); a word of a sweep that still comes begins nothing.
    expect(sync.clips.frame(START + 1600, plainLook()).look.hold).toBe(true)
    sync.setMachine({ ...FITTED, activity: 'stopped', shaking: { axis: 'x', hz: 51, first: 47 } }, START + 2000)
    expect(sync.tuning.moving).toBe(false)
  })

  it('takes place, acceleration and period from the printer’s own settings', () => {
    expect(tuningSettings({ probe_points: [[90, 80, 20]], sweeping_accel: 300, sweeping_period: 1 })).toEqual({ place: [90, 80], accel: 300, period: 1 })
    expect(tuningSettings({ probe_points: '\n100,100, 20' }).place).toEqual([100, 100])
    expect(tuningSettings(undefined)).toEqual({ place: [100, 100], accel: 400, period: 1.2 })
    // Klipper's older way, without a slide.
    expect(slideAt(0.9, { accel: 400, period: 0 })).toBe(0)
  })
})
