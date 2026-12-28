import { describe, expect, it } from 'vitest'
import { surfaceThrough, type Height } from '../smooth-heights'

/** A print's twelve places; the printer has moved two of them, out of the way of the notch. */
const PLACES = [[40, 40], [80, 40], [120, 40], [160, 40], [160, 90], [120, 90], [87, 90], [40, 90], [40, 140], [73, 131], [120, 140], [160, 140]]
const over = (z: (x: number, y: number) => number): Height[] => PLACES.map(([x, y]) => ({ x, y, z: z(x, y) }))

describe('the surface through the measured heights', () => {
  it('goes through every one of them', () => {
    const points = over((x, y) => 0.12 * Math.sin(x / 30) + 0.08 * Math.cos(y / 25))
    const at = surfaceThrough(points)
    points.forEach(p => expect(at(p.x, p.y)).toBeCloseTo(p.z, 3))
  })

  it('a leaning plate is one even slope, whichever places were moved: no stripe, no step', () => {
    const at = surfaceThrough(over((x, y) => 0.001 * x - 0.0006 * y))
    for (let y = 45; y <= 135; y += 5) for (let x = 45; x <= 155; x += 2.5) expect(at(x, y)).toBeCloseTo(0.001 * x - 0.0006 * y, 3)
  })

  it('nowhere has a crease: from one step to the next its slope hardly changes', () => {
    const at = surfaceThrough(over((x, y) => 0.15 * Math.cos(x / 40) * Math.sin(y / 45)))
    for (let y = 45; y <= 135; y += 7) for (let x = 45; x <= 155; x++) expect(Math.abs(at(x - 1, y) - 2 * at(x, y) + at(x + 1, y))).toBeLessThan(0.0015)
  })

  it('never says more than was measured, and does with one place or a row of them', () => {
    const points = over((x, y) => x > 100 && y > 100 ? 0.3 : 0)
    const at = surfaceThrough(points)
    for (let x = 0; x <= 200; x += 10) for (let y = 0; y <= 180; y += 10) expect(at(x, y)).toBeGreaterThanOrEqual(0)
    expect(surfaceThrough([{ x: 50, y: 50, z: 0.1 }])(150, 20)).toBeCloseTo(0.1)
    const row = surfaceThrough([[40, 0], [80, 0.1], [120, 0.2]].map(([x, z]) => ({ x, y: 40, z })))
    expect(row(100, 40)).toBeCloseTo(0.15, 2)
    expect(row(100, 170)).toBeGreaterThan(0.05)
  })
})
