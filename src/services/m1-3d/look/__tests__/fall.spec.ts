import { bodyOf, FALL_MS, fallOf, poseAt, type Track } from '../fall'
import { at, GLASS, glassAt, id, LETS_GO, move, TABLE, times, type V3 } from '../rig'

/** A print of rings, one a layer: `size` gives half its width and depth at each height, about a middle on the plate. */
function tower (high: number, size: (z: number) => [number, number], [mx, my] = [100, 90], corners = 4, lean = 0): Float32Array {
  const lines: number[] = []
  for (let z = 0.2; z <= high + 1e-6; z += 0.4) {
    const [w, d] = size(z)
    const ring = Array.from({ length: corners + 1 }, (_, i) => {
      const a = (i + 0.5) / corners * Math.PI * 2
      const k = corners === 4 ? Math.SQRT2 : 1
      return [mx + w * k * Math.cos(a) + lean * z, my + d * k * Math.sin(a)]
    })
    for (let i = 0; i < corners; i++) lines.push(...ring[i], z, ...ring[i + 1], z)
  }
  return new Float32Array(lines)
}
const drop = (lines: Float32Array) => fallOf(bodyOf([{ lines, count: lines.length / 6 }])!)
/** Which way the first layer faces down as it lies: 1 it stands on it, 0 it lies on its side, -1 on its top. */
const stands = (t: Track) => poseAt(t, FALL_MS)[5] * -1
const points = (lines: Float32Array): V3[] => Array.from({ length: lines.length / 6 }, (_, i) => [lines[i * 6] - GLASS.x, -lines[i * 6 + 2], lines[i * 6 + 1] - GLASS.z])
const low = (t: Track, lines: Float32Array, ms: number) => {
  const m = poseAt(t, ms)
  return Math.min(...points(lines).map(p => at(m, p)[1]))
}

const flat = tower(8, () => [40, 40], [100, 90], 24)
const tall = tower(90, () => [7, 7])
const cube = tower(30, () => [15, 15])
const cone = tower(40, z => [30 * (1 - z / 42), 30 * (1 - z / 42)], [80, 110], 20)
const wedge = tower(25, z => [30 - z, 12], [120, 70], 4, 0.4)
const all = { flat, tall, cube, cone, wedge }

describe('a print that falls off its plate', () => {
  it('begins where it hung', () => {
    const m = poseAt(drop(cube), 0)
    const from = times(glassAt(id(), LETS_GO, true), move(0, -GLASS.t, 0))
    for (const p of points(cube).slice(0, 8)) at(m, p).forEach((v, k) => expect(v).toBeCloseTo(at(from, p)[k], 1))
  })

  it('lies flat if it is flat: on its first layer, or if it is a thick one maybe on its last', () => {
    for (const lines of [flat, tower(4, () => [70, 50])]) expect(stands(drop(lines))).toBeGreaterThan(0.995)
    expect(Math.abs(stands(drop(tower(20, () => [40, 25]))))).toBeGreaterThan(0.995)
  })

  it('tips over and lies on its side if it is tall and thin', () => {
    expect(Math.abs(stands(drop(tall)))).toBeLessThan(0.1)
  })

  it('and the glass never pass through each other: that is pulled out from under it', () => {
    for (const [name, lines] of Object.entries(all)) {
      const t = drop(lines)
      const some = points(lines).filter((_, i) => i % 5 === 0)
      // The plate goes on with its way back meanwhile (clips/plate.ts).
      for (let ms = 0; ms <= FALL_MS; ms += 20) {
        const glass = glassAt(id(), Math.max(0, LETS_GO - ms / 2600), true, ms)
        const m = poseAt(t, ms)
        for (const p of some) {
          const q = at(m, p).map((v, k) => v - glass[12 + k])
          const [x, y, z] = [0, 4, 8].map(c => q[0] * glass[c] + q[1] * glass[c + 1] + q[2] * glass[c + 2])
          if (Math.abs(x) < GLASS.x && Math.abs(z) < GLASS.z) expect(y < -GLASS.t + 1.6 || y > 0, `${name} ${ms} ms: ${y.toFixed(1)}`).toBe(true)
        }
      }
    }
  })

  it('comes to lie near where it fell, in the picture', () => {
    const from = at(times(glassAt(id(), LETS_GO, true), move(0, -GLASS.t, 0)), [0, 0, 0])
    for (const [name, lines] of Object.entries(all)) {
      const [x, , z] = at(poseAt(drop(lines), FALL_MS), bodyOf([{ lines, count: lines.length / 6 }])!.middle)
      expect(Math.hypot(x - from[0], z - from[2]), name).toBeLessThan(90)
    }
  })

  it('comes to rest on the table, whatever its shape, and stays there', () => {
    for (const [name, lines] of Object.entries(all)) {
      const t = drop(lines)
      expect(Math.abs(low(t, lines, FALL_MS) - TABLE), name).toBeLessThan(1.2)
      const [a, b] = [poseAt(t, FALL_MS - 60), poseAt(t, FALL_MS)]
      for (const p of points(lines).slice(0, 40)) expect(Math.hypot(...at(a, p).map((v, k) => v - at(b, p)[k])), name).toBeLessThan(0.6)
    }
  })

  it('never goes into the table or the machine on its way, and never jumps', () => {
    for (const [name, lines] of Object.entries(all)) {
      const t = drop(lines)
      const some = points(lines).filter((_, i) => i % 7 === 0)
      let before: V3[] | null = null
      for (let ms = 0; ms <= FALL_MS; ms += 20) {
        const m = poseAt(t, ms)
        const now = some.map(p => at(m, p))
        for (const [x, y, z] of now) {
          expect(y, `${name} ${ms}`).toBeGreaterThan(TABLE - 2)
          // The base's edge at that side, which it falls beside.
          if (y < -106) expect(x + z, `${name} ${ms}`).toBeGreaterThan(124)
        }
        before?.forEach((p, i) => expect(Math.hypot(...p.map((v, k) => v - now[i][k])), `${name} ${ms}`).toBeLessThan(40))
        before = now
      }
    }
  })

  it('falls faster and faster, then bounces a little: it isn’t let down on a string', () => {
    const t = drop(cube)
    const heights = Array.from({ length: 40 }, (_, i) => low(t, cube, i * 10) - TABLE)
    const steps = heights.slice(1).map((h, i) => heights[i] - h)
    const hit = heights.findIndex(h => h < 1.5)
    expect(hit).toBeGreaterThan(8)
    expect(steps[hit - 3]).toBeGreaterThan(steps[3] * 2)
  })

  it('falls the same way every time, and another print another way', () => {
    expect(drop(wedge)).toEqual(drop(wedge))
    expect(poseAt(drop(wedge), 700)).not.toEqual(poseAt(drop(cube), 700))
  })

  it('takes a big print in a few milliseconds’ work, and has nothing to do without one', () => {
    expect(bodyOf([{ lines: new Float32Array(0), count: 0 }])).toBeNull()
    const big = tower(120, z => [40 + 10 * Math.sin(z / 9), 40], [100, 90], 400)
    const from = performance.now()
    drop(big)
    expect(performance.now() - from).toBeLessThan(400)
  })
})
