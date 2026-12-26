// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Muon 3D Technologies Limited.
import { along, cross, HOSE_END, HOSE_ROOT, NOZZLE, sub, unit, type V3 } from './rig'
import type { Shape } from './shapes'

/**
 * Small things drawn by rule, from photos of a real machine: the nozzle in its silicone, the button that unlocks the hose,
 * the hose's two connectors with what is in their faces, and the sockets these go into.
 */

/**
 * Where in a connector's face things are, mm from its middle, up and across. One table for both ends of the hose and for both
 * sockets: how they really lie isn't seen in any photo yet, and then only this changes.
 */
export const FACE = {
  air: { up: 4.6, across: 0, r: 4.1 },
  usb: { up: -2.7, across: 0, wide: 8.6, high: 2.8 },
  filament: { up: -7.4, across: 0, r: 1.9 }
}
/** The button by the connector, on the toolhead's top. */
const BUTTON = { x: 6.9, z: 80.2, r: 3 }

/** What a thing is made of (glsl.ts thingF): turned metal, whose colour is how it shines back; silicone; grained plastic; a lamp. */
const [METAL, SATIN, DULL, SILICONE, GRAINED, LAMP] = [3, 3.23, 3.3, 4, 5, 6]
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
  const turned = (on: Point, profile: number[][], colour: number[], kind: number, n = 24, soft = false) => {
    const rings = profile.map(([r, h]) => Array.from({ length: n }, (_, i) => on(r * Math.cos(i / n * Math.PI * 2), h, r * Math.sin(i / n * Math.PI * 2))))
    if (soft) skin(rings, colour, kind)
    else for (let k = 0; k + 1 < rings.length; k++) skin([rings[k], rings[k + 1]], colour, kind)
  }
  return { skin, cap, turned, count: () => ix.length, shape: (): Shape => ({ verts: new Float32Array(v), index: new Uint32Array(ix) }) }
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
  const { skin, cap, turned, count, shape } = heap()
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
  // Where the hose's connector goes round it the shell's corner has a gap under its upper edge: closed.
  skin([-76.3, -75.35].map(y => corner(12.02).map(([x, z]): V3 => [x, y, z])), SHELL, SATIN, false)
  // The hose's socket, in the flat front beside the corner.
  socket({ skin, cap, turned }, (across, up, out) => [HOSE_END.face[0] + across, HOSE_END.face[1] + up, HOSE_END.face[2] + out], 7.9, 10.1)
  const button = count()
  turned((x, y, z) => [BUTTON.x + x, y, BUTTON.z + z], [[BUTTON.r, -75.4], [BUTTON.r, -74.6], [BUTTON.r - 0.35, -74.25], [BUTTON.r - 1.1, -74.2], [0, -74.35]], BLACK, SILICONE, 28)
  return { ...shape(), button }
}

/** The shell's round corner at the front left, so far from its middle, and on along the front. */
const corner = (r: number): Array<[number, number]> => [...Array.from({ length: 13 }, (_, i): [number, number] => {
  const a = Math.PI * (1 - i / 24)
  return [-7.6 + r * Math.cos(a), 72.4 + r * Math.sin(a)]
}), [15, 72.4 + r]]

type Tools = Pick<ReturnType<typeof heap>, 'skin' | 'cap' | 'turned'>
/** Round in the face, `out` of it: for `turned`. */
const round = (on: Point, { across, up }: { across: number, up: number }): Point => (x, h, z) => on(across + x, up + z, h)
const flat = (on: Point, ring: Array<[number, number]>, { across, up }: { across: number, up: number }, out: number) => ring.map(([x, y]) => on(across + x, up + y, out))

/** A dark panel in the machine's side with the three openings; `on` is a point of it: across, up, and out of it. */
function socket ({ skin, cap, turned }: Tools, on: Point, w: number, h: number) {
  const middle = { across: 0, up: 0 }
  const panel = flat(on, rounded(w, h, 2.4), middle, 0.35)
  skin([flat(on, rounded(w, h, 2.4), middle, -1.6), panel], SOCKET, SILICONE)
  cap(panel, SOCKET, SILICONE)
  const { air, usb, filament } = FACE
  turned(round(on, air), [[air.r + 0.9, 0.35], [air.r + 0.9, 0.8], [air.r + 0.1, 0.8], [air.r + 0.1, 0.4]], BLACK, SILICONE)
  turned(round(on, air), [[air.r + 0.1, 0.45], [0, 0.45]], SOOT, SILICONE)
  const slot = (more: number) => rounded(usb.wide / 2 + more, usb.high / 2 + more, usb.high / 2 + more)
  skin([flat(on, slot(0.7), usb, 0.35), flat(on, slot(0.7), usb, 0.7), flat(on, slot(0.15), usb, 0.7), flat(on, slot(0.15), usb, 0.4)], STEEL, DULL)
  cap(flat(on, slot(0.15), usb, 0.45), SOOT, SILICONE)
  cap(flat(on, rounded(usb.wide / 2 - 1.2, 0.35, 0.3), usb, 0.55), SOCKET, SILICONE)
  turned(round(on, filament), [[filament.r + 0.8, 0.35], [filament.r + 0.8, 0.8], [filament.r, 0.8], [filament.r - 0.8, 0.45]], STEEL, METAL, 18)
  turned(round(on, filament), [[filament.r - 0.8, 0.46], [0, 0.46]], SOOT, SILICONE, 12)
}
/** What goes into it, on the connector's own face: `out` is the way it goes in. */
function contacts ({ skin, cap, turned }: Tools, on: Point) {
  const { air, usb, filament } = FACE
  turned(round(on, air), [[air.r, -0.2], [air.r, 4], [air.r - 1, 4], [air.r - 1, 0.2]], BLACK, SILICONE)
  turned(round(on, air), [[air.r - 1, 0.25], [0, 0.25]], SOOT, SILICONE)
  const shell = (less: number) => rounded(usb.wide / 2 - less, usb.high / 2 - less, usb.high / 2 - less)
  skin([flat(on, shell(0), usb, -0.2), flat(on, shell(0), usb, 5.6)], STEEL, METAL)
  skin([flat(on, shell(0), usb, 5.6), flat(on, shell(0.4), usb, 5.6)], STEEL, METAL)
  cap(flat(on, shell(0.4), usb, 5.2), SOOT, SILICONE)
  turned(round(on, filament), [[filament.r, -0.2], [filament.r, 2.4], [1.0, 5], [0.65, 5]], [0.78, 0.56, 0.27], METAL, 18)
  turned(round(on, filament), [[0.65, 4.9], [0, 4.9]], SOOT, SILICONE, 10)
}

/** What of the hose's two connectors is drawn when: the whole of the one, then of the other. */
export interface Connectors extends Shape { head: [from: number, count: number], root: [from: number, count: number] }

/**
 * The hose's connectors as they are plugged in, the toolhead at 0, 0. The one on the toolhead is black all over: a collar
 * that goes round the shell's corner to its side, a thin bronze seam with a tiny lamp in it, and the boot that narrows to the
 * hose. The one on the base is a boot that comes out of its wall, leaning to the front.
 */
export function connectors (): Connectors {
  const { skin, cap, turned, count, shape } = heap()
  const tools = { skin, cap, turned }
  const ease = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }

  // ---- on the toolhead
  const [left, right, low, high] = [-22.4, 6.9, -97.1, -75.25]
  // The shell's corner is round about here; from there each point of the collar's inside has its own on the outside.
  const shell = { x: -7.6, z: 72.4, r: 12.15 }
  const across = Array.from({ length: 19 }, (_, i) => {
    const a = Math.PI * (1 - i / 36)
    const [c, s] = [Math.cos(a), Math.sin(a)]
    const far = ((Math.abs(c) / 14.8) ** 12 + (Math.abs(s) / 13.5) ** 12) ** (-1 / 12)
    return { inside: [shell.x + shell.r * c, shell.z + shell.r * s], outside: [shell.x + far * c, shell.z + far * s] }
  }).concat({ inside: [right, shell.z + shell.r], outside: [right, shell.z + 13.5] })
  across[0].inside[1] = across[0].outside[1] = 73.4
  const line = (side: 'inside' | 'outside', y: number) => across.map(({ [side]: [x, z] }): V3 => [x, y, Math.max(73.4, z)])
  for (const side of ['inside', 'outside'] as const) skin([line(side, low), line(side, high)], BLACK, GRAINED, false)
  for (const y of [low, high]) skin([line('inside', y), line('outside', y)], BLACK, GRAINED, false)
  for (const i of [0, across.length - 1]) skin([low, high].map(y => (['inside', 'outside'] as const).map(side => line(side, y)[i])), BLACK, GRAINED, false)
  // Two ribs low on its side, to hold it by.
  for (const y of [-93.6, -89.6]) turned((r, h, z) => [left - 0.1 + Math.min(0, -r) * 0.45, y + z * 0.8, 74 + h], [[1.4, 0], [1.4, 3.4], [0, 3.6]], BLACK, GRAINED, 10)
  contacts(tools, (x, up, out) => [HOSE_END.face[0] + x, HOSE_END.face[1] + up, HOSE_END.face[2] + 0.2 - out])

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
    cap(list[list.length - 1], BLACK, GRAINED)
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

  // ---- on the base: from its wall, straight to the front
  const { face, wall, leaves } = HOSE_ROOT
  const base = along(HOSE_ROOT.at, leaves, 11.5)
  boot(12, t => {
    const s = t
    const lip = 0.7 * ease((t - 0.92) / 0.08)
    // At the wall it is cut along that, at its end square to the way it goes.
    const side = unit(along([wall[0] * (1 - s), 0, wall[2] * (1 - s)], [1, 0, 0.06], s))
    const middle = along(face, sub(base, face), t)
    return rounded(14.4 + (11.7 - 14.4) * s - lip, 14.8 + (11.7 - 14.8) * s - lip, 3.2 + 5.8 * s, 7).map(([x, y]): V3 => along([middle[0], middle[1] + y, middle[2]], side, x))
  })
  cap(rounded(14.4, 14.8, 3.2, 7).map(([x, y]): V3 => along([face[0], face[1] + y, face[2]], wall, x)), BLACK, GRAINED)
  contacts(tools, onWall(-1))
  return { ...shape(), head, root: [head[1], count() - head[1]] }
}
/** A point of the base's wall, about the middle of the connector there: along it, up, and out of it (or, -1, into it). */
const onWall = (way: 1 | -1): Point => (x, up, out) => {
  const { face, wall } = HOSE_ROOT
  const p = along([face[0], face[1] + up, face[2]], wall, x)
  return along(p, [-wall[2], 0, wall[0]], out * way)
}
/** The socket in the base's wall. */
export function rootSocket (): Shape {
  const { skin, cap, turned, shape } = heap()
  socket({ skin, cap, turned }, onWall(1), 15.4, 16)
  return shape()
}
