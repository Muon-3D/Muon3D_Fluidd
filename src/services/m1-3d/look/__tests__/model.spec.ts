import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { headToWorld, plateTopForZ, worldToHead } from '../../drag-map'
import { ASIDE, at, CLIP, FOOT, GLASS, glassAt, HOOK, HOSE_END, HOSE_ROOT, hosePath, id, KNOB, LETS_GO, NOZZLE, PART, PIN, place, plateTurn, plugAt, rootAt, SEAT, spineAt, SPOOL, spoolAway, spoolTurn, TABLE, TONGUE, WHEEL } from '../rig'
import { beltPlaces, beltShape } from '../belts'
import { baseSide, connectors, headBits, OPENINGS, STANDS_IN } from '../fittings'
import { HOSE, HOUSING, outsideHousing, plugShape, spoolShape, STRAND_RINGS, STRAND_ROUND, strandShape, tailShape, unpack, WALL_HOLE, type Shape } from '../shapes'

const file = inflateRawSync(readFileSync(resolve(__dirname, '../../../../assets/m1/m1-look.bin')))
const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer

describe('the light model', () => {
  const m = unpack(buffer, p => p === PART.head)
  const pos = new Int16Array(m.verts.buffer)
  const partOf = (v: number) => m.verts[v * 16 + 6] >> 4

  it('has every part but the belt and the hose’s connectors, which are drawn by rule, inside the machine’s size', () => {
    const seen = new Set<number>()
    for (const v of m.index) {
      seen.add(partOf(v))
      expect(Math.abs(pos[v * 8] * m.steps[0])).toBeLessThan(140)
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(Object.values(PART).filter(p => p !== PART.plugA && p !== PART.plugB && p !== PART.belt))
  })

  it('keeps what moves with the head in a run of its own', () => {
    expect(m.still).toBeGreaterThan(0)
    expect([...m.index.slice(0, m.still)].some(v => partOf(v) === PART.head)).toBe(false)
    expect([...m.index.slice(m.still)].every(v => partOf(v) === PART.head)).toBe(true)
  })

  it('has the nozzle and the plate where a hand that drags them thinks they are', () => {
    // The nozzle's tip as it is in the file: the head's highest point round its axis.
    const tip = [0, -Infinity, 0]
    const { verts: bits } = headBits()
    const near = (at: number[]) => { if (Math.hypot(at[0] - NOZZLE.x, at[2] - NOZZLE.z) < 0.2 + (at[1] > NOZZLE.y - 0.1 ? 0.8 : 0) && at[1] > tip[1]) tip.splice(0, 3, NOZZLE.x, at[1], NOZZLE.z) }
    for (let v = 0; v < bits.length; v += 10) near(Array.from(bits.subarray(v, v + 3)))
    // And nothing of the shell is left there.
    for (const v of m.index) if (partOf(v) === PART.head) near([0, 1, 2].map(k => pos[v * 8 + k] * m.steps[0]))
    expect(tip[1]).toBeCloseTo(NOZZLE.y, 5)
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
    // Beside the base's wall it hangs in one bow: further and further out to about halfway, then nearer and nearer, never a corner.
    const past = line.findIndex(([x], j) => j > left && x < -FOOT.x)
    const bow = line.slice(past, -5).map(([x, , z]) => (-x - z - 137) / Math.SQRT2)
    const widest = bow.indexOf(Math.max(...bow))
    expect(bow[widest]).toBeGreaterThan(24)
    expect(bow[widest]).toBeLessThan(31)
    expect(widest / bow.length).toBeGreaterThan(0.35)
    expect(widest / bow.length).toBeLessThan(0.65)
    bow.slice(1).forEach((d, i) => expect(Math.sign(d - bow[i]) * (i < widest ? 1 : -1), `${i}`).toBeGreaterThanOrEqual(0))
    for (let j = past + 1; j < line.length - 1; j++) {
      const [p, q] = [line[j].map((v, k) => v - line[j - 1][k]), line[j + 1].map((v, k) => v - line[j][k])]
      expect(p.reduce((sum, v, k) => sum + v * q[k], 0) / Math.hypot(...p) / Math.hypot(...q), `${j}`).toBeGreaterThan(0.97)
      // And it bends one way only, seen from above.
      if (j < line.length - 6) expect(p[0] * q[2] - p[2] * q[0], `${j}`).toBeLessThan(1e-3)
    }
    // It goes in at a slant, more along the wall than through it.
    const [e, f] = [line[line.length - 1], line[line.length - 4]]
    expect(Math.abs(e[0] - f[0] + e[2] - f[2])).toBeLessThan(Math.abs(e[0] - f[0] - e[2] + f[2]))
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

  const shapes: Record<string, () => Shape> = { plug: plugShape, 'on the toolhead': headBits, 'the hose’s connectors': connectors, 'the base’s side with its opening': baseSide, belt: beltShape, spool: spoolShape, strand: strandShape, 'loose end': tailShape }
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
  /** The belt over the rail, which is the highest thing on it. */
  function belt (hz: number) {
    const { verts, index, runs: { rail: [from, count] } } = beltShape()
    return Array.from({ length: count / 3 }, (_, t) => [0, 1, 2].map(k => at(beltPlaces(hz).rail, Array.from(verts.subarray(index[from + t * 3 + k] * 10, index[from + t * 3 + k] * 10 + 3)) as [number, number, number])))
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
    const under = reach(triangles(1, ASIDE.head, p => !SPINE.includes(p) && p !== PART.head && p !== PART.clip && p !== PART.plugA).concat(belt(ASIDE.head[1] - NOZZLE.z)), 1, true)
    // The seat holds the pin itself: what lies round that isn't looked at.
    const lies = gap(reach(spine, 1, false), under, (_, z) => z > -106)
    // On the belt, which gives a little.
    expect(lies).toBeGreaterThan(-0.6)
    expect(lies).toBeLessThan(0.5)
    const top = (list: typeof spine) => Math.max(...list.flat().map(p => p[1]))
    // The nozzle's tip is the highest of the toolhead.
    expect(top(spine)).toBeLessThan(NOZZLE.y + 3)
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
      // With a gap everyone sees: the base ends at 128 there, and along this slant that is 40 mm.
      for (const c of [...corners, ...clip]) expect(at(m, c)[0] + at(m, c)[2]).toBeGreaterThan(128 + 40 * Math.SQRT2)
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

describe('the hose', () => {
  const both = connectors()
  type Place = [number, number, number]
  /** Every corner of one of its two connectors, in the place it is plugged in. */
  const corners = ([from, count]: [number, number]) => [...new Set(both.index.slice(from, from + count))].map(v => Array.from(both.verts.subarray(v * 10, v * 10 + 3)) as Place)
  const ends: Array<{ of: Place[], on: (off: number, head?: number[]) => Float32Array, held: { at: Place } }> = [
    { of: corners(both.head), on: (off: number, head = [0, 0]) => plugAt(head[0], head[1], off), held: HOSE_END },
    { of: corners(both.root), on: (off: number) => rootAt(off), held: HOSE_ROOT }
  ]
  const moved = (m: Float32Array, p: Place) => Math.hypot(...at(m, p).map((v, k) => v - p[k]))

  it('is as long as ever, and held in both its connectors, on its whole way off and wherever the toolhead is', () => {
    for (const head of [[0, 0], [-60, 40], [70, -50]]) {
      for (let off = 0; off <= 1; off += 0.05) {
        const line = hosePath(head[0], head[1], 48, off)
        const long = line.slice(1).reduce((sum, p, i) => sum + Math.hypot(...p.map((v, k) => v - line[i][k])), 0)
        expect(Math.abs(long - HOSE.long), `${head} ${off}`).toBeLessThan(6)
        for (const [end, { on, held }] of [[47, ends[0]], [0, ends[1]]] as const) at(on(off, head), held.at).forEach((v, k) => expect(v).toBeCloseTo(line[end][k], 1))
        for (const [, y] of line) expect(y).toBeGreaterThan(TABLE + 10)
      }
    }
  })

  it('comes off the toolhead first, then out of the base’s wall, and only then is it laid down', () => {
    const [head, root] = ends.map(({ on, held }) => (off: number) => moved(on(off), held.at))
    let [free, away] = [0, 0]
    for (let off = 0; off <= 1; off += 0.01) {
      if (head(off) < 40) expect(root(off)).toBe(0)
      else free ||= off
      // Drawn out straight, by more than what sticks in the wall.
      if (root(off) > 0 && root(off) < 20) expect(at(rootAt(off), HOSE_ROOT.at)[2]).toBeGreaterThan(HOSE_ROOT.at[2])
      if (root(off) > 40) away ||= off
    }
    expect(free).toBeGreaterThan(0)
    expect(away).toBeGreaterThan(free)
    expect(away).toBeLessThan(0.6)
  })

  it('lies on the table at the machine’s left, the same wherever the head is, both connectors on it and clear of the base', () => {
    for (const head of [[0, 0], [-60, 40], [70, -50]]) {
      for (const [x, y, z] of hosePath(head[0], head[1], 48, 1)) {
        expect(y).toBeLessThan(TABLE + 16)
        expect(x).toBeLessThan(-140)
        expect(Math.abs(x) + Math.abs(z)).toBeGreaterThan(150)
      }
      for (const { of, on } of ends) {
        const lie = of.map(p => at(on(1, head), p))
        const low = Math.min(...lie.map(p => p[1]))
        expect(Math.abs(low - TABLE)).toBeLessThan(0.8)
        for (const [x, , z] of lie) expect(Math.abs(x) + Math.abs(z)).toBeGreaterThan(145)
      }
    }
  })

  it('goes round the machine’s corner, not through it, without a jump', () => {
    let before = hosePath(0, 0, 48, 0)
    for (let off = 0.02; off <= 1; off += 0.02) {
      const now = hosePath(0, 0, 48, off)
      now.forEach((p, i) => expect(Math.hypot(...p.map((v, k) => v - before[i][k])), `${off}`).toBeLessThan(26))
      before = now
      for (const { of, on } of ends) {
        const m = on(off)
        if (moved(m, of[0]) < 25) continue
        for (const p of of) {
          const [x, y, z] = at(m, p)
          if (y < -107) expect(Math.abs(x) + Math.abs(z), `${off}`).toBeGreaterThan(134)
        }
      }
    }
  })

  /** All corners of a shape, in its own place. */
  const all = ({ verts, index }: Shape, from = 0) => [...new Set(index.slice(from))].map(v => Array.from(verts.subarray(v * 10, v * 10 + 3)) as Place)

  it('goes into the base along the machine’s own line, its end cut square to that and all of it inside its opening', () => {
    const root = ends[1].of
    const front = Math.min(...root.map(p => p[2]))
    expect(front).toBeCloseTo(HOSE_ROOT.face[2], 0)
    // Square: the whole end is at one place on that line, though the wall there runs at 45 degrees to it.
    const end = root.filter(p => p[2] < front + 0.1)
    expect(Math.max(...end.map(p => p[0])) - Math.min(...end.map(p => p[0]))).toBeGreaterThan(17)
    expect(Math.max(...end.map(p => p[1])) - Math.min(...end.map(p => p[1]))).toBeGreaterThan(27)
    // Behind the wall it lies in the opening, a hair away from its sides all round.
    const [left, right, low, high] = [-87.1, -66.45, -145.7, -114.8]
    for (const [x, y, z] of root) {
      if (z > x + HOSE_ROOT.wall) continue
      expect(x).toBeGreaterThan(left + 0.1)
      expect(x).toBeLessThan(right - 0.1)
      expect(y).toBeGreaterThan(low + 0.1)
      expect(y).toBeLessThan(high - 0.1)
    }
    // At its left the seam is just outside the wall, as on a real one.
    expect(HOSE_ROOT.face[2] + 11).toBeGreaterThan(left + HOSE_ROOT.wall + 3)
  })

  it('has a tube and a plug standing in the base’s opening, wholly inside the wall and apart, and only holes for them in the connector', () => {
    const { tube, plug } = STANDS_IN
    expect(plug.x - plug.wide / 2 - (tube.x + tube.r)).toBeGreaterThan(-0.05)
    const inside = all(baseSide(), baseSide().wall)
    const out = Math.max(...inside.map(([x, , z]) => z - x))
    expect(out).toBeCloseTo(HOSE_ROOT.wall, 1)
    // Nothing of the connector comes out further than its end.
    expect(Math.min(...ends[1].of.map(p => p[2]))).toBeGreaterThan(HOSE_ROOT.face[2] - 0.1)
    // Drawn straight out, that end is clear of the wall before the connector goes anywhere else.
    let first = 0
    for (let off = 0; off <= 1; off += 0.005) if (Math.abs(at(rootAt(off), HOSE_ROOT.face)[0] - HOSE_ROOT.face[0]) < 1.2) first = off
    expect(at(rootAt(first), HOSE_ROOT.face)[2]).toBeGreaterThan(-66.45 + HOSE_ROOT.wall)
  })

  it('has the wall whole round that opening, and nothing of the light model’s ragged one left in it', () => {
    const { verts, index, wall } = baseSide()
    // As large as its rectangle less the opening.
    const p = (i: number) => { const [x, y, z] = verts.subarray(index[i] * 10, index[i] * 10 + 3); return [(x + z) / Math.SQRT2, y] }
    let area = 0
    for (let t = 0; t < wall; t += 3) {
      const [a, q, c] = [p(t), p(t + 1), p(t + 2)]
      area += Math.abs((q[0] - a[0]) * (c[1] - a[1]) - (q[1] - a[1]) * (c[0] - a[0])) / 2
    }
    expect(area).toBeGreaterThan(140.2 * 43 - 29.4 * 31)
    expect(area).toBeLessThan(140.2 * 43 - 29.4 * 31 * 0.8)
    const file = unpack(buffer, () => false)
    const pos = new Int16Array(file.verts.buffer)
    for (let t = 0; t < file.index.length; t += 3) {
      if (file.verts[file.index[t] * 16 + 6] >> 4 !== PART.base) continue
      const [x, y, z] = [0, 1, 2].map(k => [0, 1, 2].reduce((sum, c) => sum + pos[file.index[t + c] * 8 + k], 0) / 3 * file.steps[0])
      const within = x > -86 && x < -67.5 && y > -141 && y < -119 && z > 52.5 && z - x < HOSE_ROOT.wall + 1
      expect(within, `${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`).toBe(false)
    }
  })

  it('covers the toolhead’s openings while it is plugged in, but half of the screw’s hole', () => {
    const { upper, lower, round, screw } = OPENINGS
    // The collar: from z 73.4 on at the side to x 6.9 in front, and from here up to there. With the bevel round each opening.
    for (const [low, high] of [[upper.y - upper.high, upper.y + upper.high], [lower.y - lower.high, lower.y + lower.high], [round.y - round.r, round.y + round.r], [screw.y - screw.r, screw.y + screw.r]]) {
      expect(high + 0.35).toBeLessThan(-75.25)
      expect(low - 0.35).toBeGreaterThan(-97.1)
    }
    expect(round.x + round.r + 0.35).toBeLessThan(6.9)
    // Cut straight back, the slots go through the round corner: each begins on it and stays on the housing.
    for (const { x, wide } of [upper, lower]) {
      expect(x - wide).toBeGreaterThan(HOUSING.left + 1)
      expect(x - wide).toBeLessThan(HOUSING.left + HOUSING.round)
    }
    // None runs into another.
    expect(upper.y - upper.high).toBeGreaterThan(lower.y + lower.high)
    expect(lower.x + lower.wide).toBeLessThan(round.x - round.r)
    expect(Math.abs(lower.mouth.x - lower.x) + lower.mouth.wide).toBeLessThan(lower.wide)
    expect(Math.abs(lower.mouth.y - lower.y) + lower.mouth.high).toBeLessThan(lower.high)
  })

  it('has on the toolhead’s connector what goes into those openings, straight back, and nothing else that would meet the housing', () => {
    const { upper, lower: { mouth }, round } = OPENINGS
    const within = [
      ([x, y]: Place) => Math.abs(x - upper.x) < upper.wide - 0.2 && Math.abs(y - upper.y) < upper.high - 0.2,
      ([x, y]: Place) => Math.abs(x - mouth.x) < mouth.wide - 0.05 && Math.abs(y - mouth.y) < mouth.high - 0.05,
      ([x, y]: Place) => Math.hypot(x - round.x, y - round.y) < round.bore
    ]
    const met = [0, 0, 0]
    for (const p of ends[0].of) {
      if (outsideHousing(p[0], p[2]) > -0.05) continue
      const i = within.findIndex(f => f(p))
      expect(i, p.map(v => v.toFixed(1)).join()).toBeGreaterThanOrEqual(0)
      met[i]++
    }
    for (const n of met) expect(n).toBeGreaterThan(20)
  })

  it('has nothing black hanging out under the toolhead’s shell', () => {
    const file = unpack(buffer, () => false)
    const pos = new Int16Array(file.verts.buffer)
    for (const v of file.index) if (file.verts[v * 16 + 6] === ((PART.head << 4) | 8)) expect(pos[v * 8 + 1] * file.steps[0]).toBeGreaterThan(-104.5)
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
