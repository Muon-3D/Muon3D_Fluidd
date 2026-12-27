// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
import { GLASS, PART, SPOOL, TONGUE, cross, dot, sub, unit, along, type V3 } from './rig'

/** The shapes drawn besides the model: the glass, the hose, the spool and the filament off it. */
export interface Shape { verts: Float32Array, index: Uint32Array }

/** The machine as it is drawn: 16 bytes a vertex (place, part and material, normal, shade), three corners a triangle. */
interface Model { bytes: Uint8Array, index: Uint32Array, scale: number[] }

/**
 * The packed machine. The index counts back from the newest vertex; each vertex is guessed from the triangle it is first
 * met in, and the file holds only how far off the guess was.
 */
function decode (buf: ArrayBuffer): Model {
  const [verts, count, , ...steps] = new Uint32Array(buf, 0, 6)
  const src = new Uint8Array(buf, 24)
  const zig = (v: number) => (v >> 1) ^ -(v & 1)
  const index = new Uint32Array(count)
  let [p, top] = [verts * 13, 0]
  for (let i = 0; i < count; i++) {
    let [d, s, b] = [0, 0, 0]
    do {
      b = src[p++]
      d |= (b & 127) << s
      s += 7
    } while (b & 128)
    index[i] = top - d
    if (!d) top++
  }
  const P = new Int16Array(verts * 3)
  const S = new Int8Array(verts * 6)
  const out = new ArrayBuffer(verts * 16)
  const pos = new Int16Array(out)
  const rest = new Int8Array(out)
  const bytes = new Uint8Array(out)
  let v = 0
  for (let t = 0; t < count; t += 3) {
    for (let q = 0; q < 3; q++) {
      if (index[t + q] !== v) continue
      const [b, c] = [index[t + ((q + 1) % 3)], index[t + ((q + 2) % 3)]]
      const [hb, hc] = [b < v, c < v]
      const a = hb ? b : hc ? c : v - 1
      let o = -1
      if (hb && hc) {
        for (let u = t - 3; u >= 0 && u > t - 27 && o < 0; u -= 3) {
          const [x, y, z] = [index[u], index[u + 1], index[u + 2]]
          if ((x === b || y === b || z === b) && (x === c || y === c || z === c)) o = x !== b && x !== c ? x : y !== b && y !== c ? y : z !== b && z !== c ? z : -1
        }
      }
      for (let k = 0; k < 3; k++) {
        const guess = o >= 0 ? P[b * 3 + k] + P[c * 3 + k] - P[o * 3 + k] : a >= 0 ? P[a * 3 + k] : 0
        P[v * 3 + k] = guess + zig(src[k * 2 * verts + v] | (src[(k * 2 + 1) * verts + v] << 8))
        pos[v * 8 + k] = P[v * 3 + k]
      }
      for (let k = 0; k < 6; k++) {
        S[v * 6 + k] = (a >= 0 ? S[a * 6 + k] : 0) + zig(src[(6 + k) * verts + v])
        rest[v * 16 + (k < 2 ? 8 + k : 10 + k)] = S[v * 6 + k]
      }
      rest[v * 16 + 6] = src[12 * verts + v]
      v++
    }
  }
  return { bytes, index, scale: steps }
}

/**
 * The base's front left wall round the opening for the hose, that opening, and what is behind it: its edge is ragged in the
 * light model, so all of this is drawn by rule (fittings.ts baseSide).
 */
function atOpening (corners: number[][], kind: number): boolean {
  // Along the wall, up, and out of the base's middle.
  const wall = corners.map(([x, y, z]) => [(x + z) * Math.SQRT1_2, y, (z - x) * Math.SQRT1_2])
  const [lo, hi] = [Math.min, Math.max].map(f => [0, 1, 2].map(k => f(...wall.map(p => p[k]))))
  const near = hi[0] > -23 && lo[0] < 10 && hi[1] > -147.5 && lo[1] < -113
  if (kind === VOID) {
    // In the way of the opening itself, which leads in to the back.
    for (let i = 0; i <= 12; i++) {
      for (let j = 0; j <= 12 - i; j++) {
        const [x, y, z] = [0, 1, 2].map(k => corners[0][k] + (corners[1][k] - corners[0][k]) * i / 12 + (corners[2][k] - corners[0][k]) * j / 12)
        if (x > -87.6 && x < -66 && y > -146 && y < -114.5 && z > 51.5) return true
      }
    }
    return false
  }
  if (kind !== 0 || !near) return false
  return lo[2] > 101.6 || (lo[2] > 84 && lo[0] > -37 && hi[0] < 12 && lo[1] > -147.5 && hi[1] < -113)
}

/** The toolhead's housing seen from above, round its corner at the front left: its left face, its front, and the bend between. Measured in the machine's own model. */
export const HOUSING = { left: -19.43, front: 84.37, round: 12.5 }
/** How far outside of that a point is, mm; inside it counts below 0. */
export function outsideHousing (x: number, z: number): number {
  const { left, front, round } = HOUSING
  const [a, b] = [left + round - x, z - front + round]
  return a > 0 && b > 0 ? Math.hypot(a, b) - round : Math.max(a, b) - round
}
/** Of the light model's housing, what lies in the skin that is drawn by rule in its place (fittings.ts headBits). */
const atCorner = (corners: number[][]) => corners.every(([x, y, z]) => z > 65.9 && x < 39.5 && y > -104.95 && y < -75.6 && outsideHousing(x, z) > -0.6)

/** What the light model has where a real M1 looks different: the part, the box it lies in, and of which materials if not of all. */
const LEFT_OUT: ReadonlyArray<[part: number, low: V3, high: V3, kinds?: number[]]> = [
  // The nozzle in its silicone, which looked charred.
  [PART.head, [-9.2, -94.2, -14.75], [10.4, -70, 7.3], [4, 6, 8, 10]],
  // The filled sign for heat, and what is seen through it.
  [PART.head, [14, -81.5, -6.5], [46, -75, 9.5], [4, 9, 10]],
  // The seam of the hose's connector, which comes off with it.
  [PART.head, [-22.6, -97.4, 85.4], [7, -75, 88]]
]
/** The black surface behind openings, by the number the model gives its materials. */
const VOID = 8
/** Where the light model's deck has a hair crack, from the spine's foot to the fan's opening: a strip just under it, x and z of its corners. */
const CRACK = [[-24.9, -98.6], [-22.9, -97.9], [-52, -11.5], [-49.8, -11]]

/** Where the filled sign was cut through the toolhead's top: closed, x and z of the corners. */
const CLOSED = [[23.5, -8.5], [23.5, 3.5], [38.5, -8.5], [38.5, 3.5]]

/**
 * Flaws of the light model put right: the crack is closed from below, and where the filled sign was cut through; what closes
 * the head's openings from behind but is counted with the hose's connector stays with the head (a corner both use is made
 * twice, or it would be stretched between the two); and what is drawn better by rule is left out.
 */
function mend ({ bytes, index, scale }: Model): Model {
  const pos = new Int16Array(bytes.buffer)
  const ours = (PART.plugA << 4) | VOID
  const strays: number[] = []
  for (let t = 0; t < index.length; t += 3) {
    const corners = [index[t], index[t + 1], index[t + 2]]
    if (corners.every(v => bytes[v * 16 + 6] === ours) && corners.some(v => pos[v * 8] > 11 * scale[0])) strays.push(t)
  }
  const twins = new Map<number, number>()
  const n = bytes.length / 16
  for (const t of strays) for (let k = 0; k < 3; k++) if (!twins.has(index[t + k])) twins.set(index[t + k], n + CRACK.length + CLOSED.length + twins.size)
  const added = CRACK.length + CLOSED.length
  const more = new Uint8Array((n + added + twins.size) * 16)
  more.set(bytes)
  const at = new Int16Array(more.buffer)
  CRACK.forEach(([x, z], i) => {
    at.set([x, -107.25, z].map(v => Math.round(v * scale[0])), (n + i) * 8)
    more.set([0, scale[1]], (n + i) * 16 + 8)
  })
  CLOSED.forEach(([x, z], i) => {
    const v = n + CRACK.length + i
    at.set([x, -75.1, z].map(p => Math.round(p * scale[0])), v * 8)
    more.set([0, scale[1]], v * 16 + 8)
    more[v * 16 + 6] = PART.head << 4
  })
  for (const [from, to] of twins) {
    more.copyWithin(to * 16, from * 16, from * 16 + 16)
    more[to * 16 + 6] = (PART.head << 4) | VOID
  }
  // What is black behind the toolhead's openings hangs out under its shell, 2 mm: pulled up into it.
  const under = Math.round(-104.3 * scale[0])
  for (let v = 0; v < more.length / 16; v++) if (more[v * 16 + 6] === ((PART.head << 4) | VOID) && at[v * 8 + 1] < under) at[v * 8 + 1] = under
  const all = new Uint32Array(index.length + 12)
  all.set(index)
  for (const t of strays) for (let k = 0; k < 3; k++) all[t + k] = twins.get(index[t + k])!
  all.set([0, 2, 1, 1, 2, 3].flatMap((i, k, one) => k ? [] : [...one.map(c => n + c), ...[0, 1, 2, 1, 3, 2].map(c => n + CRACK.length + c)]), index.length)
  const place = (v: number) => [0, 1, 2].map(k => at[v * 8 + k] / scale[0])
  /** Left out, since it is drawn by rule (fittings.ts, belts.ts) or in the shader: the hose's connectors, the belt, and everything of a part that lies in one of these boxes. */
  const gone = new Uint8Array(all.length / 3)
  for (let t = 0; t < gone.length; t++) {
    const [part, kind] = [more[all[t * 3] * 16 + 6] >> 4, more[all[t * 3] * 16 + 6] & 15]
    if (part === PART.base && atOpening([0, 1, 2].map(k => place(all[t * 3 + k])), kind)) gone[t] = 1
    if (part === PART.head && kind === 0 && atCorner([0, 1, 2].map(k => place(all[t * 3 + k])))) gone[t] = 1
    if (part === PART.plugA || part === PART.plugB || part === PART.belt || LEFT_OUT.some(([p, lo, hi, kinds]) => p === part && (!kinds || kinds.includes(kind)) && [0, 1, 2].every(k => place(all[t * 3 + k]).every((v, a) => v >= lo[a] && v <= hi[a])))) gone[t] = 1
  }
  return { bytes: more, index: all.filter((_, i) => !gone[(i - i % 3) / 3]), scale }
}

/** The machine, its triangles in two runs: the parts that stay while a print runs, then the ones that move with the head. */
export function unpack (buf: ArrayBuffer, moving: (part: number) => boolean) {
  const { bytes, index, scale } = mend(decode(buf))
  const sorted = new Uint32Array(index.length)
  let n = 0
  let still = 0
  for (const run of [false, true]) {
    for (let t = 0; t < index.length; t += 3) {
      if (moving(bytes[index[t] * 16 + 6] >> 4) !== run) continue
      sorted.set(index.subarray(t, t + 3), n)
      n += 3
    }
    if (!run) still = n
  }
  return { verts: bytes, index: sorted, still, steps: scale.map(v => 1 / v) as V3 }
}

/** The glass with its round corners: position, normal, and (edge?, across it, along it). */
export function glassShape (): Shape {
  const v: number[] = []
  const ix: number[] = []
  const { x: X, z: Z, t: T, round: R } = GLASS
  const STEPS = 7
  /** Round it from the back left, with the way each point faces; and which side it belongs to, for the light that runs along. */
  const rim = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([sx, sz], c) => Array.from({ length: STEPS + 1 }, (_, i) => {
    const a = Math.PI * (1 + c / 2 + i / STEPS / 2)
    return { x: sx * (X - R) + R * Math.cos(a), z: sz * (Z - R) + R * Math.sin(a), nx: Math.cos(a), nz: Math.sin(a), at: c + (i - STEPS / 2) / STEPS * 0.2 }
  }))
  for (const y of [-T, 0]) {
    const s = v.length / 9
    v.push(0, y, 0, 0, y ? -1 : 1, 0, 0, 0, 0)
    for (const p of rim) v.push(p.x, y, p.z, 0, y ? -1 : 1, 0, 0, 0, 0)
    rim.forEach((_, i) => ix.push(s, s + 1 + i, s + 1 + (i + 1) % rim.length))
  }
  rim.forEach((a, i) => {
    const b = rim[(i + 1) % rim.length]
    const s = v.length / 9
    const end = b.at < a.at ? b.at + 4 : b.at
    for (const [p, u] of [[a, a.at], [b, end]] as const) for (const y of [0, -T]) v.push(p.x, y, p.z, p.nx, 0, p.nz, 1, y ? 1 : 0, u)
    ix.push(s, s + 1, s + 2, s + 2, s + 1, s + 3)
  })
  return { verts: new Float32Array(v), index: new Uint32Array(ix) }
}

/** A tube along points, `each(j)` giving its radius, how the surface slopes there and what goes with the vertex. */
export function tube (points: V3[], round: number, wide: number, each: (t: number, j: number) => { r: number, slope: number, extra: number[] }, into?: Float32Array): Shape {
  const n = points.length
  const step = 6 + wide
  const verts = into ?? new Float32Array(n * (round + 1) * step)
  let u: V3 = [0, 1, 0]
  let o = 0
  for (let j = 0; j < n; j++) {
    const d = unit(sub(points[Math.min(n - 1, j + 1)], points[Math.max(0, j - 1)]))
    u = unit(along(u, d, -dot(u, d)))
    const s = cross(d, u)
    const { r, slope, extra } = each(j / (n - 1), j)
    for (let i = 0; i <= round; i++) {
      const a = (i / round) * Math.PI * 2
      const [c, k] = [Math.cos(a), Math.sin(a)]
      for (let q = 0; q < 3; q++) {
        const m = u[q] * c + s[q] * k
        verts[o + q] = points[j][q] + m * r
        verts[o + 3 + q] = m - d[q] * slope
      }
      for (let q = 0; q < wide; q++) verts[o + 6 + q] = extra[q]
      o += step
    }
  }
  return { verts, index: tubeIndex(n, round) }
}
function tubeIndex (n: number, round: number): Uint32Array {
  const ix = new Uint32Array((n - 1) * round * 6)
  let q = 0
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < round; i++) {
      const p = j * (round + 1) + i
      ix.set([p, p + 1, p + round + 1, p + 1, p + round + 2, p + round + 1], q)
      q += 6
    }
  }
  return ix
}

/** The hose: how long it is between where its two connectors hold it, mm, and how its spiral rib runs round it. */
export const HOSE = { long: 380, ribs: 50, wall: 8.6, rib: 1.6 }
const HOSE_ROUND = 14
const HOSE_STEP = 11
/**
 * The hose's skin along evenly spaced points: place, the way out from its middle, the way round (radians) and along it
 * (0 to 1), and its direction. The rib is one long spiral: what it is made of, and what is in the hose, the shader works out.
 */
export function hoseSkin (points: V3[], verts = new Float32Array(points.length * (HOSE_ROUND + 1) * HOSE_STEP)): Float32Array {
  const n = points.length
  let u: V3 = [0, 1, 0]
  let o = 0
  for (let j = 0; j < n; j++) {
    const d = unit(sub(points[Math.min(n - 1, j + 1)], points[Math.max(0, j - 1)]))
    u = unit(along(u, d, -dot(u, d)))
    const s = cross(d, u)
    const t = j / (n - 1)
    for (let i = 0; i <= HOSE_ROUND; i++) {
      const a = i / HOSE_ROUND
      const [c, k] = [Math.cos(a * Math.PI * 2), Math.sin(a * Math.PI * 2)]
      const x = t * HOSE.ribs - a
      // Mm from the middle of the rib, along the hose.
      const from = (x - Math.floor(x) - 0.5) * HOSE.long / HOSE.ribs
      const r = HOSE.wall + HOSE.rib * Math.max(0, 1 - (from / 2.3) ** 2)
      for (let q = 0; q < 3; q++) {
        const m = u[q] * c + s[q] * k
        verts[o + q] = points[j][q] + m * r
        verts[o + 3 + q] = m
        verts[o + 8 + q] = d[q]
      }
      verts[o + 6] = a * Math.PI * 2
      verts[o + 7] = t
      o += HOSE_STEP
    }
  }
  return verts
}
export const hoseIndex = (n: number) => tubeIndex(n, HOSE_ROUND)

/** Kinds of the things drawn beside the model (glsl.ts thingF): the spool's plastic, filament, dark rubber. */
const [PLASTIC, FILAMENT] = [0, 1]
const GRAPHITE = [0.072, 0.080, 0.085]
const DARK = [0.012, 0.013, 0.014]
/** The lattice in the spool's sides: from the middle of one cell to the next, and how wide a bar between two is, mm. */
const [CELL, BAR] = [17, 2.9]
/** The smooth ring at the rim, and the one round the hub, each this wide; the lattice runs in under both. */
const [RIM, RING] = [9, 15]

/** The spool about its own axis (z), in its own place: position, normal, colour and kind. */
export function spoolShape (): Shape {
  const v: number[] = []
  const ix: number[] = []
  const N = 80
  /** A surface turned from a profile of (radius, z) pairs. */
  const turned = (profile: number[][], colour: number[], kind: number, n = N) => {
    for (let k = 0; k + 1 < profile.length; k++) {
      const [[r0, z0], [r1, z1]] = [profile[k], profile[k + 1]]
      const l = Math.hypot(r1 - r0, z1 - z0) || 1
      const [nr, nz] = [(z1 - z0) / l, -(r1 - r0) / l]
      const s = v.length / 10
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2
        const [c, q] = [Math.cos(a), Math.sin(a)]
        v.push(r0 * c, r0 * q, z0, nr * c, nr * q, nz, ...colour, kind, r1 * c, r1 * q, z1, nr * c, nr * q, nz, ...colour, kind)
      }
      for (let i = 0; i < n; i++) ix.push(s + i * 2, s + i * 2 + 1, s + i * 2 + 2, s + i * 2 + 1, s + i * 2 + 3, s + i * 2 + 2)
    }
  }
  const { flange: F, wound: W, hub: H, half: Z } = SPOOL
  const T = SPOOL.side
  for (const z of [Z - T, -Z]) {
    // Rim and hub ring stand a little proud of the lattice between them.
    turned([[F - RIM, z], [F - 0.9, z], [F, z + 0.9], [F, z + T - 0.9], [F - 0.9, z + T], [F - RIM, z + T], [F - RIM, z]], GRAPHITE, PLASTIC)
    turned([[H, z], [H + RING, z], [H + RING, z + T], [H, z + T]], GRAPHITE, PLASTIC, 56)
    lattice(v, ix, z + 0.6, z + T - 0.6, H + RING - 3, F - RIM + 3)
  }
  // What is wound on it: its outside, and its two sides, seen through the lattice.
  const [w0, w1] = [-Z + T + 0.4, Z - T - 0.4]
  turned([[H + RING - 1, w0], [W - 1.2, w0], [W, w0 + 1.2], [W, w1 - 1.2], [W - 1.2, w1], [H + RING - 1, w1]], [0, 0, 1], FILAMENT)
  turned([[H, -Z], [H, Z]], GRAPHITE, PLASTIC, 48)
  return { verts: new Float32Array(v), index: new Uint32Array(ix) }
}
/** A plate with six-sided holes between two radii, z0 to z1. Its edge is drawn in to them, and hidden under the rings there. */
function lattice (v: number[], ix: number[], z0: number, z1: number, from: number, to: number) {
  const row = CELL * Math.sqrt(3) / 2
  const corner = CELL / Math.sqrt(3)
  const hole = corner - BAR / Math.sqrt(3)
  const put = (x: number, y: number, z: number, n: number[]) => v.push(x, y, z, ...n, ...GRAPHITE, PLASTIC)
  const within = (x: number, y: number): [number, number] => {
    const r = Math.hypot(x, y) || 1
    const k = Math.min(to, Math.max(from, r)) / r
    return [x * k, y * k]
  }
  const many = Math.ceil(to / row) + 1
  for (let j = -many; j <= many; j++) {
    for (let i = -many; i <= many; i++) {
      const [cx, cy] = [(i + (j & 1) / 2) * CELL, j * row]
      const far = Math.hypot(cx, cy)
      if (far < from - corner || far > to + corner) continue
      const ring = Array.from({ length: 7 }, (_, k) => {
        const a = (k / 6 + 1 / 12) * Math.PI * 2
        const [c, q] = [Math.cos(a), Math.sin(a)]
        return { out: within(cx + corner * c, cy + corner * q), in: within(cx + hole * c, cy + hole * q) }
      })
      for (const [z, up] of [[z0, -1], [z1, 1]]) {
        const s = v.length / 10
        for (const p of ring) {
          put(...p.out, z, [0, 0, up])
          put(...p.in, z, [0, 0, up])
        }
        for (let k = 0; k < 6; k++) ix.push(s + k * 2, s + k * 2 + 1, s + k * 2 + 2, s + k * 2 + 1, s + k * 2 + 3, s + k * 2 + 2)
      }
      // The walls of the hole face its middle.
      for (let k = 0; k < 6; k++) {
        const [a, b] = [ring[k].in, ring[k + 1].in]
        const m = (k / 6 + 1 / 6) * Math.PI * 2
        const n = [-Math.cos(m), -Math.sin(m), 0]
        const s = v.length / 10
        for (const [p, z] of [[a, z0], [a, z1], [b, z0], [b, z1]] as const) put(...p, z, n)
        ix.push(s, s + 1, s + 2, s + 1, s + 3, s + 2)
      }
    }
  }
}

/**
 * The plug in the power socket (accurate/fittings.ts measured the opening): its outline fills the opening, a little proud of
 * the wall, with a grip across it. Rows of (height, left edge, right edge).
 */
const OPENING: ReadonlyArray<readonly [number, number, number]> = [
  [-9.75, -5.8, 5.8], [-6, -5.8, 5.8], [-5, -8.2, 8.2], [-4, -9.3, 9.3], [-2, -10.3, 10.3], [0, -10.4, 10.4], [2, -9.8, 9.8], [4, -7.8, 8.2], [6, -5.8, 6.2], [8, -3.8, 4.2], [9.75, -0.6, 0.6]
]
const SOCKET: V3 = [47.5, -128, -91]
export function plugShape (): Shape {
  const v: number[] = []
  const ix: number[] = []
  const q = Math.SQRT1_2
  // Out of the wall, and to the left along it as one looks at it.
  const out: V3 = [q, 0, -q]
  const side: V3 = [-q, 0, -q]
  const put = (u: number, y: number, w: number, n: V3) => {
    const p = along(along([SOCKET[0], SOCKET[1] + y, SOCKET[2]], side, u), out, w)
    v.push(...p, ...n, ...DARK, 2)
    return v.length / 10 - 1
  }
  const quad = (a: number, b: number, c: number, d: number) => ix.push(a, b, c, b, d, c)
  for (let i = 0; i + 1 < OPENING.length; i++) {
    const [[y0, l0, r0], [y1, l1, r1]] = [OPENING[i], OPENING[i + 1]]
    quad(put(l0, y0, 0.7, out), put(r0, y0, 0.7, out), put(l1, y1, 0.7, out), put(r1, y1, 0.7, out))
    for (const [u0, u1, s] of [[l0, l1, -1], [r0, r1, 1]]) {
      const n = unit([side[0] * s, 0.4 * s * (u1 - u0), side[2] * s])
      quad(put(u0, y0, 0.7, n), put(u0, y0, -3, n), put(u1, y1, 0.7, n), put(u1, y1, -3, n))
    }
  }
  // The grip.
  for (const [w0, w1, y0, y1, n] of [[2, 2, -0.7, 1.7, out], [0.6, 2, 1.7, 1.7, [0, 1, 0]], [0.6, 2, -0.7, -0.7, [0, -1, 0]]] as Array<[number, number, number, number, V3]>) quad(put(-5.5, y0, w0, n), put(5.5, y0, w0, n), put(-5.5, y1, w1, n), put(5.5, y1, w1, n))
  return { verts: new Float32Array(v), index: new Uint32Array(ix) }
}

/** The filament's end while none is loaded: off the windings and through a hole in the spool's outer edge, in the spool's own place. */
export function tailShape (): Shape {
  const on = (r: number, a: number, z: number): V3 => [r * Math.cos(a), r * Math.sin(a), z]
  const { wound: W, half: Z } = SPOOL
  const a = -Math.PI * 0.38
  return tube(smooth([on(W + 0.6, a + 0.5, 18 - Z), on(W + 3, a + 0.2, 10 - Z), on(88, a, 6 - Z), on(88, a, -Z - 3.5)], 20), STRAND_ROUND, 4, () => ({ r: 1.15, slope: 0, extra: [0, 0, 0, 1] }))
}

/** A smooth line through points that lie near and far apart, without swinging out beside them; its rings are evenly spaced. */
function thread (p: V3[], n: number): V3[] {
  const mix = (a: V3, b: V3, t: number): V3 => [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * t) as V3
  const all = [along(p[0], sub(p[0], p[1]), 1), ...p, along(p[p.length - 1], sub(p[p.length - 1], p[p.length - 2]), 1)]
  const fine: V3[] = []
  for (let i = 1; i + 2 < all.length; i++) {
    const q = all.slice(i - 1, i + 3)
    const t = [0]
    for (let k = 1; k < 4; k++) t.push(t[k - 1] + Math.sqrt(Math.hypot(...sub(q[k], q[k - 1]))))
    for (let s = 0; s < 24; s++) {
      const u = t[1] + (t[2] - t[1]) * s / 24
      const a = [0, 1, 2].map(k => mix(q[k], q[k + 1], (u - t[k]) / (t[k + 1] - t[k])))
      const b = [0, 1].map(k => mix(a[k], a[k + 1], (u - t[k]) / (t[k + 2] - t[k])))
      fine.push(mix(b[0], b[1], (u - t[1]) / (t[2] - t[1])))
    }
  }
  fine.push(p[p.length - 1])
  const long = [0]
  for (let i = 1; i < fine.length; i++) long.push(long[i - 1] + Math.hypot(...sub(fine[i], fine[i - 1])))
  let i = 1
  return Array.from({ length: n }, (_, j) => {
    const at = long[long.length - 1] * j / (n - 1)
    while (i < fine.length - 1 && long[i] < at) i++
    return mix(fine[i - 1], fine[i], Math.min(1, (at - long[i - 1]) / Math.max(1e-6, long[i] - long[i - 1])))
  })
}
/** A smooth line through points. */
function smooth (p: V3[], n: number): V3[] {
  const out: V3[] = []
  for (let i = 0; i < n; i++) {
    const f = (i / (n - 1)) * (p.length - 1)
    const k = Math.min(p.length - 2, Math.floor(f))
    const t = f - k
    const [a, b, c, d] = [p[Math.max(0, k - 1)], p[k], p[k + 1], p[Math.min(p.length - 1, k + 2)]]
    out.push([0, 1, 2].map(q => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3)) as V3)
  }
  return out
}
/** The hole in the base's back left wall the filament goes into, and the way out of that wall. */
export const WALL_HOLE: V3 = [-98.8, -137.2, -39.6]
export const STRAND_RINGS = 144
export const STRAND_ROUND = 6
/** Drawn a little thicker than its 1.75 mm, so that it holds together at the stage's size. */
const STRAND_R = 1.15
/**
 * The filament from the spool to its hole: off the winding on its right, down behind the spine, under the little hook
 * at its foot to the left, and along the base's wall to its hole.
 */
export function strandShape (): Shape {
  // Limp, in one bow beside the base's wall: on to the left out of the hook, bending one way only, widest about halfway, and
  // at a slant into its hole.
  const slant = unit([-0.04, 0.03, 1])
  const ends: V3[] = [[-24, TONGUE.spacer.y - 4, TONGUE.z], [-40, WALL_HOLE[1] - 8, TONGUE.z], along(WALL_HOLE, slant, -66), WALL_HOLE]
  const bow = Array.from({ length: 13 }, (_, i): V3 => {
    const t = i / 12
    const w = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3]
    return [0, 1, 2].map(k => ends.reduce((sum, p, j) => sum + p[k] * w[j], 0)) as V3
  })
  const { x: X, y: Y, z: Z, wound: W, half } = SPOOL
  // Where a straight line down to the foot leaves the winding.
  const off = 0.76
  const leaves = (z: number, on: number): V3 => [X + W * Math.sin(off) * on, Y - W * Math.cos(off) * on, Z + z]
  // Round under a spacer (side 1 the right one), degrees from its right side.
  const { spacer } = TONGUE
  const round = (side: number, deg: number): V3 => [side * spacer.x + (spacer.r + STRAND_R) * Math.cos(deg * Math.PI / 180), spacer.y - (spacer.r + STRAND_R) * Math.sin(deg * Math.PI / 180), TONGUE.z]
  const line = thread([
    leaves(4, 0.985),
    leaves(7, 1.0),
    [47, -94, Z + half - 21],
    [30, -115, Z + half - 12],
    [19.6, -127.6, TONGUE.z - 6.6],
    [15.6, -132.6, TONGUE.z - 1.6],
    round(1, 0),
    round(1, 35),
    round(1, 70),
    round(1, 95),
    round(-1, 85),
    round(-1, 105),
    ...bow,
    along(WALL_HOLE, slant, 7)
  ], STRAND_RINGS)
  return tube(line, STRAND_ROUND, 4, t => ({ r: STRAND_R, slope: 0, extra: [t, 0, 0, 1] }))
}
