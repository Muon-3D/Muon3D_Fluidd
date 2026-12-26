// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
import { GLASS, PART, SPOOL, cross, dot, sub, unit, along, type V3 } from './rig'

/** The shapes the new look draws besides the model: the glass, the hose, the spool and the filament off it. */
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

/** The black surface behind openings, by the number the model gives its materials. */
const VOID = 8
/** The hose's two connectors are made of two halves with a gap between them: the part, and the z of the front half's edge and of the back half's. */
const SEAMS = [[PART.plugA, 87.4, 85.7], [PART.plugB, 64.4, 62.7]]
/** Where the light model's deck has a hair crack, from the spine's foot to the fan's opening: a strip just under it, x and z of its corners. */
const CRACK = [[-24.9, -98.6], [-22.9, -97.9], [-52, -11.5], [-49.8, -11]]

/**
 * Three flaws of the light model put right: the crack is closed from below; what closes the head's openings from behind but
 * is counted with the hose's connector stays with the head (a corner both use is made twice, or it would be stretched
 * between the two); and the hose's two connectors are closed at their seam, instead of from behind by a ragged black surface
 * that stuck out of them.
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
  for (const t of strays) for (let k = 0; k < 3; k++) if (!twins.has(index[t + k])) twins.set(index[t + k], n + CRACK.length + twins.size)
  const more = new Uint8Array((n + CRACK.length + twins.size) * 16)
  more.set(bytes)
  const at = new Int16Array(more.buffer)
  CRACK.forEach(([x, z], i) => {
    at.set([x, -107.25, z].map(v => Math.round(v * scale[0])), (n + i) * 8)
    more.set([0, scale[1]], (n + i) * 16 + 8)
  })
  for (const [from, to] of twins) {
    more.copyWithin(to * 16, from * 16, from * 16 + 16)
    more[to * 16 + 6] = (PART.head << 4) | VOID
  }
  const all = new Uint32Array(index.length + 6)
  all.set(index)
  for (const t of strays) for (let k = 0; k < 3; k++) all[t + k] = twins.get(index[t + k])!
  all.set([0, 2, 1, 1, 2, 3].map(i => n + i), index.length)
  for (const [part, front, back] of SEAMS) {
    for (let v = 0; v < n; v++) {
      const z = at[v * 8 + 2] / scale[0]
      if (more[v * 16 + 6] >> 4 === part && z > back + 0.2 && z < front + 0.3) at[v * 8 + 2] = Math.round(back * scale[0])
    }
  }
  const ragged = new Set(SEAMS.map(([part]) => (part << 4) | VOID))
  return { bytes: more, index: all.filter((_, i) => !ragged.has(more[all[i - i % 3] * 16 + 6])), scale }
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

/** The glass: position, normal, and (edge?, across it, along it). */
export function glassShape (): Shape {
  const v: number[] = []
  const ix: number[] = []
  const { x: X, z: Z, t: T } = GLASS
  const c = [[-X, -Z], [X, -Z], [X, Z], [-X, Z]]
  const face = (pts: number[][]) => {
    const s = v.length / 9
    for (const p of pts) v.push(...p)
    ix.push(s, s + 1, s + 2, s + 2, s + 1, s + 3)
  }
  for (const y of [-T, 0]) face([0, 1, 3, 2].map(i => [c[i][0], y, c[i][1], 0, y ? -1 : 1, 0, 0, 0, 0]))
  c.forEach((a, i) => {
    const b = c[(i + 1) % 4]
    const n = unit([a[0] + b[0], 0, a[1] + b[1]].map(q => (Math.abs(q) < 1 ? 0 : q)) as V3)
    face([
      [a[0], 0, a[1], ...n, 1, 0, i],
      [b[0], 0, b[1], ...n, 1, 0, i + 1],
      [a[0], -T, a[1], ...n, 1, 1, i],
      [b[0], -T, b[1], ...n, 1, 1, i + 1]
    ])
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

const CARD = [0.36, 0.25, 0.145]
const DARK = [0.012, 0.013, 0.014]

/** The spool about its own axis (z), in its own place: position, normal, colour and kind. */
export function spoolShape (): Shape {
  const v: number[] = []
  const ix: number[] = []
  const N = 72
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
  const T = 4
  for (const z of [Z - T, -Z]) turned([[H, z], [F - 0.8, z], [F, z + 0.8], [F, z + T - 0.8], [F - 0.8, z + T], [H, z + T]], CARD, 0)
  turned([[W, -Z + T], [W, Z - T]], [0, 0, 0], 1)
  turned([[H, -Z], [H, Z]], CARD, 0, 40)
  turned([[0, -Z - 6], [8, -Z - 6], [8, Z + 9.5]], DARK, 2, 24)
  turned([[0, -Z - 6.5], [11, -Z - 6.5], [11, -Z - 1.5], [8, -Z - 1.5]], DARK, 2, 6)
  return { verts: new Float32Array(v), index: new Uint32Array(ix) }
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
  const a = -Math.PI * 0.62
  return tube(smooth([on(W + 0.6, a - 0.5, 18 - Z), on(W + 3, a - 0.2, 10 - Z), on(88, a, 6 - Z), on(88, a, -Z - 3.5)], 20), STRAND_ROUND, 4, () => ({ r: 1.15, slope: 0, extra: [0, 0, 0, 1] }))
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
const OUT = -Math.SQRT1_2
export const STRAND_RINGS = 64
export const STRAND_ROUND = 6
/** The filament from the spool to its hole. */
export function strandShape (): Shape {
  const wall = (out: number, y: number): V3 => [WALL_HOLE[0] + OUT * out, y, WALL_HOLE[2] + OUT * out]
  const line = smooth([
    [-SPOOL.wound * 0.42, SPOOL.y - SPOOL.wound * 0.9, SPOOL.z + 12],
    [-62, -104, -150],
    wall(26, WALL_HOLE[1] + 8),
    wall(9, WALL_HOLE[1] + 0.8),
    wall(2, WALL_HOLE[1]),
    wall(-6, WALL_HOLE[1])
  ], STRAND_RINGS)
  // Drawn a little thicker than its 1.75 mm, so that it holds together at the stage's size.
  return tube(line, STRAND_ROUND, 4, t => ({ r: 1.15, slope: 0, extra: [t, 0, 0, 1] }))
}
