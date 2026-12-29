import { describe, expect, it } from 'vitest'
import { LiveSync } from '../live-sync'
import { FITTED } from '../look/clips/examples'
import { motionPathFrom } from '../motion'

type V3 = [number, number, number]
/** A print of rings about the plate's middle, and an M1's purge line in front of it, which is in no file (PURGE_LINE). */
const FILE = motionPathFrom(Array.from({ length: 4000 }, (_, i) => {
  const [a, z] = [i / 100 * Math.PI * 2, 0.2 + Math.floor(i / 100) * 0.2]
  return { x: 100 + 40 * Math.cos(a), y: 90 + 40 * Math.sin(a), z, e: 1, f: 4800, filePosition: i * 30 + 1000 }
}))
const LANE = { x0: 70, x1: 130, y: 150 }

/** Four reports a second along these ways: where from, where to, how fast, and how much filament a second. */
function drive (sync: LiveSync, from: number, legs: Array<[V3, V3, number, number]>, filePosition = 900) {
  let t = from
  for (const [a, b, speed, e] of legs) {
    const far = Math.hypot(...b.map((v, i) => v - a[i]))
    for (let at = 0; at < far; at += speed / 4) {
      const live = a.map((v, i) => v + (b[i] - v) * at / far) as V3
      sync.observe({ at: t, live, velocity: speed, extruderVelocity: e, target: b, speedFactor: 1, filePosition })
      sync.frame(t)
      t += 250
    }
  }
  return t
}
const begun = () => {
  const sync = new LiveSync()
  sync.setPath(FILE)
  sync.setPose({ x: 70, y: 150, z: 0.15, led: false, progress: 0 })
  sync.setMachine({ ...FITTED, activity: 'printing' }, 0)
  return sync
}
const LINE: Array<[V3, V3, number, number]> = [
  [[LANE.x0, 150, 0.15], [LANE.x1, 150, 0.15], 13.3, 4.04],
  [[LANE.x1, 148, 0.15], [100, 148, 0.15], 10, 1.1]
]

describe('the purge line', () => {
  it('is laid where the printer draws it, as thick as that, and stays while the print grows beside it', () => {
    const sync = begun()
    const t = drive(sync, 1000, LINE)
    const lines = sync.trace.positions.slice(0, sync.trace.count * 6)
    const xs = Array.from(lines).filter((_, i) => i % 3 === 0)
    expect(Math.min(...xs)).toBeLessThan(LANE.x0 + 1)
    expect(Math.max(...xs)).toBeGreaterThan(LANE.x1 - 4)
    // Some 0.7 mm² along the first way, less on the way back: several times a print's line.
    expect(sync.trace.area).toBeGreaterThan(0.45)
    expect(sync.trace.area).toBeLessThan(0.75)
    const had = sync.trace.count
    // Then the file's own lines.
    drive(sync, t, [[[140, 90, 0.2], [139, 98.9, 0.2], 40, 2]], 1300)
    expect(sync.trace.count).toBe(had)
    expect(sync.frame(t + 400).printDone).toBeGreaterThan(0)
  })

  it('is said to be drawn only while it is', () => {
    const sync = begun()
    expect(sync.clips.last?.purging).toBe(false)
    const t = drive(sync, 1000, LINE)
    expect(sync.clips.last?.purging).toBe(true)
    sync.frame(t + 1000)
    expect(sync.clips.last?.purging).toBe(false)
    expect(sync.clips.words).toBe('Drawing the purge line on the plate.')
  })

  it('filament pushed out above the plate before the print is not on it', () => {
    const sync = begun()
    drive(sync, 1000, [[[20, 170, 12], [60, 170, 12], 20, 4]])
    expect(sync.trace.count).toBe(0)
    expect(sync.clips.last?.purging).toBe(false)
  })

  it('a print whose file isn’t known is not taken for a purge line', () => {
    const sync = begun()
    sync.setPath(null)
    drive(sync, 1000, LINE)
    expect(sync.trace.count).toBeGreaterThan(0)
    expect(sync.clips.last?.purging).toBe(false)
  })
})
