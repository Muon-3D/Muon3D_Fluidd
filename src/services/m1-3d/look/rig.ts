// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
/**
 * How the M1 moves: x to the right, y up, z to the front, millimetres, the plate's top at
 * y = 0 where the model rests. The same frame and travels as accurate/klipper-map.ts. No DOM and no WebGL here.
 */
export type V3 = [number, number, number]
export type Mat = Float32Array

export const TABLE = -157
/** The glass: half its width and depth, and how thick it is. */
export const GLASS = { x: 100, z: 90, t: 4.1 }
export const NOZZLE = { x: 0.62, y: -70.2, z: -2.08 }
/** The spine folds forward about this line, a little less than a right angle; its pin drops by `slot` meanwhile, so that it lies flat. */
export const HINGE = { y: -86, z: -111.4, turn: Math.PI / 2 - 0.05, slot: 28.8 }
/** Where the toolhead stands beside the folded spine (the nozzle, world x and z), and how high the plate's carriage is on it. */
export const ASIDE = { head: [62, -10] as [number, number], plate: 73.7 }
/** The cross pin of the plate's clip, y from the plate's top: it lies in two hooks on the carriage, and the plate turns on it. */
export const PIN = { y: 5.1, z: -101 }
/** The round screen's middle, its radius and its level; the knob turns about its own axis beside it. */
export const SCREEN = { x: -97.35, y: -107.6, z: 2.95, r: 26.6 }
export const KNOB = { x: -111, z: 3.1 }
/** The spool on its rod behind the spine: 200 mm across and 67 wide, like the reusable ones with a lattice in their sides. `wound`: how far out the filament reaches. */
export const SPOOL = { x: 0, y: -6.9, z: -177.4, flange: 100, wound: 80, hub: 27, half: 33.5 }
/**
 * The little hook at the spine's foot: a plate that two round spacers hold behind it, open at the top and at the sides. The
 * filament comes down on its right and is led under both spacers to the left: its own pull holds it there.
 * `front`, `back`: the gap it runs in; `spacer`: how far to each side of the middle they are, how high, and their radius.
 */
export const TONGUE = { x: 14.6, top: -118.4, z: -135.1, front: -132, back: -138.1, spacer: { x: 10.2, y: -135.95, r: 3 } }
/** The foot itself, in front of it: this wide to both sides, down to the table's side of the base. */
export const FOOT = { x: 31, back: -132, top: -117.6 }

const ease = (t: number) => {
  const k = Math.min(1, Math.max(0, t))
  return k * k * (3 - 2 * k)
}
/** The spool turned by so much filament having gone off it, radians: its right side goes down, seen from the front. */
export function spoolTurn (reel: number): Mat {
  const [c, q] = [Math.cos(reel), -Math.sin(reel)]
  return new Float32Array([c, q, 0, 0, -q, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
}
/** The spool on its way off: straight back off its holder, clear of the spine, then away to the side. */
export function spoolAway (off: number): Mat {
  const out = ease(off / 0.55)
  const away = ease((off - 0.35) / 0.65)
  return move(SPOOL.x - 96 * away, SPOOL.y + 34 * away, SPOOL.z - 78 * out - 10 * away)
}

/** The machine's parts, by the number the model gives them. */
export const PART = { base: 0, arm: 1, bed: 2, gantry: 3, head: 4, knob: 5, belt: 6, plugA: 7, plugB: 8, lever: 9, clip: 10 } as const
export const PARTS = Object.keys(PART).length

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
  /** How far the plate is on its way off, 0 on to 1 gone; and whether it is turned over on that way, for what hangs from it. */
  off: number;
  over?: boolean;
  /** What hung from it has let go: how far it is on its way down, 0 to 1 lying on the table. */
  fallen?: number;
  /** How far the spine is folded forward, 0 up to 1 lying on the base; the lever that locks it, 0 closed to 1 open. */
  fold: number;
  lever: number;
  /** The hose's end: 0 on the head, 1 lying beside it. */
  unplugged: number;
  /** The knob: how far it is turned (radians) and pushed in (mm). */
  turn: number;
  push: number;
}
/** `hang`: where the print is that hangs from the glass, or falls from it. */
export interface Placed { parts: Float32Array, glass: Mat, hang: Mat, arm: Mat, shift: number, head: [number, number] }

const GONE = new Float32Array(16)
/** Where the hose's end goes when it is taken off the head: out to the front, then down onto the table. */
export const hoseEnd = (off: number): V3 => {
  const [out, down] = [Math.min(1, off / 0.55), Math.max(0, (off - 0.3) / 0.7)]
  return [-10 * down, -55 * down * down, 46 * out + 18 * down]
}

/**
 * The plate's way off, all of it in the carriage's frame (y from the plate's top at rest). At the clip it snaps up about its
 * pin, is lifted out of the hooks at that angle, and goes away to the side and up. With something on it, it is carried
 * beside the machine and turned right over there, clear of it. The way back is the same way: over, across, in at an angle,
 * the pin into its hooks, then down flat.
 */
export const HOOK = { angle: 0.80, off: 0.26, out: 0.44 }
const AWAY: V3 = [118, 52, 62]
/** Beside the machine, clear of the base's corner, so that what falls there falls on the table. */
const BESIDE: V3 = [138, -34, 128]
const TURNS = [0.66, 0.93]
/** The plate's middle, about which it turns once it is free. */
const MIDDLE: V3 = [0, -2, 0]
/** How far it is turned, radians: the front up. It gives way at once and lies down with a short, firm end. */
export function plateTurn (off: number, over = false): number {
  if (off <= 0) return 0
  if (off < HOOK.off) return HOOK.angle * (off / HOOK.off) ** 0.26
  return over
    ? HOOK.angle + (Math.PI - HOOK.angle) * ease((off - TURNS[0]) / (TURNS[1] - TURNS[0]))
    : HOOK.angle + (0.12 - HOOK.angle) * ease((off - HOOK.out) / (0.90 - HOOK.out))
}
/** The plate and its clip on that way. */
export function platePlace (off: number, over = false): Mat {
  if (off <= 0) return id()
  const turn = plateTurn(off, over)
  if (off < HOOK.off) return tip(-turn, PIN.y, PIN.z)
  const middle = at(tip(-HOOK.angle, PIN.y, PIN.z), MIDDLE)
  const out = ease((off - HOOK.off) / (HOOK.out - HOOK.off))
  const away = ease((off - HOOK.off - 0.08) / (over ? 0.40 : 1 - HOOK.off - 0.08))
  const way = over ? BESIDE : AWAY
  // Out of the hooks the way they open: up, and a little to the front.
  const to: V3 = [way[0] * away, 26 * out + way[1] * away, 12 * out + way[2] * away]
  return times(move(middle[0] + to[0], middle[1] + to[1], middle[2] + to[2]), times(tip(-turn, 0, 0), move(-MIDDLE[0], -MIDDLE[1], -MIDDLE[2])))
}
/** Coming back turned over, what is on the plate lets go here: just past standing on its edge. */
export const LETS_GO = (() => {
  let [lo, hi] = TURNS
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2
    if (plateTurn(m, true) < Math.PI * 0.56) lo = m
    else hi = m
  }
  return (lo + hi) / 2
})()

/**
 * What fell off the plate, as the glass it hung from would lie: it falls straight down, tips over and lies on the table the way
 * it stood on the glass, on its first layer.
 */
function fallen (dock: Mat, down: number): Mat {
  const turn = plateTurn(LETS_GO, true)
  const face: V3 = [0, -GLASS.t, 0]
  const from = at(times(dock, platePlace(LETS_GO, true)), face)
  const y = from[1] + (TABLE + 0.3 - from[1]) * down * down
  // Over before it is down, so that no edge of it goes into the table.
  const a = turn + (Math.PI - turn) * ease(down / 0.72)
  return times(move(from[0], y, from[2]), times(tip(-a, 0, 0), move(0, GLASS.t, 0)))
}

/** Where every part is. */
export function place (p: Pose): Placed {
  const arm = p.fold > 0 ? times(move(0, -HINGE.slot * p.fold ** 6, 0), tip(p.fold * HINGE.turn, HINGE.y, HINGE.z)) : id()
  const bed = times(arm, move(0, p.plate, 0))
  const [hx, hz] = [p.head[0] - NOZZLE.x, p.head[1] - NOZZLE.z]
  const [c, s] = [Math.cos(p.turn), Math.sin(p.turn)]
  const knob = new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, KNOB.x - c * KNOB.x - s * KNOB.z + p.push, 0, KNOB.z + s * KNOB.x - c * KNOB.z, 1])
  const glass = times(bed, platePlace(p.off, p.over))
  const hang = p.fallen === undefined ? glass : fallen(move(0, p.plate, 0), p.fallen)
  // The lever turns on a pin at the foot of the spine.
  const [lc, ls] = [Math.cos(p.lever * Math.PI / 3), Math.sin(p.lever * Math.PI / 3)]
  const lever = new Float32Array([lc, ls, 0, 0, -ls, lc, 0, 0, 0, 0, 1, 0, -106 * ls, -106 + 106 * lc, 0, 1])
  const end = hoseEnd(p.unplugged)
  const list = [id(), arm, bed, move(0, 0, hz), move(hx, 0, hz), knob, id(), move(hx + end[0], end[1], hz + end[2]), id(), times(arm, lever), p.off >= 1 ? GONE : glass]
  const parts = new Float32Array(PARTS * 16)
  list.forEach((m, i) => parts.set(m, i * 16))
  return { parts, glass, hang, arm, shift: hz, head: [hx, hz] }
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
