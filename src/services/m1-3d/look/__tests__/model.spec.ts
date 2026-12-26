import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { headToWorld, plateTopForZ, worldToHead } from '../../drag-map'
import { ASIDE, at, CLIP, FOOT, GLASS, glassAt, HOOK, hosePath, id, KNOB, LETS_GO, NOZZLE, PART, PIN, place, plateTurn, plugAt, SEAT, spineAt, SPOOL, spoolAway, spoolTurn, TABLE, TONGUE, WHEEL } from '../rig'
import { plugShape, spoolShape, STRAND_RINGS, STRAND_ROUND, strandShape, tailShape, unpack, WALL_HOLE, type Shape } from '../shapes'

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
      const drawn = place({ plate: plateTopForZ(z), head: [to.x, to.z], off: 0, fold: 0, lever: 0, unplugged: 0, turn: 0, push: 0 })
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
  /** How near a line comes to the machine's surfaces, mm; anything further than 3 counts as 3. */
  function nearest (line: number[][], lever: number): number {
    const file = unpack(buffer, () => false)
    const verts = new Int16Array(file.verts.buffer)
    const { parts } = place({ plate: 0, head: [0, 0], off: 0, fold: 0, unplugged: 0, turn: 0, push: 0, lever })
    const point = (v: number) => {
      const part = file.verts[v * 16 + 6] >> 4
      return at(parts.subarray(part * 16, part * 16 + 16), [0, 1, 2].map(k => verts[v * 8 + k] * file.steps[0]) as [number, number, number])
    }
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    const minus = (a: number[], b: number[]) => a.map((v, k) => v - b[k])
    let best = 3
    for (let t = 0; t < file.index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map(k => point(file.index[t + k]))
      const [lo, hi] = [Math.min, Math.max].map((f, s) => [0, 1, 2].map(k => f(a[k], b[k], c[k]) + (s ? 3 : -3)))
      for (const p of line) {
        if (p.some((v, k) => v < lo[k] || v > hi[k])) continue
        // The nearest point of the triangle: inside it, or on one of its edges.
        const [u, w, q] = [minus(b, a), minus(c, a), minus(p, a)]
        const [uu, uw, ww, qu, qw] = [dot(u, u), dot(u, w), dot(w, w), dot(q, u), dot(q, w)]
        const d = uu * ww - uw * uw
        const [m, n] = d > 1e-9 ? [(ww * qu - uw * qw) / d, (uu * qw - uw * qu) / d] : [-1, -1]
        const near = m >= 0 && n >= 0 && m + n <= 1
          ? [a.map((v, k) => v + u[k] * m + w[k] * n)]
          : [[a, b], [b, c], [c, a]].map(([f, g]) => {
              const e = minus(g, f)
              const k = Math.min(1, Math.max(0, dot(minus(p, f), e) / (dot(e, e) || 1)))
              return f.map((v, i) => v + e[i] * k)
            })
        for (const o of near) best = Math.min(best, Math.hypot(...minus(p, o)))
      }
    }
    return best
  }

  it('leads the filament from the spool’s right side under the hook at the spine’s foot, touching nothing on its way', () => {
    const { verts } = strandShape()
    const ring = STRAND_ROUND + 1
    const line = Array.from({ length: STRAND_RINGS }, (_, j) => [0, 1, 2].map(k => {
      let sum = 0
      for (let i = 0; i < STRAND_ROUND; i++) sum += verts[(j * ring + i) * 10 + k]
      return sum / STRAND_ROUND
    }))
    const front = SPOOL.z + SPOOL.half
    const { spacer } = TONGUE
    line.forEach(([x, y, z], j) => {
      const r = Math.hypot(x - SPOOL.x, y - SPOOL.y)
      // Outside the spool's near side, and outside what is wound.
      if (z > front - 5 && z < front + 1.2) expect(r).toBeGreaterThan(SPOOL.flange + 1)
      if (z <= front - 5) expect(r).toBeGreaterThan(SPOOL.wound - 1.5)
      // In the hook it runs in the gap, and goes through neither spacer.
      if (Math.abs(x) < TONGUE.x && y < TONGUE.top) {
        expect(z).toBeGreaterThan(TONGUE.back + 0.9)
        expect(z).toBeLessThan(TONGUE.front - 0.9)
        for (const side of [-1, 1]) expect(Math.hypot(x + side * spacer.x, y - spacer.y)).toBeGreaterThan(spacer.r + 0.9)
      }
      // Behind the spine's foot, not through it.
      if (Math.abs(x) < FOOT.x && y < FOOT.top) expect(z).toBeLessThan(FOOT.back - 0.9)
      // Along the base's wall, until it goes in.
      if (y < -107 && Math.abs(x) > FOOT.x && j < STRAND_RINGS - 6) expect(Math.abs(x) + Math.abs(z)).toBeGreaterThan(137)
    })
    // And against every surface of the machine itself, the lever closed and open: nowhere nearer than the thread is thick.
    for (const lever of [0, 0.5, 1]) expect(nearest(line.slice(0, -5), lever)).toBeGreaterThan(0.87)
    // Off the winding's right side, down on the hook's right, under both its spacers, and off to the left.
    expect(line[0][0]).toBeGreaterThan(SPOOL.wound / 2)
    const beside = line.findIndex(([x, y]) => y < TONGUE.top && x > spacer.x + spacer.r)
    const [right, left] = [1, -1].map(side => line.findIndex(([x, y]) => Math.abs(x - side * spacer.x) < 1.2 && y < spacer.y - spacer.r))
    const away = line.findIndex(([x], j) => j > left && x < -TONGUE.x)
    expect(beside).toBeGreaterThan(0)
    expect(right).toBeGreaterThan(beside)
    expect(left).toBeGreaterThan(right)
    expect(away).toBeGreaterThan(left)
    // Pulled at both ends it stays there: the straight way from the spool to the hole passes above both.
    const [[ax, ay], [bx, by]] = [line[0], line[line.length - 1]]
    for (const x of [-spacer.x, spacer.x]) expect(ay + (by - ay) * (x - ax) / (bx - ax)).toBeGreaterThan(spacer.y + spacer.r)
    // The side it comes off goes down as filament is used, and the loose end hangs on that side, ahead of the winding.
    expect(at(spoolTurn(0.1), [SPOOL.wound, 0, 0])[1]).toBeLessThan(0)
    const { verts: loose } = tailShape()
    const end = loose.length - 10
    const angle = (i: number) => Math.atan2(loose[i + 1], loose[i])
    expect(loose[end]).toBeGreaterThan(0)
    expect(angle(end)).toBeLessThan(angle(0))
    // Evenly spaced, so that it comes and goes evenly, and its dashes are of one length.
    const steps = line.slice(1).map((p, i) => Math.hypot(...p.map((v, k) => v - line[i][k])))
    expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.4)
  })

  it('has a lattice in the spool’s sides, open between rim and hub, as wide as a reusable one', () => {
    const { verts, index } = spoolShape()
    const side = SPOOL.half - 0.6
    let [lo, hi, area] = [Infinity, -Infinity, 0]
    for (let t = 0; t < index.length; t += 3) {
      const p = [0, 1, 2].map(k => Array.from(verts.subarray(index[t + k] * 10, index[t + k] * 10 + 3)))
      for (const [x, y] of p) {
        lo = Math.min(lo, Math.hypot(x, y))
        hi = Math.max(hi, Math.hypot(x, y))
      }
      if (p.every(q => Math.abs(q[2] - side) < 0.01)) area += Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2
    }
    expect(hi).toBeCloseTo(100, 0)
    // The lattice covers less than half of what lies between the two rings.
    expect(area / (Math.PI * (91 ** 2 - 42 ** 2))).toBeLessThan(0.5)
    expect(area / (Math.PI * (91 ** 2 - 42 ** 2))).toBeGreaterThan(0.2)
    expect(index.length / 3).toBeLessThan(14_000)
  })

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
  const rest = { plate: -40, head: [0, 0] as [number, number], off: 0, fold: 0, lever: 0, unplugged: 0, turn: 0, push: 0 }
  it('moves the hose’s end with the connector, and lays both on the table, not through it', () => {
    for (const unplugged of [0, 0.3, 0.7, 1]) {
      const { parts, head } = place({ ...rest, unplugged })
      const plug = parts.slice(PART.plugA * 16, PART.plugA * 16 + 16)
      const plugged = hosePath(0, 0, 48, 0)
      const line = hosePath(head[0], head[1], 48, unplugged)
      at(plug, plugged[47]).forEach((v, k) => expect(v).toBeCloseTo(line[47][k], 2))
      expect(Math.min(...line.map(p => p[1]))).toBeGreaterThan(TABLE)
    }
  })

  /** The machine with its spine so far on its way down: every triangle of these parts, as three points. */
  function triangles (fold: number, head: [number, number], of: (part: number) => boolean) {
    const file = unpack(buffer, () => false)
    const verts = new Int16Array(file.verts.buffer)
    const { parts } = place({ ...rest, plate: ASIDE.plate, head, off: 1, fold, lever: 1, unplugged: 1 })
    const out: Array<Array<[number, number, number]>> = []
    for (let t = 0; t < file.index.length; t += 3) {
      const part = file.verts[file.index[t] * 16 + 6] >> 4
      if (!of(part)) continue
      out.push([0, 1, 2].map(k => at(parts.subarray(part * 16, part * 16 + 16), [0, 1, 2].map(a => verts[file.index[t + k] * 8 + a] * file.steps[0]) as [number, number, number])))
    }
    return out
  }
  /** Looking along one axis: for each millimetre of what is seen, the furthest that these triangles come to one side. */
  function reach (list: ReturnType<typeof triangles>, axis: 0 | 1, most: boolean) {
    const [u, v] = axis ? [0, 2] : [2, 1]
    const far = new Map<number, number>()
    for (const [a, b, c] of list) {
      const area = (b[u] - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (b[v] - a[v])
      if (Math.abs(area) < 1e-6) continue
      for (let y = Math.ceil(Math.min(a[v], b[v], c[v]) - 0.5); y + 0.5 <= Math.max(a[v], b[v], c[v]); y++) {
        for (let x = Math.ceil(Math.min(a[u], b[u], c[u]) - 0.5); x + 0.5 <= Math.max(a[u], b[u], c[u]); x++) {
          const m = ((x + 0.5 - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (y + 0.5 - a[v])) / area
          const n = ((b[u] - a[u]) * (y + 0.5 - a[v]) - (x + 0.5 - a[u]) * (b[v] - a[v])) / area
          if (m < 0 || n < 0 || m + n > 1) continue
          const d = a[axis] + (b[axis] - a[axis]) * m + (c[axis] - a[axis]) * n
          const key = (y + 400) * 1000 + x + 400
          const was = far.get(key)
          if (was === undefined || (most ? d > was : d < was)) far.set(key, d)
        }
      }
    }
    return far
  }
  /** How near two of these come, where both are seen; `keep` says which of the cells count. */
  const gap = (upper: Map<number, number>, lower: Map<number, number>, keep: (u: number, v: number) => boolean = () => true) =>
    Math.min(...[...upper].filter(([k]) => lower.has(k) && keep(k % 1000 - 400, Math.floor(k / 1000) - 400)).map(([k, d]) => d - lower.get(k)!))
  const SPINE: number[] = [PART.arm, PART.bed, PART.lever]

  it('lifts the spine straight out of its seat, its pin in the groove, and only then swings it', () => {
    let before = -1
    for (let step = 0; step <= 100; step++) {
      const fold = step / 100
      const m = spineAt(fold)
      const [, y, z] = at(m, [0, SEAT.y, SEAT.z])
      expect(z).toBeCloseTo(SEAT.z, 3)
      expect(y).toBeGreaterThanOrEqual(SEAT.y - 1e-3)
      expect(y).toBeLessThanOrEqual(SEAT.y + SEAT.lift + 1e-3)
      const turned = Math.atan2(m[6], m[5])
      if (y < SEAT.y + SEAT.lift - 0.01) expect(turned, `${fold}`).toBeCloseTo(0, 5)
      expect(turned).toBeGreaterThanOrEqual(before)
      before = turned - 1e-6
    }
    expect(before).toBeCloseTo(Math.PI / 2, 3)
  })

  it('lays it on the X rail, touching that and nothing else, no higher than the toolhead beside it', () => {
    const spine = triangles(1, ASIDE.head, p => SPINE.includes(p))
    const under = reach(triangles(1, ASIDE.head, p => !SPINE.includes(p) && p !== PART.head && p !== PART.clip && p !== PART.plugA), 1, true)
    // The seat holds the pin itself: what lies round that isn't looked at.
    const lies = gap(reach(spine, 1, false), under, (_, z) => z > -106)
    expect(lies).toBeGreaterThan(-0.4)
    expect(lies).toBeLessThan(0.5)
    const top = (list: typeof spine) => Math.max(...list.flat().map(p => p[1]))
    expect(top(spine)).toBeLessThan(top(triangles(1, ASIDE.head, p => p === PART.head)) + 3)
  })

  it('has the toolhead clear of it at the side, all the way down, and touching it when it has slid over', () => {
    const across = (fold: number, x: number) => gap(reach(triangles(fold, [x, ASIDE.head[1]], p => p === PART.head), 0, false), reach(triangles(fold, [x, ASIDE.head[1]], p => SPINE.includes(p)), 0, true))
    for (const fold of [0.6, 0.75, 0.9, 1]) expect(across(fold, ASIDE.head[0]), `${fold}`).toBeGreaterThan(8)
    const near = across(1, ASIDE.flush)
    expect(near).toBeGreaterThan(0)
    expect(near).toBeLessThan(0.8)
  })

  it('takes lever and carriage along with the spine', () => {
    expect(place({ ...rest, fold: 0.5 }).parts[PART.lever * 16 + 14]).not.toBeCloseTo(place(rest).parts[PART.lever * 16 + 14], 0)
    const { parts } = place({ ...rest, plate: ASIDE.plate, fold: 1 })
    expect(at(parts.subarray(PART.bed * 16, PART.bed * 16 + 16), [0, 0, SEAT.z])[1]).toBeCloseTo(SEAT.y + SEAT.lift, 1)
  })
})

describe('the plate on its way', () => {
  const corners: Array<[number, number, number]> = [-1, 1].flatMap(x => [-1, 1].flatMap(z => [0, -GLASS.t].map(y => [x * GLASS.x, y, z * GLASS.z] as [number, number, number])))
  const bed = (y: number) => {
    const m = id()
    m[13] = y
    return m
  }
  const way = (over: boolean, plate = 0) => Array.from({ length: 201 }, (_, i) => glassAt(bed(plate), i / 200, over))

  it('turns on the pin of its clip, which stays in its hooks until the plate is lifted out', () => {
    for (let off = 0; off < HOOK.off; off += 0.01) {
      const [, y, z] = at(glassAt(id(), off), [0, PIN.y, PIN.z])
      expect(Math.hypot(y - PIN.y, z - PIN.z)).toBeLessThan(0.01)
    }
    // It comes in at an angle, held there while it is hooked in, and snaps down in the last bit of its way.
    expect(plateTurn(HOOK.out)).toBeCloseTo(HOOK.angle, 2)
    expect(plateTurn(HOOK.off * 0.5)).toBeGreaterThan(HOOK.angle * 0.8)
    expect(plateTurn(0)).toBe(0)
  })

  it('takes its clip along: both are one piece all the way', () => {
    for (const off of [0, 0.2, 0.5, 0.9, 1]) {
      const p = place({ plate: 20, head: [0, 0], off, fold: 0, lever: 0, unplugged: 0, turn: 0, push: 0 })
      expect(Array.from(p.parts.subarray(PART.clip * 16, PART.clip * 16 + 16))).toEqual(Array.from(p.glass))
      // The carriage it leaves stays where it is.
      expect(p.parts[PART.bed * 16 + 13]).toBe(20)
    }
  })

  it('never jumps, never goes into the table, with something on it or without, from wherever its carriage is', () => {
    for (const over of [false, true]) {
      for (const plate of [-70, 0, 74]) {
        const all = way(over, plate)
        // The first bit is the snap itself.
        for (let i = 6; i < all.length; i++) {
          for (const c of corners) {
            expect(Math.hypot(...at(all[i], c).map((v, k) => v - at(all[i - 1], c)[k]))).toBeLessThan(11)
            expect(at(all[i], c)[1]).toBeGreaterThan(TABLE)
          }
        }
      }
    }
  })

  it('lies on the table beside the machine, on its clip and its far edge, turned over when something is on it', () => {
    const file = unpack(buffer, () => false)
    const verts = new Int16Array(file.verts.buffer)
    const clip = [...new Set(file.index)].filter(v => file.verts[v * 16 + 6] >> 4 === PART.clip).map(v => [0, 1, 2].map(k => verts[v * 8 + k] * file.steps[0]) as [number, number, number])
    for (const over of [false, true]) {
      // The same wherever the carriage was.
      const [m, other] = [glassAt(bed(-70), 1, over), glassAt(bed(74), 1, over)]
      m.forEach((v, i) => expect(v).toBeCloseTo(other[i], 3))
      const low = Math.min(...corners.map(c => at(m, c)[1]))
      const clipLow = Math.min(...clip.map(c => at(m, c)[1]))
      for (const y of [low, clipLow]) expect(Math.abs(y - TABLE)).toBeLessThan(0.6)
      expect(Math.sign(m[5])).toBe(over ? -1 : 1)
      expect(Math.abs(m[5])).toBeGreaterThan(0.99)
      // Beside the base, a square on its corner, and clear of where the hose lies.
      for (const c of [...corners, ...clip]) expect(at(m, c)[0] + at(m, c)[2]).toBeGreaterThan(130)
      for (const [x, , z] of hosePath(0, 0, 48, 1)) expect(x + z).toBeLessThan(130)
    }
  })

  it('is turned beside the machine, where what falls from it falls on the table', () => {
    // The same place for every height of the carriage, so the same print falls the same way.
    glassAt(bed(-70), LETS_GO, true).forEach((v, i) => expect(v).toBeCloseTo(glassAt(bed(74), LETS_GO, true)[i], 3))
    const m = glassAt(id(), LETS_GO, true)
    for (let a = 0; a < 6.28; a += 0.4) {
      const [x, , z] = at(m, [80 * Math.cos(a), -20, 80 * Math.sin(a)])
      expect(x + z).toBeGreaterThan(150)
    }
    // From there it is pulled out from under the print, along itself, and then goes on with its way without a jump.
    let before = m
    for (let ms = 10; ms < 1000; ms += 10) {
      const now = glassAt(id(), LETS_GO - ms / 2600, true, ms)
      if (ms < 250) expect(Math.abs([0, 1, 2].reduce((s, k) => s + (now[12 + k] - m[12 + k]) * m[4 + k], 0))).toBeLessThan(1)
      for (const c of corners) expect(Math.hypot(...at(now, c).map((v, k) => v - at(before, c)[k]))).toBeLessThan(14)
      before = now
    }
  })
})

describe('the hose, unplugged', () => {
  const hose = (off: number, head = [0, 0]) => hosePath(head[0], head[1], 48, off)
  it('lies on the table at the machine’s left, the same wherever the head is, its connector at its end', () => {
    for (const head of [[0, 0], [-60, 40], [70, -50]]) {
      const line = hose(1, head)
      const end = line[line.length - 1]
      expect(end[0]).toBeLessThan(-160)
      // Its last hand's breadth lies on the table, clear of the base.
      for (const [x, y, z] of line.slice(-22)) {
        expect(y).toBeLessThan(TABLE + 16)
        expect(Math.abs(x) + Math.abs(z)).toBeGreaterThan(150)
      }
      const plug = plugAt(head[0], head[1], 1)
      expect(at(plug, [-8.6, -87.4, 114.6]).map((v, k) => v - end[k]).every(v => Math.abs(v) < 0.01)).toBe(true)
      // The connector's lowest point is on the table, not in it.
      expect(at(plug, [-8, -98.4, 100])[1]).toBeCloseTo(TABLE + 0.4, 0)
    }
  })

  it('goes round the machine’s corner, not through it, without a jump', () => {
    let before = hose(0)
    for (let off = 0.02; off <= 1; off += 0.02) {
      const now = hose(off)
      const plug = at(plugAt(0, 0, off), [-8.6, -87.4, 100])
      if (plug[1] < -100) expect(Math.abs(plug[0]) + Math.abs(plug[2])).toBeGreaterThan(140)
      now.forEach((p, i) => expect(Math.hypot(...p.map((v, k) => v - before[i][k]))).toBeLessThan(26))
      before = now
    }
  })
})

describe('the spool on its wheel', () => {
  /** Points all over its near side: both faces, the rim and the edge of the hub. */
  const side: Array<[number, number, number]> = []
  for (const r of [SPOOL.hub, SPOOL.hub + 6, SPOOL.flange - 4, SPOOL.flange]) for (let a = 0; a < 72; a++) for (const z of [SPOOL.half, SPOOL.half - SPOOL.side]) side.push([r * Math.cos(a * Math.PI / 36), r * Math.sin(a * Math.PI / 36), z])
  const on = (off: number) => side.map(p => at(spoolAway(off), p))

  it('hangs by its hub on the wheel, its upper edge in the clip and its lower one behind the hook', () => {
    const now = on(0)
    expect(SPOOL.y + SPOOL.hub).toBeCloseTo(WHEEL.y + WHEEL.r)
    const [top, bottom] = [Math.max, Math.min].map(f => f(...now.map(p => p[1])))
    expect(top).toBeGreaterThan(CLIP.bottom + 2)
    expect(top).toBeLessThan(CLIP.spacer)
    expect(bottom).toBeLessThan(TONGUE.top - 2)
    expect(bottom).toBeGreaterThan(TONGUE.spacer.y + TONGUE.spacer.r)
    // In the gap all of them share, behind the spine.
    for (const [, , z] of now) {
      expect(z).toBeLessThan(CLIP.front)
      expect(z).toBeGreaterThan(CLIP.back)
    }
  })

  it('goes up into the clip at an angle, straightens and comes down onto the wheel, touching nothing', () => {
    let before = on(0)
    let highest = 0
    let angled = 0
    for (let off = 0; off <= 1.0001; off += 0.01) {
      const now = on(off)
      for (const [x, y, z] of now) {
        const said = `off ${off.toFixed(2)}: ${x.toFixed(0)} ${y.toFixed(1)} ${z.toFixed(1)}`
        // The spine's back, down to its foot.
        if (Math.abs(x) < 31 && y > -140 && y < 109) expect(z, said).toBeLessThan(CLIP.front + 0.1)
        // The clip's plate and its lower spacer; the hook's plate.
        const plate = z < CLIP.back - 0.05 && z > WHEEL.back
        if (plate && Math.abs(x) < CLIP.x) expect(y, said).toBeLessThan(CLIP.bottom)
        if (z > CLIP.back && Math.abs(x) < 3) expect(y, said).toBeLessThan(CLIP.spacer)
        if (plate && Math.abs(x) < TONGUE.x) expect(y, said).toBeGreaterThan(TONGUE.top)
        // The wheel: only the hub's inner edge ever comes near it.
        if (z > WHEEL.back) expect(Math.hypot(x, y - WHEEL.y), said).toBeGreaterThan(WHEEL.r - 0.1)
      }
      now.forEach((p, i) => expect(Math.hypot(...p.map((v, k) => v - before[i][k]))).toBeLessThan(12))
      before = now
      const top = Math.max(...now.filter(p => p[2] > CLIP.back - 1).map(p => p[1]))
      highest = Math.max(highest, top)
      // It is at an angle while its edge is still up in the clip.
      if (top > CLIP.bottom + 6) angled = Math.max(angled, Math.atan2(spoolAway(off)[6], spoolAway(off)[5]))
    }
    expect(highest).toBeGreaterThan(SPOOL.y + SPOOL.flange + 6)
    expect(angled).toBeGreaterThan(0.08)
  })
})
