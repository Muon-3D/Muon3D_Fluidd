// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited. First made for Muon3D's website, and given here under this project's licence.
/**
 * How the M1 moves: x to the right, y up, z to the front, millimetres, the plate's top at
 * y = 0 where the model rests. The same frame and travels as accurate/klipper-map.ts. No DOM and no WebGL here.
 */
export type V3 = [number, number, number]
export type Mat = Float32Array

export const TABLE = -157
/** The glass: half its width and depth, how thick it is, and how round its corners are. */
export const GLASS = { x: 100, z: 90, t: 4.1, round: 10 }
export const NOZZLE = { x: 0.62, y: -70.2, z: -2.08 }
/**
 * The spine stands in a fork on the base. A pin through its foot runs in a groove in both prongs, from down there up to a
 * round end. To fold it is lifted straight up until the pin is at the top of the groove, and only there can it be swung
 * forward, by a right angle: then its rail lies on the X rail. `y`, `z`: the pin while the spine stands.
 */
export const SEAT = { y: -136.4, z: -118.4, lift: 45.4, turn: Math.PI / 2 }
/**
 * Where the toolhead stands beside the folded spine (the nozzle, world x and z), clear of it on its way up and down too; how far
 * it can slide over along the X rail until it lies against the spine's straight edge, between the lever and the carriage
 * (`flush`, the nozzle's x); and how high the plate's carriage is on the spine. The rail stands there so that the folded spine
 * lies on its belt, and the carriage's two low screws beside that.
 */
export const ASIDE = { head: [62, -25] as [number, number], flush: 35, plate: 73.7 }
/** The cross pin of the plate's clip, y from the plate's top: it lies in two hooks on the carriage, and the plate turns on it. */
export const PIN = { y: 5.1, z: -101 }
/** The round screen's middle, its radius and its level; the knob turns about its own axis beside it. */
export const SCREEN = { x: -97.35, y: -107.6, z: 2.95, r: 26.6 }
export const KNOB = { x: -111, z: 3.1 }
/** On the spine's back: the wheel that carries the spool by its hub (its middle's height, its radius), and the clip at the top. Between that and the spine there is a gap, open at the bottom, up to its lower spacer. */
export const WHEEL = { y: -7, r: 8.5, front: -133, back: -141.3 }
export const CLIP = { x: 6, bottom: 70.6, spacer: 86.5, front: -132, back: -138.1 }
/**
 * The spool, 200 mm across and 67 wide, like the reusable ones with a lattice in their sides. Its hub hangs on the wheel; its
 * near side runs in the gap of the clip at the top and of the little hook at the foot, which keep it from tipping off.
 * `wound`: how far out the filament reaches.
 */
export const SPOOL = { x: 0, y: WHEEL.y + WHEEL.r - 27, z: -133.4 - 33.5, flange: 100, side: 3.6, wound: 80, hub: 27, half: 33.5 }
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
/**
 * The spool on its way off, as a person does it: lifted, so that it is free of the wheel and of the hook at the foot and its
 * upper edge goes further up into the clip; swung out at the bottom; drawn down out of the clip at that angle, and away. On
 * its way on, backwards: up into the clip at an angle, straight, and down onto the wheel.
 */
export const LIFT = 9
export function spoolAway (off: number): Mat {
  if (off <= 0) return move(SPOOL.x, SPOOL.y, SPOOL.z)
  const up = LIFT * ease(off / 0.2)
  const swing = 0.12 * ease((off - 0.16) / 0.22)
  const down = ease((off - 0.36) / 0.24)
  // Further only once its edge is out of the clip.
  const out = ease((off - 0.47) / 0.22)
  const away = ease((off - 0.52) / 0.48)
  // It turns about the upper edge of its near side, the one in the clip.
  const edge: V3 = [0, SPOOL.flange, SPOOL.half - SPOOL.side / 2]
  const to: V3 = [-70 * away, SPOOL.y + edge[1] + up - 34 * down + 40 * away, SPOOL.z + edge[2] + 0.9 * ease((off - 0.16) / 0.22) - 3.6 * down - 14 * out - 70 * away]
  return times(move(SPOOL.x + to[0], to[1], to[2]), times(tip(swing + 0.30 * out, 0, 0), move(-edge[0], -edge[1], -edge[2])))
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
  /** How far the plate is on its way off, 0 on to 1 lying on the table; and whether it is turned over on that way, for what hangs from it. */
  off: number;
  over?: boolean;
  /** Coming back turned over: how long ago the print on it has let go, ms. */
  since?: number;
  /** How far the spine is on its way down: lifted out of its seat, then swung forward, 0 standing to 1 lying on the base; the lever that locks it, 0 closed to 1 open. */
  fold: number;
  lever: number;
  /** The hose: 0 plugged in at both its ends, 1 lying beside the machine. */
  unplugged: number;
  /** The knob: how far it is turned (radians) and pushed in (mm). */
  turn: number;
  push: number;
}
export interface Placed { parts: Float32Array, glass: Mat, arm: Mat, head: [number, number] }

/**
 * The hose's two ends as they are plugged in, one on the toolhead (that at 0, 0) and one in the base's front left wall: the
 * middle of the connector's face, where the hose is held in it, and which way that leaves it. The base's one goes in along
 * the machine's own line from front to back, at a slant to its wall: that is where z less x is `wall`.
 */
export const HOSE_END = { face: [-0.4, -87.2, 84.4] as V3, at: [-8.6, -87.4, 114.6] as V3, leaves: [0.02, -0.12, 1.05] as V3 }
export const HOSE_ROOT = { face: [-77, -130.4, 52.4] as V3, wall: 144.25, at: [-77.8, -131.3, 99.5] as V3, leaves: [-0.02, -0.04, 1] as V3 }
/**
 * Unplugged, all of it lies on the table at the machine's left, both ends to the back and the hose in a loop to the front:
 * here, each turned so far. First the end on the toolhead is drawn out, then the one in the base, then both are carried
 * round the machine's corner and laid down, the base's on the outside, so that they never cross; on again the other way
 * round.
 */
const LAID_END = { at: [-170, TABLE + 12.8, 8] as V3, yaw: 0.10 }
const LAID_ROOT = { at: [-246, TABLE + 14.5, -2] as V3, yaw: -0.10 }
/** How far each is drawn out, and between which parts of the whole way it is drawn and carried. */
const DRAWN = { end: { by: 46, from: 0, to: 0.24, carried: 0.36 }, root: { by: 42, from: 0.24, to: 0.46, carried: 0.38 } }
function carriedBy (plugged: V3, leaves: V3, laid: { at: V3, yaw: number }, d: { by: number, from: number, to: number, carried: number }, by: V3[], off: number): Mat {
  const out = along(plugged, leaves, d.by * ease((off - d.from) / (d.to - d.from)))
  const t = ease((off - d.carried) / (1 - d.carried))
  const u = 1 - t
  const line = [out, along(out, by[0], 1), by[1], laid.at]
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
  const to = [0, 1, 2].map(k => line.reduce((s, p, i) => s + p[k] * w[i], 0))
  return times(move(to[0], to[1], to[2]), times(turned(laid.yaw * t), move(-plugged[0], -plugged[1], -plugged[2])))
}
/** The connector of the toolhead's end, so far on its way off (0 to 1), for a toolhead that is this far from 0, 0. */
export function plugAt (hx: number, hz: number, off: number): Mat {
  if (off <= 0) return move(hx, 0, hz)
  // What it is drawn out of goes with the toolhead; where it lies doesn't.
  const on: V3 = [HOSE_END.at[0] + hx, HOSE_END.at[1], HOSE_END.at[2] + hz]
  return times(carriedBy(on, [0, 0, 1], LAID_END, DRAWN.end, [[-40, 20, 60], [-190, -70, 150]], off), move(hx, 0, hz))
}
/** The one of the base's end. */
export const rootAt = (off: number): Mat => off <= 0 ? id() : carriedBy(HOSE_ROOT.at, HOSE_ROOT.leaves, LAID_ROOT, DRAWN.root, [[-60, 12, 40], [-262, -110, 110]], off)

/**
 * The plate's way off. At the clip it snaps up about its pin and is lifted out of the hooks at that angle, all in the
 * carriage's frame. Then it is carried beside the machine and laid down on the table at its front right, along its edge, and
 * stays there: with something on it turned over, so that the print stands on the glass; else as it was. The way back is the
 * same way: up from the table, over, in at an angle, the pin into its hooks, then down flat. A finished print is let go on
 * that way: tilted, the plate is pulled out from under it, along itself, up and towards the machine.
 */
export const HOOK = { angle: 0.80, off: 0.26, out: 0.44 }
/** Beside the machine, clear of it by more than the plate's half: what falls there falls on the table. */
const BESIDE: V3 = [176, -52, 92]
const LAID = { x: 218, z: 116, yaw: Math.PI / 4 }
/** Laid down it stands on the glass's far edge and on its clip: how far that comes out below the plate's top, and above. */
const STANDS = { z: -65.8, below: -8.3, above: 8.2 }
const TURNS = [0.50, 0.86]
/** The plate's middle, about which it turns once it is free. */
const MIDDLE: V3 = [0, -2, 0]
/** About the upright line, to the right. */
function turned (a: number): Mat {
  const [c, s] = [Math.cos(a), Math.sin(a)]
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1])
}
/** How far it is turned as it lies there, and how high its middle is then. */
const lies = [false, true].map(over => {
  const [clip, glass] = over ? [STANDS.above, 0] : [STANDS.below, -GLASS.t]
  const turn = (over ? Math.PI : 0) + (clip - glass) / (GLASS.z - STANDS.z)
  const m = tip(-turn, 0, 0)
  return { turn, y: TABLE + 0.3 + at(m, MIDDLE)[1] - at(m, [0, glass, GLASS.z])[1] }
})
/** How far it is turned, radians: the front up. It gives way at once and lies down with a short, firm end. */
export function plateTurn (off: number, over = false): number {
  if (off <= 0) return 0
  if (off < HOOK.off) return HOOK.angle * (off / HOOK.off) ** 0.26
  const [from, to] = over ? TURNS : [HOOK.out, 0.92]
  return HOOK.angle + (lies[+over].turn - HOOK.angle) * ease((off - from) / (to - from))
}
/** Coming back turned over, what is on the plate lets go here: tilted, but far from standing on its edge. */
export const LETS_GO = (() => {
  let [lo, hi] = TURNS
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2
    if (plateTurn(m, true) < Math.PI * 0.822) lo = m
    else hi = m
  }
  return (lo + hi) / 2
})()
/** So far the plate is pulled out from under the print, mm along itself, so long after that has let go (ms). */
export const pulled = (since: number) => 150 * ease(since / 300)

interface Held { to: V3, turn: number, yaw: number }
const lay = ({ to, turn, yaw }: Held): Mat => times(move(to[0], to[1], to[2]), times(turned(yaw), times(tip(-turn, 0, 0), move(-MIDDLE[0], -MIDDLE[1], -MIDDLE[2]))))
/** Out of its hooks: where its middle is, and how it is held. */
function carried (bed: Mat, off: number, over: boolean): Held {
  const middle = at(times(bed, tip(-HOOK.angle, PIN.y, PIN.z)), MIDDLE)
  // Out of the hooks the way they open: up, and a little to the front.
  const out = ease((off - HOOK.off) / (HOOK.out - HOOK.off))
  const free: V3 = [middle[0], middle[1] + 26 * out, middle[2] + 12 * out]
  const across = ease((off - 0.34) / 0.28)
  const down = ease((off - (over ? 0.74 : 0.60)) / (over ? 0.26 : 0.40))
  const to = [LAID.x, lies[+over].y, LAID.z].map((v, k) => {
    const beside = free[k] + (BESIDE[k] - free[k]) * across
    return beside + (v - beside) * down
  }) as V3
  return { to, turn: plateTurn(off, over), yaw: LAID.yaw * across }
}
/** Where it is when the print lets go, and which way it is pulled then. */
const LET_GO = carried(id(), LETS_GO, true)
export const PULLED = sub(at(lay(LET_GO), [0, 0, 1]), at(lay(LET_GO), [0, 0, 0]))
/** The plate and its clip on that way; `bed` is where its carriage is, `since` as in Pose. */
export function glassAt (bed: Mat, off: number, over = false, since?: number): Mat {
  if (off <= 0) return bed
  if (off < HOOK.off) return times(bed, tip(-plateTurn(off, over), PIN.y, PIN.z))
  const way = carried(bed, off, over)
  // First it is pulled out as it was held; then it goes on with its way.
  const k = since === undefined ? 0 : 1 - ease((since - 260) / 520)
  if (k <= 0) return lay(way)
  const out = along(LET_GO.to, PULLED, pulled(since!))
  return lay({
    to: way.to.map((v, i) => v + (out[i] - v) * k) as V3,
    turn: way.turn + (LET_GO.turn - way.turn) * k,
    yaw: way.yaw + (LET_GO.yaw - way.yaw) * k
  })
}

/** The spine on its way: the first part of it straight up, a moment's rest, then forward and down. Coming up, backwards. */
export function spineAt (fold: number): Mat {
  if (fold <= 0) return id()
  return times(move(0, SEAT.lift * ease(fold / 0.3), 0), tip(SEAT.turn * ease((fold - 0.34) / 0.66), SEAT.y, SEAT.z))
}

/** Where every part is. */
export function place (p: Pose): Placed {
  const arm = spineAt(p.fold)
  const bed = times(arm, move(0, p.plate, 0))
  const [hx, hz] = [p.head[0] - NOZZLE.x, p.head[1] - NOZZLE.z]
  const [c, s] = [Math.cos(p.turn), Math.sin(p.turn)]
  const knob = new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, KNOB.x - c * KNOB.x - s * KNOB.z + p.push, 0, KNOB.z + s * KNOB.x - c * KNOB.z, 1])
  const glass = glassAt(bed, p.off, p.over, p.since)
  // The lever turns on a pin at the foot of the spine.
  const [lc, ls] = [Math.cos(p.lever * Math.PI / 3), Math.sin(p.lever * Math.PI / 3)]
  const lever = new Float32Array([lc, ls, 0, 0, -ls, lc, 0, 0, 0, 0, 1, 0, -106 * ls, -106 + 106 * lc, 0, 1])
  const list = [id(), arm, bed, move(0, 0, hz), move(hx, 0, hz), knob, id(), plugAt(hx, hz, p.unplugged), rootAt(p.unplugged), times(arm, lever), glass]
  const parts = new Float32Array(PARTS * 16)
  list.forEach((m, i) => parts.set(m, i * 16))
  return { parts, glass, arm, head: [hx, hz] }
}

/** How much each of the hose's six points of control has to say at each of `n` places along it, and how far it sags there. Kept: it is asked for with every picture. */
const shares = new Map<number, Array<{ w: number[], sag: number }>>()
function hoseShares (n: number) {
  let all = shares.get(n)
  if (!all) {
    all = Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1)
      const u = 1 - t
      return { w: [u ** 5, 5 * u ** 4 * t, 10 * u ** 3 * t * t, 10 * u * u * t ** 3, 5 * u * t ** 4, t ** 5], sag: 34 * Math.max(0, Math.sin(Math.PI * t)) ** 1.5 }
    })
    shares.set(n, all)
  }
  return all
}
/** The hose: a curve of fixed length from the base's connector to the toolhead's, lying on the table where it reaches it. */
export function hosePath (hx: number, hz: number, n = 48, unplugged = 0): V3[] {
  const [plug, root] = [plugAt(hx, hz, unplugged), rootAt(unplugged)]
  const [a, d] = [at(root, HOSE_ROOT.at), at(plug, HOSE_END.at)]
  const from = sub(at(root, along(HOSE_ROOT.at, HOSE_ROOT.leaves, 1)), a)
  const way = sub(at(plug, along(HOSE_END.at, HOSE_END.leaves, 1)), d)
  // It is stiff, and bends evenly: the nearer its ends are to each other, the more its loop bulges out beside them.
  const apart = Math.hypot(d[0] - a[0], d[2] - a[2]) || 1
  const bulge = 0.8 * Math.max(0, 170 - apart)
  const aside: V3 = [(d[0] - a[0]) / apart * bulge, 0, (d[2] - a[2]) / apart * bulge]
  const share = hoseShares(n)
  const curve = (k: number): V3[] => {
    const points = [a, along(a, from, k * 0.4), along(along(a, from, k), aside, -1), along(along(d, way, k), aside, 1), along(d, way, k * 0.4), d]
    return share.map(({ w, sag }) => {
      const p: V3 = [0, 0, 0]
      for (let m = 0; m < 6; m++) for (let j = 0; j < 3; j++) p[j] += w[m] * points[m][j]
      // Gravity pulls the middle down; the table stops it.
      p[1] = Math.max(p[1] - sag, TABLE + 11.5)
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
