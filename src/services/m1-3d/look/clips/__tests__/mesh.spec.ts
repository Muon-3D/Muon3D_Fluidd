import { at, machine, player, reported } from './helpers'
import { GREY } from '../look'
import { MAP_MS, POINT_IN_MS, TIP_MS } from '../mesh'

const planned: Array<[number, number]> = [[20, 20], [180, 20], [20, 160], [180, 160]]
const found = planned.map(([x, y], i) => ({ x, y, z: i * 0.05 }))
/** A point found: a disc. Where nothing is known yet there is only a ring. */
const spot = (r: { fill: number }) => r.fill === 1
const grey = ([r, g, b]: number[]) => Math.max(r, g, b) - Math.min(r, g, b) < 0.12
const measuring = (n: number, over = false) => machine({ mesh: { points: found.slice(0, n), planned, over } })

describe('measuring the plate', () => {
  it('shows where it will measure, and each point as it is found', () => {
    const p = player()
    p.set(reported({ m1_machine: { conditions: { plate_cleared: true } } }, { mesh: { points: [], planned, over: false } }), 0)
    expect(at(p, POINT_IN_MS).look.rings.map(r => r.fill)).toEqual([0, 0, 0, 0])
    // No height is known anywhere: no colour that would say one.
    expect(at(p, POINT_IN_MS).look.rings.every(r => grey(r.colour))).toBe(true)
    expect(at(p, POINT_IN_MS).look.tip!.colour).toEqual(GREY)
    expect(p.words).toBe('Measuring the plate, touch by touch.')
    p.set(measuring(1), 1000)
    const coming = at(p, 1000 + POINT_IN_MS / 2).look.rings.filter(spot)
    p.set(measuring(2), 2000)
    const after = at(p, 2000 + POINT_IN_MS).look
    expect(after.rings.filter(spot).map(r => [r.x, r.y])).toEqual([[20, 20], [180, 20]])
    expect(coming[0].amount).toBeLessThan(after.rings.filter(spot)[0].amount)
    // The surface grows around what has been found: something by the first point, nothing where none has been.
    const alpha = (c: number, r: number) => after.heights!.rgba[(r * after.heights!.across + c) * 4 + 3]
    expect(alpha(3, 3)).toBeGreaterThan(150)
    expect(alpha(3, after.heights!.deep - 4)).toBeLessThan(40)
  })

  it('lights each touch up at the nozzle, at once, in the colour of its height, and is grey again on the way to the next', () => {
    const p = player(measuring(0))
    // The first is all there is: level. The fourth is 0.15 higher than the first.
    p.set(measuring(1), 1000)
    const first = at(p, 1001).look.tip!
    const spotted = (n: number, t: number) => at(p, t).look.rings.filter(spot)[n - 1].colour
    expect(first.colour.map(v => Math.round(v * 100))).toEqual(spotted(1, 1000 + POINT_IN_MS).map(v => Math.round(v * 100)))
    expect(first.amount).toBeGreaterThan(0.9)
    const later = at(p, 1000 + TIP_MS * 0.6).look.tip!
    expect(later.spread).toBeGreaterThan(first.spread)
    expect(later.amount).toBeLessThan(first.amount)
    const gone = at(p, 1000 + TIP_MS)
    expect(gone.look.tip).toMatchObject({ colour: GREY, spread: 0 })
    // And then nothing is drawn any more until the next one.
    expect(gone).toMatchObject({ moving: false, looping: false })
    p.set(measuring(4), 3000)
    const [r, , b] = at(p, 3001).look.tip!.colour
    expect(r).toBeGreaterThan(b)
    // Over: the last touch still goes out, then the nozzle is as it always is.
    p.set(measuring(4, true), 4000)
    expect(at(p, 4000 + MAP_MS).look.tip).toBeNull()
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

  it('marks the place being measured: the one nearest to the last found', () => {
    const rows: Array<[number, number]> = [[20, 20], [100, 20], [180, 20], [20, 90], [100, 90], [180, 90]]
    const points = [[20, 20], [100, 20], [180, 20]].map(([x, y]) => ({ x, y, z: 0 }))
    const look = at(player(machine({ mesh: { points, planned: rows, over: false } })), 0).look
    expect(look.rings.filter(r => r.fill === 0 && r.size > 6).map(r => [r.x, r.y])).toEqual([[180, 90]])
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

  it('has a mark of its own for every touch: a spot, a ring round it, and pale ones for a pair that didn’t agree', () => {
    const p = player()
    const place = { x: 20, y: 20, z: 0.03 }
    const touched = (...taps: number[]) => p.set(machine({ mesh: { points: [{ ...place, taps }], planned, over: false } }), 1000 * taps.length)
    const marks = (n: number) => at(p, 1000 * n + 900).look.rings.filter(r => r.x === 20 && r.y === 20)
    touched(0.2)
    expect(marks(1).map(r => r.fill)).toEqual([1])
    touched(0.2, 0.02)
    expect(marks(2).map(r => r.fill)).toEqual([1, 0])
    touched(0.2, 0.02, 0.03, 0.04)
    const [a, b, c, d] = marks(4)
    expect(a.size).toBeLessThan(b.size)
    expect(b.size).toBeLessThan(c.size)
    expect(c.size).toBeLessThan(d.size)
    expect([a.amount < 0.5, b.amount < 0.5, c.amount > 0.5, d.amount > 0.5]).toEqual([true, true, true, true])
  })
})
