import { LiveSync, MAX_TRACE, PlateTrace } from '../live-sync'
import { motionPathFrom, type Vec3 } from '../motion'
import { stripSizes } from '../start-strip'
import { toolpathFrom } from '../toolpath'
import { SPOOL } from '../look/rig'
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
    const { at, used } = drive(sync, z)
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
    expect(sync.frame(at).reel).toBeCloseTo(used / SPOOL.wound, 1)
    sync.observe({ at, live: [199, 6.8, 7], target: [199, 6.8, 7], extruderVelocity: 0, velocity: 0, filePosition: 0, speedFactor: 1 })
    expect(sync.frame(at).reeling).toBe(false)
    expect(sync.trace.count).toBe(count)
  })

  it('keeps the physical widths before the file arrives without calling an unknown print a purge', () => {
    const sync = start()
    sync.setPath(null)
    drive(sync, 0.9)
    expect(sync.trace.sizes[0]).toBeCloseTo(1.6)
    expect(sync.trace.sizes[sync.trace.count * 2 - 2]).toBeCloseTo(1)
    expect(sync.clips.last?.purging).toBe(false)
  })

  it('does not rotate the reel to load inferred filament with reduced motion', () => {
    const sync = start()
    sync.clips.reducedMotion = true
    sync.setMachine({ ...FITTED, activity: 'preparing', filament: 'unsensed' }, 0)
    const before = sync.clips.frame(0, plainLook()).look.reel
    sync.observe({ at: 250, live: [199, 0.9, 0.9], target: [139, 0.9, 0.9], velocity: 5.55, extruderVelocity: 3, speedFactor: 1, filePosition: 0 })
    sync.setUsed(1)
    sync.frame(250)
    expect(sync.clips.frame(250, plainLook()).look).toMatchObject({ reel: before, strand: 1 })
  })

  it('drops sizes with the corresponding oldest positions', () => {
    const trace = new PlateTrace()
    for (let i = 0; i <= MAX_TRACE + 1; i++) trace.add([i, 0, 0.9], 1, i < MAX_TRACE / 2 ? 1.6 : 1, 0.9)
    expect(trace.sizes[0]).toBe(1)
    expect(trace.sizes[trace.count * 2 - 1]).toBeCloseTo(0.9)
  })

  it.each(['preparing', 'printing'] as const)('interpolates the count only while feeding during %s, even with no sensor', activity => {
    const sync = start(activity)
    sync.setMachine({ ...FITTED, activity, filament: 'unsensed' }, 0)
    const report = (at: number, rate: number) => sync.observe({ at, live: [190, 0.9, 0.9], target: [139, 0.9, 0.9], velocity: 5.55, extruderVelocity: rate, speedFactor: 1, filePosition: 0 })
    expect(sync.frame(200).reeling).toBe(false)
    report(250, 4)
    sync.setUsed(1)
    const a = sync.frame(250)
    const b = sync.frame(350)
    expect(b.reeling).toBe(true)
    expect(b.reel).toBeGreaterThan(a.reel)
    expect(b.reel).toBeLessThan(1 / SPOOL.wound)
    expect(sync.clips.frame(350, plainLook()).look).toMatchObject({ strand: 1, strandDoubt: false, hoseFilled: 1 })
    report(500, 0)
    const resting = sync.frame(500)
    expect(resting.reeling).toBe(false)
    expect(sync.frame(800).reel).toBe(resting.reel)
    sync.clips.reducedMotion = true
    report(1000, 4)
    sync.setUsed(4)
    expect(sync.frame(1100)).toMatchObject({ reeling: false, reel: resting.reel })
  })

  it('stops mid-pass even with a newer count and motion report', () => {
    const sync = start('printing')
    const report = (at: number) => sync.observe({ at, live: [199 - at / 200, 0.9, 0.9], target: [139, 0.9, 0.9], velocity: 5, extruderVelocity: 3, speedFactor: 1, filePosition: 0 })
    report(250)
    sync.setUsed(1)
    sync.frame(250)
    const before = sync.frame(350)
    sync.setMachine({ ...FITTED, activity: 'stopped' }, 350)
    report(500)
    sync.setUsed(2)
    expect(sync.frame(550)).toMatchObject({ reel: before.reel, moving: false, reeling: false, nib: null, pose: before.pose })
    expect(sync.trace.count).toBe(0)
  })

  it('finishes a counter increment, then rests through unchanged readings and a reset', () => {
    const sync = start()
    sync.setUsed(1)
    sync.frame(250)
    const end = sync.frame(500)
    expect(end.reel).toBeCloseTo(1 / SPOOL.wound, 6)
    expect(end.reeling).toBe(false)
    sync.setUsed(0)
    expect(sync.frame(750).reel).toBe(end.reel)
    sync.setUsed(null)
    expect(sync.frame(1000)).toMatchObject({ reeling: false, reel: end.reel })
  })

  it('does not override a run-out or spin through a pause or lost connection', () => {
    const sync = start()
    sync.clips.forget()
    sync.setMachine({ ...FITTED, filament: 'empty', activity: 'printing', runOut: true }, 0)
    sync.setUsed(1)
    expect(sync.frame(250).reeling).toBe(false)
    expect(sync.clips.frame(350, plainLook()).look.strand).toBe(0)
    for (const activity of ['paused', 'offline'] as const) {
      sync.setMachine({ ...FITTED, activity, heard: activity !== 'offline' }, 400)
      sync.setUsed(2)
      expect(sync.frame(500)).toMatchObject({ reel: 0, reeling: false })
    }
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

describe('a file that includes the M1 start code', () => {
  const job = [
    { x: 199, y: 0.9, z: 0.9, filePosition: 1 },
    ...moves.map(([x, y, e, f], i) => ({ x, y, e, f, filePosition: i + 2 })),
    { z: 7, filePosition: 9 },
    { x: 80, y: 90, z: 0.3, filePosition: 10 },
    { x: 120, y: 90, e: 2, filePosition: 11 }
  ]

  it('limits the dimensions sent to the renderer to the six extruding segments of this prefix', () => {
    const { positions } = toolpathFrom(job)
    expect(stripSizes(positions)).toEqual(new Float32Array([1.6, 0.9, 1.6, 0.9, 1.6, 0.9, 1, 0.9, 1, 0.9, 1, 0.9]))
    expect(stripSizes(positions.subarray(6))).toBeUndefined()
  })

  it('follows the file without double drawing the purge or treating the part as purge', () => {
    const sync = start()
    sync.setPath(motionPathFrom(job))
    const report = (at: number, live: Vec3, filePosition: number) => {
      sync.observe({ at, live, target: live, velocity: 5.55, extruderVelocity: 3, speedFactor: 1, filePosition })
      return sync.frame(at)
    }
    expect(report(250, [168, 0.9, 1.05], 2).nibSize).toEqual([1.6, 0.9])
    expect(sync.clips.last?.purging).toBe(true)
    expect(report(23000, [160, 4.8, 0.9], 6).nibSize).toEqual([1, 0.9])
    const part = report(46000, [100, 90, 0.3], 11)
    expect(part.nibSize).toBeUndefined()
    expect(part.printDone).toBe(6)
    expect(sync.clips.last?.purging).toBe(false)
    expect(sync.trace.count).toBe(0)
  })
})
