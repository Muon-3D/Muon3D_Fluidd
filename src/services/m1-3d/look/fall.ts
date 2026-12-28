import { at, GLASS, glassAt, id, LETS_GO, move, pulled, PULLED, TABLE, times, type Mat, type V3 } from './rig'

/**
 * A print that comes off its plate falls as a body: under gravity, turning about its own middle, touching the table with its
 * own edges, until it lies. It is worked out once, when it lets go, from the lines it is made of; the same print always falls
 * the same way. Seen a little slowed, since a hand's breadth is fallen before one has looked.
 */
export interface Body {
  /** What can touch the table: the outermost points, millimetres in the glass's own place (x, down from the glass, z). */
  points: V3[];
  middle: V3;
  /** What turns it: the inverse of its inertia for each unit of its weight. */
  turns: number[];
}
/** Every pose of it, one after another, and how many there are. */
export interface Track { poses: Float32Array, count: number }

const GRAVITY = 9810
const STEP = 1 / 1200
/** One pose is kept of so many steps; and time passes by so much slower. */
const EVERY = 5
const SLOWED = 0.6
/** It lies by then, ms as they are seen. */
export const FALL_MS = 1500
const BOUNCE = 0.15
const RUBS = 0.5
/** Round it, so many directions are looked in for its outermost points, at so many heights. */
const ROUND = 16
const BANDS = 4
const MOST = 40_000

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const plus = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
/** Three by three, row by row. */
const by = (m: number[], v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
const back = (m: number[], v: V3): V3 => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]]
function inverse (m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m
  const [A, B, C] = [e * i - f * h, f * g - d * i, d * h - e * g]
  const k = 1 / (a * A + b * B + c * C)
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v * k)
}

/** The body made of the first `count` of these lines (six numbers each, printer millimetres), or of these stretches of them. */
export function bodyOf (sets: Array<{ lines: Float32Array, count: number, runs?: readonly number[] }>): Body | null {
  const total = sets.reduce((n, s) => n + (s.runs ? s.runs.reduce((a, v, i) => i % 2 ? a + v : a - v, 0) : s.count), 0)
  if (!total) return null
  const skip = Math.max(1, Math.ceil(total / MOST))
  let high = 0
  /** One line in `skip` of each stretch, and always its first. */
  const each = (f: (lines: Float32Array, i: number) => void) => {
    for (const { lines, count, runs = [0, count] } of sets) for (let k = 0; k < runs.length; k += 2) for (let i = runs[k]; i < runs[k + 1]; i += skip) f(lines, i)
  }
  each((lines, i) => { high = Math.max(high, lines[i * 6 + 5]) })
  const reach = new Float64Array((BANDS + 2) * ROUND).fill(-Infinity)
  const found: Array<V3 | undefined> = []
  const ways = Array.from({ length: ROUND }, (_, k) => [Math.cos(k / ROUND * Math.PI * 2), Math.sin(k / ROUND * Math.PI * 2)])
  let weight = 0
  const m = [0, 0, 0]
  const s = [0, 0, 0, 0, 0, 0]
  const layer = Math.min(0.4, high / 4)
  each((lines, i) => {
    const o = i * 6
    const [ax, az, bx, bz, h] = [lines[o] - GLASS.x, lines[o + 1] - GLASS.z, lines[o + 3] - GLASS.x, lines[o + 4] - GLASS.z, lines[o + 5]]
    const l = Math.hypot(bx - ax, bz - az) + 1e-3
    const [x, y, z] = [(ax + bx) / 2, -h, (az + bz) / 2]
    weight += l
    m[0] += l * x
    m[1] += l * y
    m[2] += l * z
    s[0] += l * x * x
    s[1] += l * y * y
    s[2] += l * z * z
    s[3] += l * x * y
    s[4] += l * y * z
    s[5] += l * x * z
    // The first layer stands on the glass; the last is the top; between them so many bands.
    for (const band of [h <= layer ? 0 : h >= high - layer ? BANDS + 1 : -1, 1 + Math.min(BANDS - 1, Math.floor(h / high * BANDS))]) {
      if (band < 0) continue
      for (let k = 0; k < ROUND; k++) {
        const at = band * ROUND + k
        const far = bx * ways[k][0] + bz * ways[k][1]
        if (far <= reach[at]) continue
        reach[at] = far
        found[at] = [bx, band === 0 ? 0 : -h, bz]
      }
    }
  })
  const middle = m.map(v => v / weight) as V3
  const [xx, yy, zz, xy, yz, xz] = [s[0] / weight - middle[0] ** 2, s[1] / weight - middle[1] ** 2, s[2] / weight - middle[2] ** 2, s[3] / weight - middle[0] * middle[1], s[4] / weight - middle[1] * middle[2], s[5] / weight - middle[0] * middle[2]]
  // A single line has no width to turn: a few millimetres are the least.
  const least = 6
  const points = new Map(found.filter((p): p is V3 => !!p).map(p => [p.map(v => v.toFixed(1)).join(), p]))
  return { points: [...points.values()], middle, turns: inverse([yy + zz + least, -xy, -xz, -xy, xx + zz + least, -yz, -xz, -yz, xx + yy + least]) }
}

/** Where the glass's underside is when the print lets go of it. */
const START = times(glassAt(id(), LETS_GO, true), move(0, -GLASS.t, 0))
interface Plane { n: V3, d: number, rubs: number, /** What touches it is between these heights. */ above: (ms: number) => number, below: number }
/** The table; the machine's own side, the edge of its base; and the glass, for as long as it isn't pulled out from under it. */
const PLANES: Plane[] = (() => {
  const n: V3 = [-START[4], -START[5], -START[6]]
  const low = Math.min(...[-1, 1].map(k => at(START, [0, 0, k * GLASS.z])[1]))
  return [
    { n: [0, 1, 0], d: TABLE + 0.2, rubs: RUBS, above: () => -Infinity, below: Infinity },
    { n: [Math.SQRT1_2, 0, Math.SQRT1_2], d: 91, rubs: 0.2, above: () => -Infinity, below: -104 },
    { n, d: dot(n, [START[12], START[13], START[14]]), rubs: 0.2, above: ms => low + PULLED[1] * pulled(ms), below: Infinity }
  ]
})()

/** The whole fall of it. */
export function fallOf (body: Body): Track {
  let turn = [START[0], START[4], START[8], START[1], START[5], START[9], START[2], START[6], START[10]]
  let p = at(START, body.middle)
  let v: V3 = [0, 0, 0]
  let w: V3 = [0, 0, 0]
  const arms = body.points.map(q => plus(q, body.middle, -1))
  const spun = (r: V3): V3 => by(turn, by(body.turns, back(turn, r)))
  const steps = Math.ceil(FALL_MS / 1000 * SLOWED / STEP)
  const poses = new Float32Array((Math.floor(steps / EVERY) + 2) * 16)
  let count = 0
  const keep = () => {
    const o = plus(p, by(turn, body.middle), -1)
    poses.set([turn[0], turn[3], turn[6], 0, turn[1], turn[4], turn[7], 0, turn[2], turn[5], turn[8], 0, ...o, 1], count++ * 16)
  }
  keep()
  let calm = 0
  for (let i = 1; i <= steps && calm < 90; i++) {
    const time = i * STEP
    v[1] -= GRAVITY * STEP
    // Everything that touches something now.
    const met: Array<{ r: V3, n: V3, rubs: number, k: number, aim: number, push: number, drag: V3 }> = []
    const deep = PLANES.map(() => 0)
    const above = PLANES.map(p => p.above(time / SLOWED * 1000))
    for (const arm of arms) {
      const r = by(turn, arm)
      const q = plus(p, r)
      PLANES.forEach(({ n, d, rubs, below }, j) => {
        const into = d - dot(n, q)
        if (into <= 0 || into > 12 || q[1] < above[j] || q[1] > below) return
        deep[j] = Math.max(deep[j], into)
        const speed = dot(plus(v, cross(w, r)), n)
        met.push({ r, n, rubs, k: 1 + dot(n, cross(spun(cross(r, n)), r)), aim: speed < -160 ? -BOUNCE * speed : 0, push: 0, drag: [0, 0, 0] })
      })
    }
    for (let pass = 0; pass < 8; pass++) {
      for (const c of met) {
        const give = (by: V3) => {
          v = plus(v, by)
          w = plus(w, spun(cross(c.r, by)))
        }
        const push = Math.max(0, c.push + (c.aim - dot(plus(v, cross(w, c.r)), c.n)) / c.k)
        const more = push - c.push
        c.push = push
        give(plus([0, 0, 0], c.n, more))
        // It rubs where it slides, at most by a share of how hard it is pressed.
        const u = plus(v, cross(w, c.r))
        const slide = plus(u, c.n, -dot(u, c.n))
        const fast = Math.hypot(...slide)
        if (fast < 1e-6) continue
        const t = plus([0, 0, 0], slide, 1 / fast)
        const before = c.drag
        let drag = plus(before, t, -fast / (1 + dot(t, cross(spun(cross(c.r, t)), c.r))))
        const most = c.rubs * c.push
        const has = Math.hypot(...drag)
        if (has > most) drag = plus([0, 0, 0], drag, most / has)
        c.drag = drag
        give(plus(drag, before, -1))
      }
    }
    if (met.length) {
      // What rolls or rocks comes to rest, the sooner the longer it takes.
      const hold = 1 - STEP * (9 + 60 * Math.max(0, time - 0.45))
      w = plus([0, 0, 0], w, hold)
      v = [v[0] * hold, v[1], v[2] * hold]
    }
    PLANES.forEach(({ n }, j) => { if (deep[j] > 0.05) p = plus(p, n, (deep[j] - 0.05) * 0.25) })
    p = plus(p, v, STEP)
    const a = Math.hypot(...w) * STEP
    if (a > 1e-9) {
      const x = plus([0, 0, 0], w, STEP / a)
      const [c, s] = [Math.cos(a), Math.sin(a)]
      const cols = [0, 1, 2].map(k => {
        const e: V3 = [turn[k], turn[3 + k], turn[6 + k]]
        return plus(plus(plus([0, 0, 0], e, c), cross(x, e), s), x, dot(x, e) * (1 - c))
      })
      // Kept square and true.
      const one = plus([0, 0, 0], cols[0], 1 / Math.hypot(...cols[0]))
      const flat = plus(cols[1], one, -dot(cols[1], one))
      const two = plus([0, 0, 0], flat, 1 / Math.hypot(...flat))
      const three = cross(one, two)
      turn = [one[0], two[0], three[0], one[1], two[1], three[1], one[2], two[2], three[2]]
    }
    calm = met.length > 2 && Math.hypot(...v) < 12 && Math.hypot(...w) < 0.25 ? calm + 1 : 0
    if (i % EVERY === 0) keep()
  }
  return { poses, count }
}

/** Where it is so many ms after it has let go: what the glass's underside would have to be for the print to be there. */
export function poseAt ({ poses, count }: Track, ms: number): Mat {
  const f = Math.min(count - 1, Math.max(0, ms / 1000 * SLOWED / STEP / EVERY))
  const [i, j, k] = [Math.floor(f), Math.ceil(f), f % 1]
  return Float32Array.from({ length: 16 }, (_, n) => poses[i * 16 + n] + (poses[j * 16 + n] - poses[i * 16 + n]) * k)
}
