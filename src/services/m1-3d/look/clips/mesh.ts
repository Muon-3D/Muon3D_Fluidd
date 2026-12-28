import { middleHeight, tapColour } from '../../live-state'
import type { V3 } from '../rig'
import { GREY, type Heights, type Ring } from './look'
import type { Clip } from './play'
import type { Mesh, MachineState } from './state'

/**
 * Measuring the plate. The places still to be measured stand as faint grey rings. Each touch lights up at the nozzle's tip,
 * where it happens, in the colour of the height it found (green level, blue lower, red higher, as the page's own marks), and
 * leaves its own mark on the plate: the first at a place a spot, the second a ring round it, and so on, so that they can be
 * counted. Two that don't agree are done again: their marks pale, since only the last pair counts. On the way to the next
 * place the tip is grey: no height is known there yet. Once all are found the heights are laid over the plate as one surface.
 */
type MeshState = MachineState['mesh']
/** `n`: how many touches are drawn, fractions while the newest comes in; `lit`: how long ago the newest touch was, 1 once its light is over. */
type Drawn = { n: number, seen: number, map: number, lit: number }

export const POINT_IN_MS = 320
export const MAP_MS = 1400
/** So long a touch lights up at the nozzle. */
export const TIP_MS = 700

/** No height is known there yet: never one of the heights' colours. */
const PLAN_INK: V3 = GREY
/** The place being measured. */
const NOW_INK: V3 = [0.62, 0.70, 0.72]
/** How much of the surface shows while points are still coming. */
const GROWING = 0.75
/** The glass in printer millimetres, and how far the colour reaches past the outer points. */
const [WIDE, DEEP, PAST] = [200, 180, 14]
const [ACROSS, ROWS] = [28, 24]

const linear = (hex: number): V3 => [16, 8, 0].map(s => (((hex >> s) & 255) / 255) ** 2.2) as V3
const near = (a: { x: number, y: number }, x: number, y: number) => Math.abs(a.x - x) < 2 && Math.abs(a.y - y) < 2
const marks = (m: Mesh) => m.points.map(p => ({ ...p, homing: false }))

/** One touch: at which place, which it is there, the height it found, and whether it counts (the last two do). */
interface Tap { x: number, y: number, z: number, at: number, k: number, counts: boolean }
const touches = new WeakMap<Mesh, Tap[]>()
function touchesOf (m: Mesh): Tap[] {
  let all = touches.get(m)
  if (!all) {
    all = m.points.flatMap(({ x, y, z, taps = [z] }, at) => taps.map((z, k) => ({ x, y, z, at, k, counts: k >= (taps.length - 1) >> 1 << 1 })))
    touches.set(m, all)
  }
  return all
}
/** A place's marks, from the middle out: the spot, and each ring round it, mm. */
const markSize = (k: number) => k ? 3.6 + 3.1 * k : 3.6
/** How many places are found, when so many touches are drawn: a place comes in with its first. */
function placesAt (m: Mesh, n: number): number {
  const all = touchesOf(m)
  const last = all[Math.min(all.length, Math.ceil(n)) - 1]
  return !last ? 0 : last.k ? last.at + 1 : last.at + 1 - (Math.ceil(n) - n)
}

const colours = new WeakMap<Mesh, V3[]>()
function coloursOf (m: Mesh): V3[] {
  let c = colours.get(m)
  if (!c) {
    const all = marks(m)
    const middle = middleHeight(all)
    colours.set(m, c = touchesOf(m).map(t => linear(tapColour({ ...t, homing: false }, middle))))
  }
  return c
}

/** Each value once, in order; places a hair apart are one. */
const lines = (values: number[]) => values.sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > 2)
/** Where a place lies among the lines: the one before it and the share of the way to the next, never past the ends. */
function among (at: number[], v: number): [number, number] {
  let i = 0
  while (i < at.length - 2 && v > at[i + 1]) i++
  return [i, Math.min(1, Math.max(0, (v - at[i]) / (at[i + 1] - at[i])))]
}
const soft = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }

/** The plan's place nearest to the last one found: the one the printer goes to next, row by row in either direction. */
function nextOf (m: Mesh): [number, number] | null {
  const open = (m.planned ?? []).filter(([x, y]) => !m.points.some(p => near(p, x, y)))
  const last = m.points[m.points.length - 1]
  const far = ([x, y]: [number, number]) => last ? Math.hypot(x - last.x, y - last.y) : 0
  return open.reduce<[number, number] | null>((best, at) => !best || far(at) < far(best) - 0.5 ? at : best, null)
}

const surfaces = new WeakMap<Mesh, { n: number, surface: Heights | null }>()
/**
 * The heights as a picture over the plate, its edges fading out: it grows around each point as that is found, `n` of them
 * so far. Null while there are too few lines to span one.
 */
export function surfaceOf (m: Mesh, n = m.points.length): Heights | null {
  const step = Math.round(n * 8) / 8
  const known = surfaces.get(m)
  if (known?.n === step) return known.surface
  const places = [...m.points, ...(m.planned ?? []).map(([x, y]) => ({ x, y }))]
  const xs = lines(places.map(p => p.x))
  const ys = lines(places.map(p => p.y))
  let out: Heights | null = null
  if (m.points.length && xs.length > 1 && ys.length > 1) {
    // What each corner of the grid holds: its height, and how far it has come in.
    const grid = ys.map(y => xs.map(x => {
      const i = m.points.findIndex(p => near(p, x, y))
      const come = i < 0 ? 0 : Math.min(1, Math.max(0, step - i))
      return come ? { z: m.points[i].z, come } : null
    }))
    const middle = middleHeight(marks(m))
    const [x0, x1] = [Math.max(0, xs[0] - PAST), Math.min(WIDE, xs[xs.length - 1] + PAST)]
    const [y0, y1] = [Math.max(0, ys[0] - PAST), Math.min(DEEP, ys[ys.length - 1] + PAST)]
    const rgba = new Uint8Array(ACROSS * ROWS * 4)
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < ACROSS; c++) {
        const x = x0 + (x1 - x0) * (c + 0.5) / ACROSS
        const y = y0 + (y1 - y0) * (r + 0.5) / ROWS
        const [i, u] = among(xs, x)
        const [j, v] = among(ys, y)
        // A corner that wasn't measured takes no part.
        let sum = 0
        let weight = 0
        for (const [di, dj, w] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
          const corner = grid[j + dj][i + di]
          if (!corner) continue
          sum += corner.z * w * corner.come
          weight += w * corner.come
        }
        const hex = tapColour({ x, y, z: weight ? sum / weight : middle, homing: false }, middle)
        const edge = soft(Math.min(x - x0, x1 - x, y - y0, y1 - y) / PAST)
        rgba.set([hex >> 16, (hex >> 8) & 255, hex & 255, Math.round(255 * edge * soft(weight * 1.6))], (r * ACROSS + c) * 4)
      }
    }
    out = { across: ACROSS, deep: ROWS, rgba, x0, y0, x1, y1, amount: 0 }
  }
  surfaces.set(m, { n: step, surface: out })
  return out
}

export const mesh: Clip<MeshState, Drawn> = {
  name: 'mesh',
  of: m => m.mesh,
  same: (a, b) => a === b || (!!a && !!b && a.over === b.over && touchesOf(a).length === touchesOf(b).length && !!a.planned === !!b.planned),
  rest: (now, drawn) => now
    ? { n: touchesOf(now).length, seen: 1, map: now.over ? 1 : now.points.length ? GROWING : 0, lit: 1 }
    // Gone: what is there fades as it is, it doesn't run backwards.
    : { n: drawn?.n ?? 0, seen: 0, map: 0, lit: 1 },
  move: (from, to) => {
    if (!to) return { name: 'clear', ms: 700 }
    if (to.over && !from?.over) return { name: 'colour', ms: MAP_MS }
    // A new measurement starts from nothing.
    if (!from || touchesOf(to).length < touchesOf(from).length) return { name: 'start', ms: POINT_IN_MS, from: { n: 0, map: 0 } }
    return { name: 'point', ms: POINT_IN_MS }
  },
  // Drawn again only for as long as a touch is lit.
  loop: (now, ms) => now?.points.length && ms < TIP_MS ? { lit: ms / TIP_MS } : null,
  show: ({ n, seen, map, lit }, look, now, was) => {
    const m = now ?? was
    if (!m || seen <= 0.001) return
    const colour = coloursOf(m)
    // The page's own marks of the same places make way.
    const rings: Ring[] = look.rings.filter(r => !m.points.some(p => near(p, r.x, r.y)) && !m.planned?.some(([x, y]) => near({ x, y }, r.x, r.y)))
    if (!m.over) {
      const next = nextOf(m)
      for (const [x, y] of m.planned ?? []) {
        if (!(next && next[0] === x && next[1] === y) && !m.points.some(p => near(p, x, y))) rings.push({ x, y, size: 5.6, colour: PLAN_INK, amount: 0.85 * seen, fill: 0 })
      }
      if (next) {
        rings.push({ x: next[0], y: next[1], size: 8, colour: NOW_INK, amount: 0.9 * seen, fill: 0 })
      }
    }
    touchesOf(m).forEach((t, i) => {
      const come = Math.min(1, n - i)
      if (come <= 0) return
      // Over, the marks step back behind the surface that was made of them.
      const size = markSize(t.k) * (m.over ? 0.8 : 1)
      rings.push({ x: t.x, y: t.y, size: size * (t.k ? 1 : 0.5 + 0.5 * come), colour: colour[i], amount: (t.counts ? 0.95 : 0.35) * seen * come, fill: t.k ? 0 : 1 })
      if (come < 1) rings.push({ x: t.x, y: t.y, size: size + 15 * come, colour: colour[i], amount: 0.9 * (1 - come) * seen, fill: 0 })
    })
    look.rings = rings
    if (now && (lit < 1 || !m.over)) {
      // The colour comes at once, as the height is reported, and goes softly; what is left is grey, for the place to come.
      const k = m.points.length ? (1 - lit) ** 1.5 : 0
      const ink = colour[colour.length - 1] ?? GREY
      look.tip = { colour: GREY.map((v, i) => v + (ink[i] - v) * Math.min(1, k * 4)) as V3, amount: (m.over ? 0 : 0.35) + (m.over ? 1 : 0.65) * k, spread: k > 0 ? lit : 0 }
    }
    const surface = map > 0.001 ? surfaceOf(m, placesAt(m, n)) : null
    if (surface) look.heights = { ...surface, amount: 0.62 * map * seen }
  },
  word: now => !now ? 'none' : now.over ? 'over' : 'measuring',
  say: (now, was) => {
    if (now && !now.over) return !was || was.over ? 'Measuring the plate, touch by touch.' : ''
    if (now) return was?.over ? '' : 'The plate has been measured.'
    return was && !was.over ? 'Measuring the plate has stopped.' : ''
  }
}
