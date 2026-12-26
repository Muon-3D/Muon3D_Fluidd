// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited.
import { along, cross, HOSE_END, HOSE_ROOT, NOZZLE, sub, unit, type V3 } from './rig'
import { HOUSING, type Shape } from './shapes'

/**
 * Small things drawn by rule, from photos of a real machine: the nozzle in its silicone, the button that unlocks the hose,
 * the hose's two connectors with what is in their faces, and the sockets these go into.
 */

/**
 * The openings in the toolhead's housing that the hose's connector covers, mm with the toolhead at 0, 0. The first three are
 * cut straight back along z, so an even slot looks curved where it goes through the round corner; the last is a screw's hole
 * in the left side. Places and sizes from the machine's own model, checked against a photo whose camera was worked out.
 * The shader cuts them (glsl.ts), and the connector has what goes into them. Which is for what isn't said here.
 */
export const OPENINGS = {
  /** An even slot with round ends: its middle, half its size. */
  upper: { x: -9.79, y: -78.98, wide: 7.84, high: 2.19, round: 2 },
  /** Under it a cut that a thin metal rim fills, and the rim's own mouth. */
  lower: { x: -9.85, y: -84, wide: 4.84, high: 2, round: 1.45, mouth: { x: -9.8, y: -84.1, wide: 4.2, high: 1.25 } },
  /** A round one through the flat front, with a light fitting in it, flush, and that one's bore. */
  round: { x: 0.6, y: -86.9, r: 4, fitting: 3.5, bore: 1.35 },
  /** In the left side, a screw sunk in it. */
  screw: { y: -91.1, z: 74.45, r: 3.7, head: 2.55 }
}
/** The housing's corner: where the bend's middle is, and how far round it goes until it is the flat front. */
const BEND = { x: HOUSING.left + HOUSING.round, z: HOUSING.front - HOUSING.round }
const BENDS = HOUSING.round * Math.PI / 2
/** A point so far round that corner from the left side to the front (mm along it, 0 where it begins to bend), `out` of it. */
function onCorner (round: number, y: number, out: number): V3 {
  const r = HOUSING.round + out
  if (round < 0) return [BEND.x - r, y, BEND.z + round]
  if (round > BENDS) return [BEND.x + round - BENDS, y, BEND.z + r]
  const a = Math.PI - round / HOUSING.round
  return [BEND.x + r * Math.cos(a), y, BEND.z + r * Math.sin(a)]
}

/**
 * The connector on the base seen from its end, and so its opening in the wall: across and up from its middle. Its upper and
 * its lower edge are one gentle S each. Measured in the machine's own model.
 */
const OUTLINE: ReadonlyArray<[x: number, y: number]> = [
  [-10.1, 0], [-10.1, 4.6], [-9.8, 6.74], [-9.44, 7.76], [-8.91, 8.92], [-8.21, 10.04], [-7.32, 11.15], [-6.44, 11.87], [-5.38, 12.71], [-3.96, 13.3], [-2.55, 13.79], [-1.14, 14.12],
  [0.28, 14.13], [1.52, 14.06], [2.4, 14.21], [3.28, 14.46], [4.17, 15.03], [5.05, 15.42], [5.94, 15.58], [6.82, 15.55], [7.7, 15.33], [8.59, 14.89], [9.47, 14.15], [10, 13.41], [10.36, 12.55],
  [10.55, 11.2], [10.55, 5], [10.55, 2], [10.55, -1], [10.55, -5], [10.55, -10.6], [10.36, -12.23], [10, -13.05], [9.47, -13.82], [8.59, -14.54], [7.7, -15.12], [6.29, -15.28], [4.17, -15.25], [2.05, -15.25],
  [0.63, -15.08], [-0.25, -14.42], [-1.14, -13.47], [-2.02, -13.02], [-2.9, -12.85], [-3.79, -12.96], [-5.02, -12.9], [-6.44, -12.51], [-7.5, -11.95], [-8.38, -11.2], [-9.09, -10.34], [-9.62, -9.36], [-10.1, -7.2]
]
/**
 * What stands out of the opening's end, and has its holes in the connector's: a short round tube and a flat plug. Across and
 * up from the middle as above, mm; `out`: how far it stands out. By a photo.
 */
export const STANDS_IN = { tube: { x: -5.4, y: 0.9, r: 3.5, out: 6.2 }, plug: { x: 2.7, y: -2, wide: 8.4, high: 2.8, out: 11 } }
/** The button by the connector, on the toolhead's top. */
const BUTTON = { x: 6.9, z: 80.2, r: 3 }

/** What a thing is made of (glsl.ts thingF): turned metal, whose colour is how it shines back; silicone; grained plastic; a lamp; the shells of the base and of the toolhead. */
const [METAL, DULL, SILICONE, GRAINED, LAMP, BASE, HEAD] = [3, 3.3, 4, 5, 6, 9, 10]
const BLACK = [0.013, 0.0135, 0.014]
const SOOT = [0.003, 0.003, 0.003]
const STEEL = [0.80, 0.77, 0.72]
const BRONZE = [0.20, 0.135, 0.062]
/** The toolhead's shell, as the model has it. */
const SHELL = [0.56, 0.585, 0.60]
const SOCKET = [0.030, 0.032, 0.034]

type Point = (x: number, y: number, z: number) => V3

/** A heap of surfaces that becomes one shape. Which way a normal faces doesn't matter: the shader turns it to who looks. */
function heap () {
  const v: number[] = []
  const ix: number[] = []
  const put = (p: V3, n: V3, colour: number[], kind: number) => {
    v.push(...p, ...unit(n), ...colour, kind)
    return v.length / 10 - 1
  }
  /** A skin over rings of as many points each, `closed` round; its normals are the surface's own. */
  const skin = (rings: V3[][], colour: number[], kind: number, closed = true) => {
    const n = rings[0].length
    const s = v.length / 10
    const next = (i: number, by: number) => closed ? (i + by + n) % n : Math.min(n - 1, Math.max(0, i + by))
    // A ring that has shrunk to a point takes the way round from the one beside it.
    const wide = rings.map((ring, j) => Math.hypot(...sub(ring[0], ring[n >> 1])) > 1e-6 ? ring : rings[j ? j - 1 : 1])
    rings.forEach((ring, j) => ring.forEach((p, i) => {
      const round = sub(wide[j][next(i, 1)], wide[j][next(i, -1)])
      const on = sub(rings[Math.min(rings.length - 1, j + 1)][i], rings[Math.max(0, j - 1)][i])
      put(p, cross(round, on), colour, kind)
    }))
    for (let j = 0; j + 1 < rings.length; j++) {
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const [a, b] = [s + j * n + i, s + j * n + next(i, 1)]
        ix.push(a, b, a + n, b, b + n, a + n)
      }
    }
  }
  /** A flat face inside a ring. */
  const cap = (ring: V3[], colour: number[], kind: number) => {
    const middle = ring.reduce((sum, p) => along(sum, p, 1 / ring.length), [0, 0, 0] as V3)
    const n = cross(sub(ring[0], middle), sub(ring[Math.floor(ring.length / 4)], middle))
    const s = put(middle, n, colour, kind)
    ring.forEach(p => put(p, n, colour, kind))
    ring.forEach((_, i) => ix.push(s, s + 1 + i, s + 1 + (i + 1) % ring.length))
  }
  /** Turned about a line: `profile` is (radius, how far along it), each step with an edge of its own, or `soft` all of it. */
  const turned = (on: Point, profile: number[][], colour: number[], kind: number, n = 36, soft = false) => {
    const rings = profile.map(([r, h]) => Array.from({ length: n }, (_, i) => on(r * Math.cos(i / n * Math.PI * 2), h, r * Math.sin(i / n * Math.PI * 2))))
    if (soft) skin(rings, colour, kind)
    else for (let k = 0; k + 1 < rings.length; k++) skin([rings[k], rings[k + 1]], colour, kind)
  }
  /** A flat piece: a few points round it, seen from `n`. */
  const flat = (points: V3[], n: V3, colour: number[], kind: number) => {
    const s = points.map(p => put(p, n, colour, kind))[0]
    for (let i = 1; i + 1 < points.length; i++) ix.push(s, s + i, s + i + 1)
  }
  return { skin, cap, turned, flat, count: () => ix.length, shape: (): Shape => ({ verts: new Float32Array(v), index: new Uint32Array(ix) }) }
}
/** A rectangle with round corners about 0, in points that go round it. */
function rounded (w: number, h: number, r: number, each = 5): Array<[number, number]> {
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sx, sy], c) => Array.from({ length: each }, (_, i): [number, number] => {
    const a = (c + i / (each - 1)) * Math.PI / 2
    return [sx * (w - r) + r * Math.cos(a), sy * (h - r) + r * Math.sin(a)]
  }))
}

/**
 * On the toolhead itself, in its own place, its shell's top at -75.2: the black silicone square that rises
 * softly to the nozzle, the low bright ring that looks out of it; the socket for the hose; and, from `button` on, the small round button.
 */
export function headBits (): Shape & { button: number } {
  const { skin, turned, count, shape } = heap()
  const top = -74.5
  const [x0, x1, z0, z1, R] = [-8.5, 9.75, -14.72, 7.1, 3.4]
  /** The square's outline, its two corners to the front round. */
  const outline = (inset: number, y: number): V3[] => {
    const [a, b, c, d] = [x0 + inset, x1 - inset, z0 + inset, z1 - inset]
    const bend = (cx: number, from: number) => Array.from({ length: 7 }, (_, i): V3 => {
      const t = (from + i / 12) * Math.PI
      return [cx + R * Math.cos(t), y, d - R + R * Math.sin(t)]
    })
    return [[a, y, c], [b, y, c], ...bend(b - R, 0), ...bend(a + R, 0.5)]
  }
  skin([outline(0, -92), outline(0, top - 0.7)], BLACK, SILICONE)
  const brink = outline(0.7, top)
  skin([outline(0, top - 0.7), brink], BLACK, SILICONE)
  const at: Point = (x, y, z) => [NOZZLE.x + x, y, NOZZLE.z + z]
  // The top, from its brink to where it rises softly to the tip.
  skin([brink, brink.map(([x, , z]) => {
    const a = Math.atan2(z - NOZZLE.z, x - NOZZLE.x)
    return at(7.6 * Math.cos(a), top, 7.6 * Math.sin(a))
  })], BLACK, SILICONE)
  turned(at, [[7.7, top], [6.9, top + 0.12], [6, top + 0.65], [5.2, top + 1.6], [4.6, top + 2.4], [4, top + 2.85], [3.5, top + 2.95], [3.1, top + 2.75], [2.9, top + 2.3]], BLACK, SILICONE, 32, true)
  // Of the tip itself only a low bright ring looks out, with its hole in the middle.
  turned(at, [[2.85, top + 2.2], [2.85, NOZZLE.y - 0.85], [2.6, NOZZLE.y - 0.4], [2.1, NOZZLE.y - 0.1], [1.5, NOZZLE.y], [0.95, NOZZLE.y]], STEEL, METAL, 32)
  turned(at, [[0.95, NOZZLE.y], [0.55, NOZZLE.y - 0.5], [0, NOZZLE.y - 0.6]], SOOT, SILICONE, 16)
  // Its corner and its front, one even face, with the openings that the connector covers cut into it by the shader.
  const round = [-5.85, -2.8, ...Array.from({ length: 27 }, (_, i) => BENDS * i / 26), ...Array.from({ length: 10 }, (_, i) => BENDS + 46.3 * (i + 1) / 10)]
  // It begins where the light model's own ends, which stands out a little further.
  const out = (i: number) => i ? 0.05 : 0.17
  skin([-104.85, -75.3].map(y => round.map((u, i) => onCorner(u, Math.max(y, i ? -105 : -104.6), out(i)))), SHELL, HEAD, false)
  // Between that and the top there was a gap, black, and along its left side as well.
  const rim = [-74, ...round]
  skin([-75.65, -75.3].map(y => rim.map((u, i) => onCorner(u, y, i < 2 ? 0.2 : 0.05))), SHELL, HEAD, false)
  skin([[-75.3, 0], [-75.21, 0.95]].map(([y, less]) => rim.map((u, i) => onCorner(u, y, (i < 2 ? 0.2 : 0.05) - less))), SHELL, HEAD, false)
  const button = count()
  turned((x, y, z) => [BUTTON.x + x, y, BUTTON.z + z], [[BUTTON.r, -75.4], [BUTTON.r, -74.6], [BUTTON.r - 0.35, -74.25], [BUTTON.r - 1.1, -74.2], [0, -74.35]], BLACK, SILICONE, 28)
  return { ...shape(), button }
}

/** A round shape in a plane across the hose: `on` is a point of it, across, up and to the front. */
const oval = (on: Point, { x, y }: { x: number, y: number }, w: number, h: number, r: number, front: number) => rounded(w, h, r, 11).map(([a, c]) => on(x + a, y + c, front))

/** What of the hose's two connectors is drawn when: the whole of the one, then of the other. */
export interface Connectors extends Shape { head: [from: number, count: number], root: [from: number, count: number] }

/**
 * The hose's connectors as they are plugged in, the toolhead at 0, 0. The one on the toolhead is black all over: a collar
 * that goes round the shell's corner to its side, a thin bronze seam with a tiny lamp in it, and the boot that narrows to the
 * hose. The one on the base is a boot that comes out of its wall, leaning to the front.
 */
export function connectors (): Connectors {
  const { skin, cap, turned, count, shape } = heap()
  const ease = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }

  // ---- on the toolhead
  const [left, right, low, high] = [-22.4, 6.9, -97.1, -75.25]
  // From the middle of the housing's bend each point of the collar's inside has its own on the outside.
  const shell = { ...BEND, r: HOUSING.round + 0.15 }
  const [beside, before] = [shell.x - left, 85.9 - shell.z]
  const across = Array.from({ length: 19 }, (_, i) => {
    // From where the collar's edge is at the side, round to the front.
    const first = Math.asin((73.4 - shell.z) / shell.r)
    const a = Math.PI - first - (Math.PI / 2 - first) * i / 18
    const [c, s] = [Math.cos(a), Math.sin(a)]
    const far = ((Math.abs(c) / beside) ** 12 + (Math.abs(s) / before) ** 12) ** (-1 / 12)
    return { inside: [shell.x + shell.r * c, shell.z + shell.r * s], outside: [shell.x + far * c, shell.z + far * s] }
  }).concat({ inside: [right, shell.z + shell.r], outside: [right, 85.9] })
  across[0].inside[1] = across[0].outside[1] = 73.4
  const line = (side: 'inside' | 'outside', y: number) => across.map(({ [side]: [x, z] }): V3 => [x, y, Math.max(73.4, z)])
  for (const side of ['inside', 'outside'] as const) skin([line(side, low), line(side, high)], BLACK, GRAINED, false)
  for (const y of [low, high]) skin([line('inside', y), line('outside', y)], BLACK, GRAINED, false)
  for (const i of [0, across.length - 1]) skin([low, high].map(y => (['inside', 'outside'] as const).map(side => line(side, y)[i])), BLACK, GRAINED, false)
  // A small notch low in its side, by the screw's hole.
  cap(rounded(2.2, 1.9, 1.8).filter(([z]) => z >= 0).map(([z, y]): V3 => [left - 0.05, OPENINGS.screw.y + y, 73.4 + z]), SOOT, SILICONE)
  // Inside, what goes into the housing's openings, each opposite its own and a little smaller: a flat tongue, a flat plug, a round tube.
  const { upper, lower: { mouth }, round: hole } = OPENINGS
  const toHead: Point = (x, y, z) => [x, y, z]
  const bar = ({ x, y, wide, high }: { x: number, y: number, wide: number, high: number }, less: number, tip: number, colour: number[], kind: number) => {
    const ring = (inset: number, z: number) => oval(toHead, { x, y }, wide - less - inset, high - less - inset, high - less - inset - 0.05, z)
    skin([ring(0, 85.5), ring(0, tip + 0.4), ring(0.4, tip)], colour, kind)
    cap(ring(0.4, tip), kind === DULL ? SOOT : colour, SILICONE)
  }
  bar(upper, 0.3, 73.5, BLACK, SILICONE)
  bar(mouth, 0.12, 74.5, [0.30, 0.31, 0.32], DULL)
  turned((x, z, y) => [hole.x + x, hole.y + y, z], [[hole.fitting, 85.5], [hole.fitting, 84.6], [hole.bore - 0.1, 84.6], [hole.bore - 0.1, 77]], BLACK, SILICONE)
  turned((x, z, y) => [hole.x + x, hole.y + y, z], [[hole.bore - 0.1, 77], [0.7, 77], [0.7, 79], [0, 79]], SOOT, SILICONE)

  const [cx, cy, w, h] = [(left + right) / 2, (low + high) / 2, (right - left) / 2, (high - low) / 2]
  const at = (z: number, less: number, r: number) => rounded(w - less, h - less, r).map(([x, y]): V3 => [cx + x, cy + y, z])
  cap(at(85.95, 0.05, 2.2), BLACK, GRAINED)
  skin([at(85.9, 0.35, 2), at(87.5, 0.35, 2)], BRONZE, DULL)
  // Its fine marks, in two groups along the top.
  for (const x of [-17.5, 1.5]) for (const i of [0, 1, 2, 3]) skin([[x + i * 0.75, -75.5], [x + i * 0.75, -76.5]].map(([a, y]) => [[a, y, 85.95], [a + 0.3, y, 85.95], [a + 0.3, y, 87.4], [a, y, 87.4]] as V3[]), BLACK, SILICONE)
  // The lamp, on the side one sees from the front left.
  turned((x, d, z) => [left + 0.32 - d, -88.4 + z, 86.7 + x], [[0.85, 0], [0.75, 0.35], [0, 0.45]], [0.10, 1, 0.16], LAMP, 12)

  const boot = (rings: number, ring: (t: number) => V3[]) => {
    const list = Array.from({ length: rings }, (_, i) => ring(i / (rings - 1)))
    skin(list, BLACK, GRAINED)
    for (const end of [list[0], list[list.length - 1]]) cap(end, BLACK, GRAINED)
  }
  const end = along(HOSE_END.at, HOSE_END.leaves, 11.8)
  boot(16, t => {
    const s = ease((t - 0.12) / 0.75)
    const z = 87.5 + (end[2] - 87.5) * t
    // The end's edge is a little round.
    const lip = 0.7 * ease((t - 0.94) / 0.06)
    return rounded(w + (11.8 - w) * s - lip, h + (11.6 - h) * s - lip, 2.4 + 6.6 * s, 7).map(([x, y]): V3 => [cx + (end[0] - cx) * ease(t) + x, cy + (end[1] - cy) * t * t + y, z])
  })
  const head: Connectors['head'] = [0, count()]

  // ---- on the base: straight to the front. Its own end is cut square; a collar, the seam, and the body, which draws in to the hose.
  const { face, leaves } = HOSE_ROOT
  const base = along(HOSE_ROOT.at, leaves, 12)
  /** Its outline so far to the front, `t` of the way to the round end, `less` inside it. */
  const ring = (z: number, t: number, less: number) => OUTLINE.map(([x, y]): V3 => {
    const l = Math.hypot(x, y)
    const k = (1 - less / l) * (1 - t) + (11.2 - less) / l * t
    return [face[0] + x * k + (base[0] - face[0]) * t, face[1] + y * k + (base[1] - face[1]) * t, z]
  })
  const [collar, body] = [face[2] + 10.2, face[2] + 12]
  skin([ring(face[2], 0, 0.9), ring(face[2] + 0.5, 0, 0.35), ring(collar, 0, 0.35)], BLACK, GRAINED)
  cap(ring(face[2], 0, 0.9), BLACK, GRAINED)
  cap(ring(collar, 0, 0.35), BLACK, GRAINED)
  skin([ring(collar, 0, 0.7), ring(body, 0, 0.7)], BRONZE, DULL)
  cap(ring(body, 0, 0.35), BLACK, GRAINED)
  boot(18, t => ring(body + (base[2] - body) * t, ease((t - 0.18) / 0.64), 0.35 + 0.8 * ease((t - 0.95) / 0.05)))
  // A small notch in the collar's left side; and in its end nothing but holes.
  cap(rounded(2.1, 1.5, 1.4).map(([z, y]): V3 => [face[0] - 9.82, face[1] - 0.4 + y, collar - 2.1 + z]), SOOT, SILICONE)
  const onEnd: Point = (x, y, z) => [face[0] + x, face[1] + y, face[2] - z]
  const { tube, plug } = STANDS_IN
  cap(oval(onEnd, tube, tube.r + 0.4, tube.r + 0.4, tube.r + 0.4, 0.07), SOOT, SILICONE)
  cap(oval(onEnd, plug, plug.wide / 2 + 0.4, plug.high / 2 + 0.4, 1.3, 0.07), SOOT, SILICONE)
  return { ...shape(), head, root: [head[1], count() - head[1]] }
}

/**
 * The base's front left wall and the opening for the hose in it: a hole with that connector's outline, which leads in to the
 * back at a slant to the wall. Its end is square to that way; there stand the tube and the plug that go into the connector.
 * `wall`: how much of it is the wall itself.
 */
export function baseSide (): Shape & { wall: number } {
  const { skin, cap, turned, flat, count, shape } = heap()
  const { face, wall } = HOSE_ROOT
  const q = Math.SQRT1_2
  const outward: V3 = [-q, 0, q]
  /** On the wall: along it and up, from the opening's middle. */
  const on = (s: number, y: number): V3 => [face[0] + s * q, face[1] + y, face[0] + s * q + wall]
  const [s0, s1, y0, y1] = [-61.1, 79.1, -19.8, 23.2]
  const hole = OUTLINE.map(([x, y]) => [x / q, y])
  // From each point of its edge straight on to the wall's own edge: these lie near enough that no two meet both its corners.
  const edge = hole.map(([s, y]) => {
    const k = Math.min(s > 0 ? s1 / s : s0 / s, y > 0 ? y1 / y : y < 0 ? y0 / y : Infinity)
    return [s * k, y * k]
  })
  hole.forEach((p, i) => {
    const j = (i + 1) % hole.length
    const [a, b] = [edge[i], edge[j]]
    // Round a corner of the wall that corner belongs to it.
    const turn = Math.abs(a[0] - b[0]) > 1e-6 && Math.abs(a[1] - b[1]) > 1e-6 ? [[a[0] + b[0] > (s0 + s1) ? s1 : s0, a[1] + b[1] > (y0 + y1) ? y1 : y0]] : []
    flat([p, a, ...turn, b, hole[j]].map(([s, y]) => on(s, y)), outward, SHELL, BASE)
  })
  const wallEnds = count()
  // The way in, and its end.
  const back = face[2] - 0.4
  const ring = (z?: number) => OUTLINE.map(([x, y]): V3 => [face[0] + x, face[1] + y, z ?? face[0] + x + wall])
  skin([ring(), ring(back)], SOCKET, SILICONE)
  cap(ring(back), SOOT, SILICONE)
  const { tube, plug } = STANDS_IN
  const at: Point = (x, y, z) => [face[0] + x, face[1] + y, back + z]
  const round: Point = (x, h, z) => at(tube.x + x, tube.y + z, h)
  turned(round, [[tube.r, 0], [tube.r, tube.out - 0.3], [tube.r - 0.3, tube.out]], SOCKET, SILICONE)
  turned(round, [[tube.r - 0.3, tube.out], [tube.r - 1, tube.out]], [0.34, 0.35, 0.36], DULL)
  turned(round, [[tube.r - 1, tube.out], [tube.r - 1, 1], [0, 1]], SOOT, SILICONE)
  const box = (less: number, z: number) => oval(at, plug, plug.wide / 2 - less, plug.high / 2 - less, plug.high / 2 - less - 0.1, z)
  skin([box(0, 0), box(0, plug.out)], [0.30, 0.31, 0.32], DULL)
  skin([box(0, plug.out), box(0.45, plug.out)], STEEL, METAL)
  cap(box(0.45, plug.out - 0.5), SOOT, SILICONE)
  return { ...shape(), wall: wallEnds }
}
