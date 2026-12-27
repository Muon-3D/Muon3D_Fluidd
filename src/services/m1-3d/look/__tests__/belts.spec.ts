import { beltAt, beltPlaces, beltRuns, beltShape, MARK, marksSeen, type Side } from '../belts'
import { at, type V3 } from '../rig'

/** Points of the belt by their own distance from the toolhead's hold, one or more on each strand while the toolhead is at 0, 0. */
const STRANDS: Record<string, Array<[Side, number]>> = {
  'the upper strand on the rail': [['left', 20], ['left', 70], ['right', 20], ['right', 70]],
  'the lower strand on the rail': [['left', 170], ['left', 215], ['right', 170], ['right', 215]],
  'the channel’s left strand': [['left', 280], ['left', 295]],
  'the channel’s right strand': [['right', 280], ['right', 295]]
}
/** How far such a point goes when the toolhead goes from one place to another, mm: across, and to the front. */
function goes (strand: keyof typeof STRANDS, by: [number, number], from: [number, number] = [0, 0]) {
  return STRANDS[strand].map(([side, own]) => {
    const [a, b] = [beltAt(side, own, ...from), beltAt(side, own, from[0] + by[0], from[1] + by[1])]
    return { x: b[0] - a[0], z: b[2] - a[2] }
  })
}

describe('the belt, by where the toolhead is', () => {
  it('has each of these points on the strand it is called by', () => {
    const on = (strand: string) => STRANDS[strand].map(([side, own]) => beltAt(side, own, 0, 0))
    for (const [, y, z] of on('the upper strand on the rail')) expect([y > -94, z]).toEqual([true, expect.closeTo(11.4, 1)])
    for (const [x, y, z] of on('the lower strand on the rail')) expect([y < -101, z > 11, Math.abs(x) > 15]).toEqual([true, true, true])
    for (const [strand, side] of [['the channel’s left strand', -1], ['the channel’s right strand', 1]] as const) {
      for (const [x, , z] of on(strand)) expect([x, z < 5 && z > -95]).toEqual([expect.closeTo(4.9 * side, 1), true])
    }
  })

  it.each([12, -7])('goes with the toolhead on the rail above and against it below, and in the channel to opposite sides, when that goes sideways by %i', dx => {
    for (const { x, z } of goes('the upper strand on the rail', [dx, 0])) expect([x, z]).toEqual([expect.closeTo(dx, 1), expect.closeTo(0, 5)])
    for (const { x, z } of goes('the lower strand on the rail', [dx, 0])) expect([x, z]).toEqual([expect.closeTo(-dx, 0), expect.closeTo(0, 0)])
    for (const { x, z } of goes('the channel’s left strand', [dx, 0])) expect([x, z]).toEqual([expect.closeTo(0, 1), expect.closeTo(dx, 1)])
    for (const { x, z } of goes('the channel’s right strand', [dx, 0])) expect([x, z]).toEqual([expect.closeTo(0, 1), expect.closeTo(-dx, 1)])
  })

  it.each([12, -9])('goes with the rail in the channel, both strands alike, and stands still on the rail, when that goes to the front by %i', dz => {
    for (const strand of ['the upper strand on the rail', 'the lower strand on the rail', 'the channel’s left strand', 'the channel’s right strand']) {
      for (const { x, z } of goes(strand, [0, dz])) expect([x, z], strand).toEqual([expect.closeTo(0, 1), expect.closeTo(dz, 1)])
    }
  })

  it('does the sum of both when it goes round, from wherever it is', () => {
    for (const from of [[0, 0], [-15, -20], [18, 14]] as Array<[number, number]>) {
      for (const [dx, dz] of [[6, 5], [-6, 5], [6, -5]] as Array<[number, number]>) {
        for (const { x, z } of goes('the upper strand on the rail', [dx, dz], from)) expect([x, z]).toEqual([expect.closeTo(dx, 1), expect.closeTo(dz, 1)])
        for (const { z } of goes('the channel’s left strand', [dx, dz], from)) expect(z).toBeCloseTo(dz + dx, 1)
        for (const { z } of goes('the channel’s right strand', [dx, dz], from)) expect(z).toBeCloseTo(dz - dx, 1)
      }
    }
    // What runs over the pulleys: on the rail by the sideways part, at the back by the sum and by the difference.
    expect(beltRuns(6, 5)).toEqual([6, 11, -1])
  })

  it('is drawn where these sums say, each corner by its own distance from the toolhead’s hold', () => {
    const { verts, index, runs } = beltShape()
    for (const [hx, hz] of [[0, 0], [60, 45], [-85, -60]]) {
      const places = beltPlaces(hz)
      for (const run of ['rail', 'channel', 'back'] as const) {
        const [from, count] = runs[run]
        const corners = [...new Set(index.slice(from, from + count))]
        expect(corners.length).toBeGreaterThan(40)
        // Two corners after one another are both edges of a face; its middle, less half its thickness, is the belt's own line.
        for (const c of corners) {
          const v = verts.subarray(c * 10, c * 10 + 10)
          const own = v[6] + v[7] * hz + v[8] * hx
          const side: Side = v[8] > 0 ? 'left' : 'right'
          const drawn = at(places[run], [v[0], v[1], v[2]])
          const said = beltAt(side, own, hx, hz)
          expect(Math.hypot(...drawn.map((n, k) => n - said[k])), `${run} ${own}`).toBeLessThan(3.2)
        }
      }
    }
  })

  it('has no gap between its runs, wherever the toolhead is', () => {
    const { verts, index, runs } = beltShape()
    for (const hz of [0, 45, -60]) {
      const places = beltPlaces(hz)
      const points = (run: 'rail' | 'channel' | 'back') => Array.from(index.slice(runs[run][0], runs[run][0] + runs[run][1]), c => at(places[run], Array.from(verts.subarray(c * 10, c * 10 + 3)) as V3))
      const near = (a: V3[], b: V3[]) => a.reduce((least, p) => b.reduce((l, q) => Math.min(l, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])), least), Infinity)
      expect(near(points('rail'), points('channel'))).toBeLessThan(0.05)
      expect(near(points('channel'), points('back'))).toBeLessThan(0.05)
    }
  })

  it('shows its coarse marks only while none comes half its distance further in one picture', () => {
    expect(marksSeen([0, 2, -4])).toEqual([1, 1, 1])
    for (const mm of [MARK / 2, MARK * 0.8, -MARK, 200]) expect(marksSeen([mm, 0, 0])[0]).toBe(0)
    // One run may be too fast for it and another not: that is what going slantwise does.
    expect(marksSeen(beltRuns(9, -9))).toEqual([expect.any(Number), 1, 0])
  })
})
