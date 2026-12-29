import { LiveSync, MAX_TRACE, PlateTrace } from '../live-sync'
import { motionPathFrom, type Vec3 } from '../motion'
import { FITTED } from '../look/clips/examples'
import { plainLook } from '../look/clips/look'

const file = motionPathFrom([
  { x: 80, y: 90, z: 0.3, filePosition: 100 },
  { x: 120, y: 90, z: 0.3, e: 2, filePosition: 200 }
])
function start (activity: 'preparing' | 'printing' = 'preparing') {
  const sync = new LiveSync()
  sync.setPath(file)
  sync.setPose({ x: 199, y: 0.9, z: 7, led: false, progress: 0 })
  sync.setMachine({ ...FITTED, activity }, 0)
  sync.setUsed(0)
  sync.frame(0)
  return sync
}

// Absolute XY, relative E. Sample on one continuous clock, so reports can straddle corners.
const moves = [
  [139, 0.9, 35.92, 333], [139, 2.5, 0.96, 333], [199, 2.5, 35.92, 333],
  [199, 4.8, 0.86, 333], [136, 4.8, 63 * 0.30, 333], [136, 6.8, 0, 333], [199, 6.8, 63 * 0.37, 600]
]
function drive (sync: LiveSync, z: number) {
  let x = 199
  let y = 0.9
  let used = 0
  let at = 0
  let begin = 0
  for (const [tx, ty, e, feed] of moves) {
    const velocity = feed / 60
    const ms = Math.hypot(tx - x, ty - y) / velocity * 1000
    for (; at < begin + ms; at += 250) {
      const k = (at - begin) / ms
      const live: Vec3 = [x + (tx - x) * k, y + (ty - y) * k, z]
      sync.setUsed(used + k * e)
      sync.observe({ at, live, velocity, extruderVelocity: e * 1000 / ms, target: [tx, ty, z], speedFactor: 1, filePosition: 0 })
      sync.frame(at)
    }
    x = tx
    y = ty
    begin += ms
    used += e
  }
  return { at, used }
}

describe('M1 start code', () => {
  it.each([0.9, 1.05])('keeps all four ribbons in order and at their own cross sections at Z %s', z => {
    const sync = start()
    const { at } = drive(sync, z)
    const { positions: p, count, sizes } = sync.trace
    expect(sync.clips.last?.purging).toBe(true)
    let last = -1
    for (const [y, from, to, width] of [[0.9, 199, 139, 1.6], [2.5, 139, 199, 1.6], [4.8, 199, 136, 1], [6.8, 136, 199, 1]]) {
      const row = Array.from({ length: count }, (_, i) => i).filter(i => p[i * 6 + 1] === Math.fround(y) && p[i * 6 + 4] === Math.fround(y))
      expect(row.length).toBeGreaterThan(20)
      expect(row[0]).toBeGreaterThan(last)
      last = row[row.length - 1]
      expect(Math.abs(p[row[0] * 6] - from)).toBeLessThan(2.51)
      expect(Math.abs(p[last * 6 + 3] - to)).toBeLessThan(2.51)
      for (const i of row) {
        expect(p[i * 6 + 5]).toBeCloseTo(0.9)
        expect(sizes[i * 2]).toBeCloseTo(width)
        expect(sizes[i * 2 + 1]).toBeCloseTo(0.9)
      }
    }
    sync.observe({ at, live: [199, 6.8, 7], target: [199, 6.8, 7], extruderVelocity: 0, velocity: 0, filePosition: 0, speedFactor: 1 })
    expect(sync.trace.count).toBe(count)
  })

  it('drops sizes with the corresponding oldest positions', () => {
    const trace = new PlateTrace()
    for (let i = 0; i <= MAX_TRACE + 1; i++) trace.add([i, 0, 0.9], 1, i < MAX_TRACE / 2 ? 1.6 : 1, 0.9)
    expect(trace.sizes[0]).toBe(1)
    expect(trace.sizes[trace.count * 2 - 1]).toBeCloseTo(0.9)
  })

  it('aims at the glass above the back runs and returns', () => {
    const sync = start()
    const { at } = drive(sync, 0.9)
    const watch = sync.clips.frame(at, plainLook()).look.watch!
    expect(watch.at![0]).toBeCloseTo(67.5)
    expect(watch.at![1]).toBeCloseTo(-70, 0)
    expect(watch.at![2]).toBeCloseTo(-86, 0)
    sync.frame(at + 1000)
    expect(sync.clips.frame(at + 3500, plainLook()).look.watch).toBeNull()
  })
})
