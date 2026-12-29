import { describe, expect, it } from 'vitest'
import { meshSeen, settled, SEEN_S, type ConsoleLine, type MeshFacts } from '../mesh-run'

/** A print's list, and the one of the print before, which the page still has when the new measurement is announced. */
const NEW: Array<[number, number]> = [[60, 60], [100, 60], [140, 60], [140, 100], [96.5, 100], [60, 100]]
const OLD: Array<[number, number]> = [[10, 13], [190, 13], [190, 176], [10, 176]]
const touch = (time: number, x: number, y: number, z: number): ConsoleLine => ({ time, message: `// probe: at ${x.toFixed(3)},${y.toFixed(3)} bed will contact at z=${z.toFixed(6)}` })
/** The plate is found: two touches at one place, and what they came to. */
const HOMING = [touch(100, 100, 66, 0.01), touch(101, 100, 66, 0.012), { time: 101, message: '// Result: at 100.000,66.000 estimate contact at z=0.011000' }]
const BEGINS = { time: 130, message: '// BED MESH: probing, 60.0,60.0 to 140.0,100.0' }
const DONE = { time: 160, message: '// Mesh Bed Leveling Complete' }
const TAPS = NEW.slice(0, 2).flatMap(([x, y], i) => [touch(134 + i * 3, x, y, 0.02), touch(135 + i * 3, x, y, 0.04)])
const at = (lines: ConsoleLine[], now: number, more: Partial<MeshFacts> = {}) =>
  meshSeen({ lines, now, plan: NEW, planAt: 130.4, busy: true, asked: false, apart: 0.075, ...more })

describe('the measurement in the picture', () => {
  it('isn’t there while the printer finds the plate, whatever list it still has from the print before', () => {
    for (let n = 1; n <= HOMING.length; n++) expect(at(HOMING.slice(0, n), 102, { plan: OLD, planAt: 5 })).toBeNull()
  })

  it('begins with the printer’s word for it, and shows only the list that belongs to it', () => {
    const lines = [...HOMING, BEGINS]
    expect(at(lines, 130.2, { plan: OLD, planAt: 5 })).toEqual({ points: [], planned: null, over: false })
    expect(at(lines, 130.5)!.planned).toEqual(NEW)
    // The same list as before is not reported again.
    expect(at(lines, 132, { planAt: 5 })!.planned).toEqual(NEW)
    // One that the printer doesn't keep to is no list of it.
    expect(at([...lines, touch(134, 70, 60, 0)], 135)!.planned).toBeNull()
  })

  it('has every touch of a place, and no touch of the search for the plate', () => {
    const mesh = at([...HOMING, BEGINS, ...TAPS], 139)!
    expect(mesh.points.map(p => [p.x, p.y, p.taps!.length])).toEqual([[60, 60, 2], [100, 60, 2]])
    expect(mesh.points[0].z).toBeCloseTo(0.03)
  })

  it('takes the heights as the printer does: two too far apart count for nothing, the next two do', () => {
    expect(settled([0.02, 0.04], 0.075)).toBeCloseTo(0.03)
    expect(settled([0.20, 0.02, 0.03, 0.05], 0.075)).toBeCloseTo(0.04)
    expect(settled([0.20, 0.02, 0.03], 0.075)).toBeCloseTo(0.03)
  })

  it('is over with the printer’s word, seen for a moment, and gone before the print begins', () => {
    const lines = [...HOMING, BEGINS, ...TAPS, DONE]
    expect(at(lines, 161)!.over).toBe(true)
    expect(at(lines, 160 + SEEN_S + 0.1)).toBeNull()
    // The next print's search for the plate brings nothing back.
    expect(at([...lines, ...HOMING.map(l => ({ ...l, time: 300 }))], 301)).toBeNull()
  })

  it('is gone when the printer does something else, or was only asked for and nothing came', () => {
    expect(at([...HOMING, BEGINS, ...TAPS], 139, { busy: false })).toBeNull()
    expect(at([...HOMING, BEGINS, ...TAPS], 260)).toBeNull()
  })

  it('without its word for the beginning (a printer that doesn’t say it): from the second place on, and no list', () => {
    expect(at(TAPS.slice(0, 2), 136)).toBeNull()
    expect(at(TAPS, 139)).toMatchObject({ planned: null, over: false })
  })
})
