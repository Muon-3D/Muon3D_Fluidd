/**
 * Point-in-shape tests for the M1's real keep-out outlines (m1-keep-out.ts,
 * generated from the slicer): a rounded notch and a curved outcrop, not a
 * rectangle. Pure maths in the printer's X/Y millimetres.
 */
import { M1_CUTTER_OUTLINE, M1_NOTCH_OUTLINE, M1_NOTCH_Z_MAX } from './m1-keep-out'

export type XY = readonly [number, number]

/** A closed outline, each edge running from a point to the next and the last back to the first. */
export type Outline = ReadonlyArray<XY>

/** The slicer's notch Z ceiling, mm (its Z range 0..6, vendored with the outline). */
export const M1_NOTCH_Z = M1_NOTCH_Z_MAX

/** The slicer's notch (Z 0..6): kept out of below the traverse height, as the printer's own region is. */
export const M1_KEEP_OUT_SHAPES: ReadonlyArray<Outline> = [M1_NOTCH_OUTLINE]

/** The slicer's outcrop beside it (full height, D-277/Q20): never entered or crossed at any Z (on the M1 Z moves the plate, not the head, so Z gives the cutter arm no clearance from its stud). */
export const M1_FULL_HEIGHT_SHAPES: ReadonlyArray<Outline> = [M1_CUTTER_OUTLINE]

/** Is the point inside the outline (even-odd rule; a point on the edge counts as inside)? */
export function pointInOutline (p: XY, outline: Outline): boolean {
  let inside = false
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i]
    const b = outline[j]
    if (distToSegment(p, a, b) === 0) return true
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

/** Distance from a point to the segment a-b. */
export function distToSegment (p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

/** Do the segments a-b and c-d cross or touch? */
export function segmentsIntersect (a: XY, b: XY, c: XY, d: XY): boolean {
  const d1 = cross(c, d, a)
  const d2 = cross(c, d, b)
  const d3 = cross(a, b, c)
  const d4 = cross(a, b, d)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** Is the point inside the outline or within `pad` mm of its edge? */
export function nearOutline (p: XY, outline: Outline, pad: number): boolean {
  if (pointInOutline(p, outline)) return true
  if (!(pad > 0)) return false
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    if (distToSegment(p, outline[i], outline[j]) <= pad) return true
  }
  return false
}

/** Does the straight path a-b enter the outline, or come within `pad` mm of its edge? (Exact: see segmentOutlineDistance.) */
export function pathNearOutline (a: XY, b: XY, outline: Outline, pad: number): boolean {
  if (pointInOutline(a, outline) || pointInOutline(b, outline)) return true
  return segmentOutlineDistance(a, b, outline) <= pad
}

/** An SVG path (`M x y L ... Z`) for an outline, each point mapped by `project` (null when off-screen gives ''). */
export function outlinePath (outline: Outline, project: (x: number, y: number) => { x: number, y: number } | null): string {
  const pts = outline.map(p => project(p[0], p[1]))
  if (pts.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return ''
  return `M${(pts as Array<{ x: number, y: number }>).map(p => `${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`).join('L')}Z`
}

/** Distance between the segments a-b and c-d: 0 when they cross or touch, else the least endpoint-to-segment distance (exact). */
function segmentToSegment (a: XY, b: XY, c: XY, d: XY): number {
  if (segmentsIntersect(a, b, c, d)) return 0
  return Math.min(distToSegment(a, c, d), distToSegment(b, c, d), distToSegment(c, a, b), distToSegment(d, a, b))
}

/**
 * The least distance from the straight path a-b to the outline's EDGES, exactly (0 when the path crosses or touches an
 * edge). A path wholly inside the outline never meets an edge: callers that care test an end with pointInOutline.
 */
export function segmentOutlineDistance (a: XY, b: XY, outline: Outline): number {
  let d = Infinity
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) d = Math.min(d, segmentToSegment(a, b, outline[i], outline[j]))
  return d
}

/** Distance from a point to the closed shape: 0 inside or on an edge, else the distance to the nearest edge. */
export function distanceToShape (p: XY, outline: Outline): number {
  if (pointInOutline(p, outline)) return 0
  return segmentOutlineDistance(p, p, outline)
}

/** Depth of a point inside the shape: its distance to the nearest edge (0 outside). */
function depthIn (p: XY, outline: Outline): number {
  return pointInOutline(p, outline) ? segmentOutlineDistance(p, p, outline) : 0
}

type Interval = [number, number]

/** The t in [0, 1] with |a + t(b - a) - c| <= r, as an interval or null. */
function discHit (a: XY, b: XY, c: XY, r: number): Interval | null {
  const vx = b[0] - a[0]
  const vy = b[1] - a[1]
  const wx = a[0] - c[0]
  const wy = a[1] - c[1]
  const qa = vx * vx + vy * vy
  const qb = 2 * (vx * wx + vy * wy)
  const qc = wx * wx + wy * wy - r * r
  if (qa === 0) return qc <= 0 ? [0, 1] : null
  const disc = qb * qb - 4 * qa * qc
  if (disc < 0) return null
  const sq = Math.sqrt(disc)
  return [(-qb - sq) / (2 * qa), (-qb + sq) / (2 * qa)]
}

/** The t with lo <= k0 + t*k1 <= hi, as an interval, null when empty, or everything when the path is parallel and inside. */
function slab (k0: number, k1: number, lo: number, hi: number): Interval | null {
  if (k1 === 0) return k0 >= lo && k0 <= hi ? [-Infinity, Infinity] : null
  const t0 = (lo - k0) / k1
  const t1 = (hi - k0) / k1
  return [Math.min(t0, t1), Math.max(t0, t1)]
}

/**
 * The t in [0, 1] at which the path a-b is within `r` of the edge c-d, exactly. A capsule is convex, so the set is one
 * interval: the hull of the path's overlaps with the edge's rectangle and the two end discs.
 */
function capsuleHit (a: XY, b: XY, c: XY, d: XY, r: number): Interval | null {
  const ex = d[0] - c[0]
  const ey = d[1] - c[1]
  const len = Math.hypot(ex, ey)
  const parts: Interval[] = []
  const add = (iv: Interval | null) => { if (iv && iv[0] <= iv[1]) parts.push(iv) }
  add(discHit(a, b, c, r))
  add(discHit(a, b, d, r))
  if (len > 0) {
    const ux = ex / len
    const uy = ey / len
    // The path in the edge's frame: x along the edge from c, y across it.
    const x0 = (a[0] - c[0]) * ux + (a[1] - c[1]) * uy
    const y0 = -(a[0] - c[0]) * uy + (a[1] - c[1]) * ux
    const x1 = (b[0] - c[0]) * ux + (b[1] - c[1]) * uy
    const y1 = -(b[0] - c[0]) * uy + (b[1] - c[1]) * ux
    const sx = slab(x0, x1 - x0, 0, len)
    const sy = slab(y0, y1 - y0, -r, r)
    if (sx && sy) add([Math.max(sx[0], sy[0]), Math.min(sx[1], sy[1])])
  }
  if (!parts.length) return null
  const lo = Math.max(0, Math.min(...parts.map(p => p[0])))
  const hi = Math.min(1, Math.max(...parts.map(p => p[1])))
  return lo <= hi ? [lo, hi] : null
}

/** The capsule union for radius `r` and the stretches between its pieces, each tagged with whether it lies inside the shape. */
function capsuleGaps (a: XY, b: XY, outline: Outline, r: number): { merged: Interval[], gaps: Array<{ iv: Interval, inside: boolean }> } {
  const hits: Interval[] = []
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const iv = capsuleHit(a, b, outline[j], outline[i], r)
    if (iv) hits.push(iv)
  }
  hits.sort((x, y) => x[0] - y[0])
  const merged: Interval[] = []
  for (const h of hits) {
    const last = merged[merged.length - 1]
    if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1])
    else merged.push([h[0], h[1]])
  }
  // Between the capsules no edge is within r, so a stretch is wholly inside or wholly outside: test its middle.
  const at = (t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const gaps: Array<{ iv: Interval, inside: boolean }> = []
  let from = 0
  const gap = (lo: number, hi: number) => gaps.push({ iv: [lo, hi], inside: pointInOutline(at((lo + hi) / 2), outline) })
  for (const m of merged) {
    if (m[0] > from) gap(from, m[0])
    from = Math.max(from, m[1])
  }
  if (from < 1) gap(from, 1)
  return { merged, gaps }
}

/**
 * The exact set of t in [0, 1] at which the path a-b is inside the closed shape or within `r` of its edge, as sorted
 * disjoint intervals: the union of every edge's capsule interval, plus the stretches between them that lie inside.
 */
export function touchSet (a: XY, b: XY, outline: Outline, r: number): Interval[] {
  const { merged, gaps } = capsuleGaps(a, b, outline, r)
  const all: Interval[] = [...merged, ...gaps.filter(g => g.inside).map(g => g.iv)]
  all.sort((x, y) => x[0] - y[0])
  const set: Interval[] = []
  for (const iv of all) {
    const last = set[set.length - 1]
    if (last && iv[0] <= last[1] + 1e-12) last[1] = Math.max(last[1], iv[1])
    else set.push([iv[0], iv[1]])
  }
  return set
}

/**
 * The stretches of the path that lie inside the shape AND farther than `depth` from every edge: the part of the
 * path deeper than `depth`. Exact, like touchSet.
 */
export function deeperThan (a: XY, b: XY, outline: Outline, depth: number): Interval[] {
  return capsuleGaps(a, b, outline, depth).gaps.filter(g => g.inside).map(g => g.iv)
}

/** A head inside the shape may take a way out whose length inside is at most this many times its depth (distance to the nearest edge). */
const OUT_FACTOR = 2

/** Band around an edge, mm, in which a head counts as touching it (inside or on it), whichever side float error puts it. */
const EPS = 1e-6

/** Tolerance, mm, on "never deeper than the start": float error only. */
const DEPTH_TOL = 1e-9

/** The distance from the shape must rise by this much (mm) within SLACK of travel: moving strictly away, not sliding along. */
const GAIN = 1e-4

/**
 * Travel, mm, a head may spend within GAIN of the shape while it starts moving away (a grazing exit angle). It is
 * travel along the edge's own band only: the depth rule below forbids going deeper than the start at all, so this
 * slack can never cut into the shape.
 */
const SLACK = 0.5

/**
 * Is the straight move a-b only a way AWAY from the outline, for a head that starts inside it, on its edge or within
 * `pad` mm of it? Exact closed-set geometry (no sampling): touching, running along an edge and passing a vertex all
 * count, so nothing can slip between samples.
 * - The end must be farther than `pad` from the shape.
 * - A head outside the shape (g0 = its distance, above EPS): the path must never come nearer than g0 (exact least
 *   distance from the path to the edges), and the set of the path within g0 + GAIN of the shape must be one stretch
 *   from the start, no longer than SLACK: the distance rises at once, it does not slide along an edge.
 * - A head inside the shape or in its EPS band (depth h, 0 on the edge): the path may NEVER be deeper than h (exact:
 *   no stretch of it inside and farther than h + DEPTH_TOL from every edge), so a head on the edge gets no travel
 *   inside the shape at all and a deeper one never goes deeper. The set of the path within EPS + GAIN of the shape (or
 *   inside it) must also be one stretch from the start (no re-entry), no longer than OUT_FACTOR times h plus SLACK;
 *   after it the path stays farther than EPS + GAIN from the shape.
 */
export function leavesOutline (a: XY, b: XY, outline: Outline, pad: number): boolean {
  if (distanceToShape(b, outline) <= pad) return false
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  const g0 = distanceToShape(a, outline)
  const outside = g0 > EPS
  const base = outside ? g0 : EPS
  if (outside && segmentOutlineDistance(a, b, outline) < g0 - 1e-9) return false
  const h = outside ? 0 : depthIn(a, outline)
  if (!outside && deeperThan(a, b, outline, h + DEPTH_TOL).length > 0) return false
  const set = touchSet(a, b, outline, base + GAIN)
  if (set.length !== 1 || set[0][0] > 1e-12) return false
  const allowed = SLACK + (outside ? 0 : OUT_FACTOR * h)
  return set[0][1] < 1 && length * set[0][1] <= allowed
}
