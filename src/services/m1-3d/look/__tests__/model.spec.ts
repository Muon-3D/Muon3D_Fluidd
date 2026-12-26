import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { headToWorld, plateTopForZ, worldToHead } from '../../drag-map'
import { GLASS, hosePath, KNOB, NOZZLE, PART, place, TABLE } from '../rig'
import { plugShape, spoolShape, strandShape, tailShape, unpack, WALL_HOLE, type Shape } from '../shapes'

const file = inflateRawSync(readFileSync(resolve(__dirname, '../../../../assets/m1/m1-look.bin')))
const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer

describe('the light model', () => {
  const m = unpack(buffer, p => p === PART.head)
  const pos = new Int16Array(m.verts.buffer)
  const partOf = (v: number) => m.verts[v * 16 + 6] >> 4

  it('has every part, inside the machine’s size', () => {
    const seen = new Set<number>()
    for (const v of m.index) {
      seen.add(partOf(v))
      expect(Math.abs(pos[v * 8] * m.steps[0])).toBeLessThan(140)
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(Object.values(PART))
  })

  it('keeps what moves with the head in a run of its own', () => {
    expect(m.still).toBeGreaterThan(0)
    expect([...m.index.slice(0, m.still)].some(v => partOf(v) === PART.head)).toBe(false)
    expect([...m.index.slice(m.still)].every(v => partOf(v) === PART.head)).toBe(true)
  })

  it('has the hose’s two connectors closed, with nothing black sticking out of them', () => {
    for (const part of [PART.plugA, PART.plugB]) {
      const corners = [...m.index].filter(v => partOf(v) === part)
      expect(corners.length).toBeGreaterThan(1000)
      expect(corners.filter(v => (m.verts[v * 16 + 6] & 15) === 8)).toEqual([])
      // Along the hose no slice is empty: there was a gap of 1.6 mm between the halves.
      const spans = Array.from({ length: corners.length / 3 }, (_, t) => [0, 1, 2].map(k => pos[corners[t * 3 + k] * 8 + 2] * m.steps[0])).map(z => [Math.min(...z), Math.max(...z)])
      const [from, to] = [Math.min(...spans.map(s => s[0])), Math.max(...spans.map(s => s[1]))]
      for (let z = from + 0.1; z < to; z += 0.2) expect(spans.some(s => s[0] <= z && s[1] >= z), `${part} at ${z}`).toBe(true)
    }
  })

  it('has the nozzle and the plate where a hand that drags them thinks they are', () => {
    // The nozzle's tip as it is in the file: the head's highest point round its axis.
    const tip = [0, -Infinity, 0]
    for (const v of m.index) {
      const at = [0, 1, 2].map(k => pos[v * 8 + k] * m.steps[0])
      if (partOf(v) === PART.head && Math.hypot(at[0] - NOZZLE.x, at[2] - NOZZLE.z) < 1 && at[1] > tip[1]) tip.splice(0, 3, ...at)
    }
    for (const [x, y, z] of [[0, 0, 0], [100, 90, 20], [180, 30, 140]]) {
      const to = headToWorld(x, y)
      const drawn = place({ plate: plateTopForZ(z), head: [to.x, to.z], off: 0, column: 0, lever: 0, unplugged: 0, turn: 0, push: 0 })
      const by = drawn.parts.subarray(PART.head * 16 + 12, PART.head * 16 + 15)
      const shown = worldToHead({ x: tip[0] + by[0], z: tip[2] + by[2] })
      expect(Math.abs(shown.X - x)).toBeLessThan(0.3)
      expect(Math.abs(shown.Y - y)).toBeLessThan(0.3)
      // From the tip to the plate's underside.
      expect(Math.abs(drawn.glass[13] - GLASS.t - (tip[1] + by[1]) - z)).toBeLessThan(0.3)
    }
  })

  it('leaves nothing far from the connector to travel with it', () => {
    for (let t = 0; t < m.index.length; t += 3) {
      if (partOf(m.index[t]) !== PART.plugA) continue
      // None of its triangles is stretched between it and the head.
      expect([0, 1, 2].every(k => partOf(m.index[t + k]) === PART.plugA)).toBe(true)
      expect(pos[m.index[t] * 8] * m.steps[0]).toBeLessThan(20)
    }
  })
})

describe('the shapes beside it', () => {
  it('the filament ends in its hole, round the corner from the knob', () => {
    const { verts } = strandShape()
    // Its last ring, inside the wall.
    const end = [0, 1, 2].map(k => { let sum = 0; for (let i = 1; i <= 6; i++) sum += verts[verts.length - i * 10 + k]; return sum / 6 })
    expect(Math.hypot(...WALL_HOLE.map((v, k) => v - end[k]))).toBeLessThan(8)
    const apart = Math.hypot(WALL_HOLE[0] - KNOB.x, WALL_HOLE[2] - KNOB.z)
    expect(apart).toBeGreaterThan(35)
    expect(apart).toBeLessThan(55)
  })

  const shapes: Record<string, () => Shape> = { plug: plugShape, spool: spoolShape, strand: strandShape, 'loose end': tailShape }
  it.each(Object.keys(shapes))('%s: whole, with normals of one length', name => {
    const step = 10
    const { verts, index } = shapes[name]()
    const n = verts.length / step
    expect(Number.isInteger(n)).toBe(true)
    expect(Math.max(...index)).toBeLessThan(n)
    for (let i = 0; i < n; i++) expect(Math.hypot(verts[i * step + 3], verts[i * step + 4], verts[i * step + 5])).toBeCloseTo(1, 1)
  })
})

describe('the machine’s parts', () => {
  const rest = { plate: -40, head: [0, 0] as [number, number], off: 0, column: 0, lever: 0, unplugged: 0, turn: 0, push: 0 }
  it('moves the hose’s end with the connector, and lays both on the table, not through it', () => {
    for (const unplugged of [0, 0.3, 0.7, 1]) {
      const at = place({ ...rest, unplugged }).parts.subarray(PART.plugA * 16, PART.plugA * 16 + 16)
      const [a, b] = [hosePath(0, 0, 48, 0), hosePath(0, 0, 48, unplugged)]
      const moved = [0, 1, 2].map(k => b[47][k] - a[47][k])
      expect(moved[0]).toBeCloseTo(at[12] - place(rest).parts[PART.plugA * 16 + 12], 3)
      expect(moved[2]).toBeCloseTo(at[14] - place(rest).parts[PART.plugA * 16 + 14], 3)
      expect(Math.min(...b.map(p => p[1]))).toBeGreaterThan(TABLE)
    }
  })

  it('takes the lever and the plate along when the spine comes out, and shows neither once it is gone', () => {
    const up = place({ ...rest, column: 0.5 })
    expect(up.parts[PART.lever * 16 + 13]).toBeGreaterThan(50)
    expect(up.glass[13]).toBeGreaterThan(place(rest).glass[13] + 50)
    expect(place({ ...rest, column: 1 }).arm.every(v => v === 0)).toBe(true)
  })
})
