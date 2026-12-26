// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
/**
 * How the M1 moves, for the new look of the stage: x to the right, y up, z to the front, millimetres, the plate's top at
 * y = 0 where the model rests. The same frame and travels as accurate/klipper-map.ts. No DOM and no WebGL here.
 */
export type V3 = [number, number, number]
export type Mat = Float32Array

export const TABLE = -157
/** The glass: half its width and depth, and how thick it is. */
export const GLASS = { x: 100, z: 90, t: 4.1 }
export const NOZZLE = { x: 0.62, y: -70.2, z: -2.08 }
/** The plate's clip sits in the dock on the column; the plate comes off by tipping about it. */
export const DOCK = { y: 0, z: -92 }
/** The round screen's middle, its radius and its level; the knob turns about its own axis beside it. */
export const SCREEN = { x: -97.35, y: -107.6, z: 2.95, r: 26.6 }
export const KNOB = { x: -111, z: 3.1 }
/** The spool on the back of the column (accurate/spool.ts, in this frame). */
export const SPOOL = { x: 0, y: -6.9, z: -176.8, flange: 100, wound: 79, hub: 28, half: 32 }

/** The machine's parts, by the number the model gives them. */
export const PART = { base: 0, arm: 1, bed: 2, gantry: 3, head: 4, knob: 5, belt: 6, plugA: 7, plugB: 8, lever: 9 } as const

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const along = (a: V3, d: V3, t: number): V3 => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]

export const id = (): Mat => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
export const move = (x: number, y: number, z: number): Mat => {
  const m = id()
  m[12] = x
  m[13] = y
  m[14] = z
  return m
}
export function times (a: Mat, b: Mat): Mat {
  const o = new Float32Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
/** A turn about a line along x, through (y, z). Positive tips the top to the front. */
export function tip (a: number, y: number, z: number): Mat {
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const m = new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1])
  m[13] = y - (c * y - s * z)
  m[14] = z - (s * y + c * z)
  return m
}
/** Where a matrix puts a point. */
export const at = (m: Mat, p: V3): V3 => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
]

export interface Pose {
  /** The glass's top, world y. */
  plate: number;
  /** The nozzle, world x and z. */
  head: [number, number];
  /** How far the plate is off its dock, 0 on to 1 gone. */
  off: number;
  /** How far the spine is out of its socket, 0 to 1; the lever that locks it, 0 closed to 1 open. */
  column: number;
  lever: number;
  /** The hose's end: 0 on the head, 1 lying beside it. */
  unplugged: number;
  /** The knob: how far it is turned (radians) and pushed in (mm). */
  turn: number;
  push: number;
}
export interface Placed { parts: Float32Array, glass: Mat, arm: Mat, shift: number, head: [number, number] }

const GONE = new Float32Array(16)
const ease = (t: number) => {
  const k = Math.min(1, Math.max(0, t))
  return k * k * (3 - 2 * k)
}
/** Where the hose's end goes when it is taken off the head: out to the front, then down onto the table. */
export const hoseEnd = (off: number): V3 => {
  const [out, down] = [Math.min(1, off / 0.55), Math.max(0, (off - 0.3) / 0.7)]
  return [-10 * down, -55 * down * down, 46 * out + 18 * down]
}

/** Where every part is. */
export function place (p: Pose): Placed {
  const arm = p.column >= 1 ? GONE : move(0, 175 * p.column, 0)
  const bed = p.column >= 1 ? GONE : times(arm, move(0, p.plate, 0))
  const [hx, hz] = [p.head[0] - NOZZLE.x, p.head[1] - NOZZLE.z]
  const [c, s] = [Math.cos(p.turn), Math.sin(p.turn)]
  const knob = new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, KNOB.x - c * KNOB.x - s * KNOB.z + p.push, 0, KNOB.z + s * KNOB.x - c * KNOB.z, 1])
  // The plate's clip lets go when it is tipped up; then it is lifted out of its dock, forward and away, and levels out.
  const up = ease(p.off / 0.45)
  const away = ease((p.off - 0.32) / 0.68)
  const glass = times(times(move(0, p.plate + 175 * p.column, 0), move(26 * away, 88 * away, 96 * away)), tip(-up * (1 - 0.72 * away) * (Math.PI / 4.4), DOCK.y, DOCK.z))
  // The lever turns on a pin at the foot of the spine.
  const [lc, ls] = [Math.cos(p.lever * Math.PI / 3), Math.sin(p.lever * Math.PI / 3)]
  const lever = new Float32Array([lc, ls, 0, 0, -ls, lc, 0, 0, 0, 0, 1, 0, -106 * ls, -106 + 106 * lc, 0, 1])
  const end = hoseEnd(p.unplugged)
  const list = [id(), arm, bed, move(0, 0, hz), move(hx, 0, hz), knob, id(), move(hx + end[0], end[1], hz + end[2]), id(), times(arm, lever)]
  const parts = new Float32Array(160)
  list.forEach((m, i) => parts.set(m, i * 16))
  return { parts, glass, arm, shift: hz, head: [hx, hz] }
}

/** The hose: a curve of fixed length from the base to the head, lying on the table where it reaches it. */
export function hosePath (hx: number, hz: number, n = 48, unplugged = 0): V3[] {
  const a = [-77.8, -130.9, 90]
  const end = hoseEnd(unplugged)
  const d = [-8.6 + hx + end[0], -87.4 + end[1], 114.6 + hz + end[2]]
  const curve = (k: number): V3[] => {
    const b = [a[0] - 0.68 * k, a[1] - 0.16 * k, a[2] + 0.7 * k]
    const c = [d[0] + 0.02 * k, d[1] - 0.12 * k, d[2] + 1.05 * k]
    return Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1)
      const u = 1 - t
      const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
      const p = [0, 1, 2].map(j => w[0] * a[j] + w[1] * b[j] + w[2] * c[j] + w[3] * d[j]) as V3
      // Gravity pulls the middle down; the table stops it.
      p[1] = Math.max(p[1] - 34 * Math.sin(Math.PI * t) ** 1.5, TABLE + 11.5)
      return p
    })
  }
  const long = (p: V3[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(...sub(q, p[i - 1])) : 0), 0)
  let [lo, hi] = [20, 420]
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2
    if (long(curve(m)) < 380) lo = m
    else hi = m
  }
  return curve((lo + hi) / 2)
}
