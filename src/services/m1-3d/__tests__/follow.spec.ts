import { describe, expect, it } from 'vitest'
import { placeAccurate } from '../klipper-map'
import { LiveSync } from '../live-sync'
import { modelPose } from '../pose'
import { PlacementSmoother } from '../smooth-placement'
import { FITTED } from '../look/clips/examples'

/**
 * How closely the drawn toolhead follows the real one, over a simulated printer that reports as Klipper and Moonraker do: the
 * head's own place four times a second, everything else (toolhead.position with it) gathered for a second by the page.
 */
type V3 = [number, number, number]
const START: V3 = [40, 90, 30]
/** Klipper gathers so much before the first step, ms; and the way to the printer and back. */
const [BUFFER_MS, WAY_MS] = [250, 20]

interface Run { starts: number, worst: number, ends: number, back: number }
function run ({ to, speed, order = false, phase = 90, ways = [to] }: { to: V3, speed: number, order?: boolean, phase?: number, ways?: V3[] }): Run {
  const sync = new LiveSync()
  const smoother = new PlacementSmoother()
  const [asked, begin] = [2000, 2000 + WAY_MS + BUFFER_MS]
  const legs = ways.map((w, i) => { const a = i ? ways[i - 1] : START; return { a, w, ms: Math.hypot(...w.map((v, k) => v - a[k])) / speed * 1000 } })
  const all = legs.reduce((s, l) => s + l.ms, 0)
  const real = (t: number): V3 => {
    let left = t - begin
    if (left <= 0) return START
    for (const { a, w, ms } of legs) {
      if (left < ms) return a.map((v, k) => v + (w[k] - v) * left / ms) as V3
      left -= ms
    }
    return to
  }
  const drawnAt = (t: number) => {
    const f = sync.frame(t)
    return smoother.step(placeAccurate(f.drawn), { headX: true, headZ: true, z: true }, t)
  }
  const model = (p: V3) => placeAccurate(modelPose({ position: p, homed: 'xyz', lights: false, progress: 0 }))
  const wayX = model(to).headX - model(START).headX
  const mm = (to[0] - START[0]) / wayX
  sync.setPose(modelPose({ position: START, homed: 'xyz', lights: false, progress: 0 }))
  let target = START
  let [starts, worst, ends, back, last] = [Infinity, 0, 0, 0, 0]
  for (let t = 0; t < begin + all + 2500; t += 16) {
    if (Math.floor((t - 16) / 1000) !== Math.floor(t / 1000)) {
      target = t >= asked + WAY_MS ? to : START
      sync.setPose(modelPose({ position: target, homed: 'xyz', lights: false, progress: 0 }))
    }
    if (order && t >= asked && t - 16 < asked) sync.order(ways.map(to => ({ to, speed })), t)
    if (Math.floor((t - 16 - phase) / 250) !== Math.floor((t - phase) / 250)) {
      const then = t - WAY_MS
      const moving = then > begin && then < begin + all
      // Klipper says nothing while nothing changes.
      if (moving || then - 250 < begin + all) sync.observe({ at: t, live: real(then), velocity: moving ? speed : 0, extruderVelocity: 0, target, speedFactor: 1, filePosition: null })
    }
    const x = (drawnAt(t).headX - model(START).headX) * mm
    const off = Math.abs(x - (real(t)[0] - START[0]))
    if (starts === Infinity && Math.abs(x) > 1) starts = t - begin
    worst = Math.max(worst, off)
    if (off > 1) ends = t - (begin + all)
    back = Math.max(back, (last - x) * Math.sign(to[0] - START[0]))
    last = x
  }
  return { starts, worst: Math.round(worst), ends, back: Math.round(back * 10) / 10 }
}
/** The worst of five moments a report may fall on. */
function worst (to: V3, speed: number, order: boolean): Run {
  const all = [0, 60, 120, 180, 240].map(phase => run({ to, speed, phase, order }))
  const most = (k: keyof Run) => Math.max(...all.map(r => r[k]))
  return { starts: most('starts'), worst: most('worst'), ends: most('ends'), back: most('back') }
}

describe('the drawn toolhead follows the real one', () => {
  const MOVES: Array<[string, V3, number]> = [['50 mm at 100 mm/s', [90, 90, 30], 100], ['20 mm at 100 mm/s', [60, 90, 30], 100], ['140 mm at 200 mm/s', [180, 90, 30], 200]]
  it.each(MOVES)('%s, sent from this page: with the real one, forward only, and there with it', (_, to, speed) => {
    const r = worst(to, speed, true)
    expect(r.starts).toBeLessThan(0)
    expect(r.worst).toBeLessThan(speed * 0.18)
    expect(r.ends).toBeLessThan(250)
    expect(r.back).toBeLessThan(0.05)
  })

  it.each(MOVES)('%s, from somewhere else: from the first report on, and never the wrong way', (_, to, speed) => {
    const r = worst(to, speed, false)
    expect(r.starts).toBeLessThan(290)
    expect(r.ends).toBeLessThan(560)
    expect(r.back).toBeLessThan(1)
  })

  /** What is drawn after an order, with these reports of the printer: [ms after the order, X, speed]. */
  const drawn = (said: Array<[number, number, number]>, at: number[], halt = Infinity) => {
    const sync = new LiveSync()
    sync.setPose(modelPose({ position: START, homed: 'xyz', lights: false, progress: 0 }))
    const report = (t: number, x: number, velocity: number) => sync.observe({ at: t, live: [x, 90, 30], velocity, extruderVelocity: 0, target: START, speedFactor: 1, filePosition: null })
    report(0, START[0], 0)
    sync.frame(990)
    const out: number[] = []
    for (let t = 1000; t < 4000; t += 10) {
      if (t === 1000) sync.order([{ to: [90, 90, 30], speed: 100 }], t)
      if (t - 1000 === halt) sync.order('halt', t)
      for (const [ms, x, v] of said) if (t - 1000 === ms) report(t, x, v)
      const f = sync.frame(t)
      if (at.includes(t - 1000)) out.push(Math.round(f.pose.x!))
    }
    return out
  }

  it('goes back to where the printer is when that doesn’t move', () => {
    expect(drawn([], [500, 2500])).toEqual([84, 40])
  })

  it('stops where the printer stops, before a limit or something in its way', () => {
    expect(drawn([[400, 52, 100], [650, 70, 0]], [2900])).toEqual([70])
  })

  it('a live drag that ends: it stops with the printer, not at the place it was dragged to', () => {
    const [soon, late] = drawn([[400, 52, 100], [650, 66, 0]], [900, 2900], 350)
    expect(soon).toBeLessThanOrEqual(70)
    expect(late).toBe(66)
  })

  it('orders nothing once the printer has been stopped, or when its place isn’t known', () => {
    const sync = new LiveSync()
    sync.setPose(modelPose({ position: START, homed: 'xyz', lights: false, progress: 0 }))
    sync.observe({ at: 0, live: START, velocity: 0, extruderVelocity: 0, target: START, speedFactor: 1, filePosition: null })
    sync.setMachine({ ...FITTED }, 0)
    sync.order([{ to: [90, 90, 30], speed: 100 }], 100)
    expect(sync.frame(300).pose.x).toBeGreaterThan(50)
    sync.setMachine({ ...FITTED, activity: 'stopped' }, 310)
    sync.order([{ to: [90, 90, 30], speed: 100 }], 320)
    expect(sync.frame(2000).pose.x).toBe(START[0])
  })

  it('over the wiper it stays there: round and round in 9 by 2 mm, faster than the reports can tell', () => {
    // NOZZLE_WIPE_SMART: about 100, 13.5, at 2000 mm a minute.
    const corners: V3[] = [[104.5, 12.5, 3.1], [104.5, 14.5, 3.1], [95.5, 14.5, 3.1], [95.5, 12.5, 3.1]]
    for (const phase of [0, 70, 140, 210]) {
      const sync = new LiveSync()
      sync.setPose(modelPose({ position: corners[3], homed: 'xyz', lights: false, progress: 0 }))
      const at = (t: number): V3 => {
        let left = (t / 1000 * 33.3) % 22
        for (let i = 0; ; i = (i + 1) % 4) {
          const [a, b] = [corners[(i + 3) % 4], corners[i]]
          const far = Math.hypot(b[0] - a[0], b[1] - a[1])
          if (left <= far) return [a[0] + (b[0] - a[0]) * left / far, a[1] + (b[1] - a[1]) * left / far, 3.1]
          left -= far
        }
      }
      for (let t = 0; t < 8000; t += 10) {
        if (t % 250 === phase) sync.observe({ at: t, live: at(t), velocity: 33.3, extruderVelocity: 0, target: corners[0], speedFactor: 1, filePosition: null })
        const { x, y } = sync.frame(t).drawn
        if (t < 1000) continue
        expect(Math.abs(x! - 100)).toBeLessThan(6)
        expect(Math.abs(y! - 13.5)).toBeLessThan(2)
      }
    }
  })
})
