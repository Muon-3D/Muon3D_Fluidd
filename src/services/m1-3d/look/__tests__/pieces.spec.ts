import { describe, expect, it } from 'vitest'
import { bodyOf, FALL_MS, fallOf, poseAt } from '../fall'
import { MOST_PIECES, piecesOf } from '../pieces'

type Box = { x: number, y: number, w: number, d: number }
/** A layer's outline of a box, as four lines. */
const ring = ({ x, y, w, d }: Box, z: number): number[] => {
  const c = [[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]]
  return c.slice(1).flatMap((to, i) => [...c[i], z, ...to, z])
}
/** Layer by layer, each thing in turn, as a slicer writes it. */
const print = (high: number, boxes: (z: number) => Box[]) => {
  const lines: number[] = []
  for (let k = 1; k * 0.3 <= high + 1e-6; k++) for (const b of boxes(k * 0.3)) lines.push(...ring(b, k * 0.3))
  return new Float32Array(lines)
}
const A: Box = { x: 40, y: 60, w: 20, d: 20 }
const B: Box = { x: 90, y: 60, w: 12, d: 12 }
const of = (lines: Float32Array) => piecesOf(lines, lines.length / 6)

describe('what of a print holds together', () => {
  it('two things that never met are two, each with all of its own lines', () => {
    const { count, of: which, runs } = of(print(6, () => [A, B]))
    expect(count).toBe(2)
    // The larger first; four lines of each a layer.
    expect([...which.slice(0, 12)]).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0])
    expect(runs.map(r => r.length / 2)).toEqual([20, 20])
    expect(runs[1].slice(0, 4)).toEqual([4, 8, 12, 16])
  })

  it('two legs under one bridge are one thing, and two again when it was stopped before the bridge', () => {
    const bridged = (high: number) => print(high, z => z > 5 ? [{ x: 40, y: 60, w: 62, d: 12 }] : [A, B])
    expect(of(bridged(6)).count).toBe(1)
    expect(of(bridged(4.8)).count).toBe(2)
  })

  it('things that touch, in a layer or one on the other, are one', () => {
    expect(of(print(3, () => [A, { ...A, x: A.x + A.w + 0.45 }])).count).toBe(1)
    expect(of(print(6, z => [z > 3 ? { ...A, x: A.x + 0.4 } : A])).count).toBe(1)
    // A gap one can see is a gap.
    expect(of(print(3, () => [A, { ...A, x: A.x + A.w + 2 }])).count).toBe(2)
  })

  it('things printed one after the other are told apart as well', () => {
    const lines = new Float32Array([...print(9, () => [A]), ...print(4, () => [B])])
    expect(of(lines).count).toBe(2)
  })

  it('very many small ones: the smallest go together, and nothing is left out', () => {
    const many = print(1.2, () => Array.from({ length: 40 }, (_, i) => ({ x: 5 + (i % 8) * 20, y: 5 + Math.floor(i / 8) * 20, w: 6 + i / 10, d: 6 })))
    const { count, runs } = of(many)
    expect(count).toBe(MOST_PIECES)
    expect(runs.flat().reduce((n, v, i) => i % 2 ? n + v : n - v, 0)).toBe(many.length / 6)
  })

  it('a large print is sorted in a moment', () => {
    const big = print(150, () => [A, B, { x: 120, y: 100, w: 50, d: 50 }, { x: 20, y: 120, w: 60, d: 40 }])
    const lines = new Float32Array(big.length * 20)
    for (let i = 0; i < 20; i++) lines.set(big, big.length * i)
    const from = performance.now()
    expect(of(lines).count).toBeGreaterThan(0)
    expect(lines.length / 6).toBeGreaterThan(150_000)
    expect(performance.now() - from).toBeLessThan(1500)
  })

  it('each falls by itself: a tall one tips over where a flat one stays lying', () => {
    const lines = print(60, z => z > 6 ? [{ ...B, w: 8, d: 8 }] : [A, { ...B, w: 8, d: 8 }])
    const { runs } = of(lines)
    const lies = runs.map(own => poseAt(fallOf(bodyOf([{ lines, count: lines.length / 6, runs: own }])!), FALL_MS)[5] * -1).map(Math.abs)
    expect(runs.length).toBe(2)
    // Upright or upside down is 1, on its side 0.
    expect(Math.min(...lies)).toBeLessThan(0.3)
    expect(Math.max(...lies)).toBeGreaterThan(0.9)
  })
})
