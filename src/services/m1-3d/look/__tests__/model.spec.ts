import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { hosePath, PART, place, TABLE } from '../rig'
import { plugShape, spoolShape, strandShape, tailShape, unpack, type Shape } from '../shapes'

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
