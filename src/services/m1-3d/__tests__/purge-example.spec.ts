import { purgeReports } from '@/dev/m1-stage/purge-reports'
import { axesAt, exampleOf, stateAt } from '../look/clips/examples'

const moves = [
  [139, 0.9, 35.92, 333], [139, 2.5, 0.96, 333], [199, 2.5, 35.92, 333],
  [199, 4.8, 0.86, 333], [136, 4.8, 63 * 0.30, 333], [136, 6.8, 0, 333], [199, 6.8, 63 * 0.37, 600]
]
describe('purge preview', () => {
  it('plays the back corner at five times speed, then lifts and prints, keeping the browser macro separately', () => {
    const e = exampleOf('purge')!
    const start = e.axes!.find(s => s.z === 0.9)!
    let t = start.at + start.ms!
    let here = axesAt(e, t)
    expect(here).toEqual({ x: 199, y: 0.9, z: 0.9 })
    expect(stateAt(e, t)).toMatchObject({ activity: 'preparing', filament: 'loaded' })
    for (const [x, y, , feed] of moves) {
      t += Math.hypot(x - here.x, y - here.y) * 12000 / feed
      here = axesAt(e, t)
      expect(here.x).toBeCloseTo(x)
      expect(here.y).toBeCloseTo(y)
      expect(here.z).toBeCloseTo(0.9)
    }
    expect(axesAt(e, e.purges!).z).toBe(7)
    expect(stateAt(e, e.purges!).activity).toBe('printing')
    expect(axesAt(exampleOf('purge-lane')!, 6100)).toEqual({ x: 130, y: 150, z: 0.15 })
  })

  it('reports cumulative filament, exact turns and no extrusion on the last crossover or lift', () => {
    const reports = purgeReports(exampleOf('purge')!)
    expect(reports[0].used).toBe(0)
    let used = 0
    for (const [x, y, e] of moves) {
      used += e
      const end = reports.find(r => r.live[0] === x && r.live[1] === y && r.live[2] === 0.9)!
      expect(end.used).toBeCloseTo(used)
      expect(end.extruderVelocity > 0).toBe(e > 0)
    }
    expect(reports[reports.length - 1]).toMatchObject({ live: [199, 6.8, 7], extruderVelocity: 0 })
    expect(purgeReports(exampleOf('purge-lane')!).some(r => r.used > 0)).toBe(true)
  })
})
