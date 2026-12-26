import { at, machine, player, reported } from './helpers'
import { MAP_MS, POINT_IN_MS } from '../mesh'

const planned: Array<[number, number]> = [[20, 20], [180, 20], [20, 160], [180, 160]]
const found = planned.map(([x, y], i) => ({ x, y, z: i * 0.05 }))
const measuring = (n: number, over = false) => machine({ mesh: { points: found.slice(0, n), planned, over } })

describe('measuring the plate', () => {
  it('shows where it will measure, and each point as it is found', () => {
    const p = player()
    p.set(reported({ m1_machine: { conditions: { plate_cleared: true } } }, { mesh: { points: [], planned, over: false } }), 0)
    expect(at(p, POINT_IN_MS).look.rings.map(r => r.fill)).toEqual([0, 0, 0, 0])
    expect(p.words).toBe('Measuring the plate, point by point.')
    p.set(measuring(1), 1000)
    const coming = at(p, 1000 + POINT_IN_MS / 2).look.rings.filter(r => r.fill === 1)
    p.set(measuring(2), 2000)
    const after = at(p, 2000 + POINT_IN_MS).look
    expect(after.rings.filter(r => r.fill === 1).map(r => [r.x, r.y])).toEqual([[20, 20], [180, 20]])
    expect(coming[0].amount).toBeLessThan(after.rings.filter(r => r.fill === 1)[0].amount)
    expect(after.heights).toBeNull()
  })

  it('lays the heights over the plate once all are found, low one way and high the other', () => {
    const p = player(measuring(3))
    p.set(measuring(4, true), 0)
    const half = at(p, MAP_MS / 2).look.heights!
    const whole = at(p, MAP_MS).look.heights!
    expect(half.amount).toBeLessThan(whole.amount)
    const colourAt = (c: number, r: number) => Array.from(whole.rgba.slice((r * whole.across + c) * 4, (r * whole.across + c) * 4 + 3))
    const [low, high] = [colourAt(2, 2), colourAt(whole.across - 3, whole.deep - 3)]
    expect(low[2]).toBeGreaterThan(low[0])
    expect(high[0]).toBeGreaterThan(high[2])
    // Within the glass, and faded out at its edge.
    expect([whole.x0, whole.y0, whole.x1, whole.y1]).toEqual([6, 6, 194, 174])
    expect(whole.rgba[3]).toBeLessThan(60)
    expect(p.words).toBe('The plate has been measured.')
  })

  it('takes the place of the page’s own marks, and fades when the measurement goes', () => {
    const p = player(measuring(4, true))
    const marked = () => ({ ...at(p, 0).look, rings: [{ x: 20, y: 20, size: 2.6, colour: [1, 1, 1] as [number, number, number], amount: 0.9, fill: 1 }] })
    expect(p.frame(0, marked()).look.rings).toHaveLength(4)
    p.set(machine(), 1000)
    expect(at(p, 1350).look.heights!.amount).toBeLessThan(0.62)
    expect(at(p, 1800).look).toMatchObject({ heights: null, rings: [] })
  })

  it('is all there at once with less motion', () => {
    const p = player()
    p.reducedMotion = true
    p.set(measuring(4, true), 0)
    expect(at(p, 0)).toMatchObject({ moving: false })
    expect(at(p, 0).look.heights!.amount).toBeCloseTo(0.62)
  })
})
