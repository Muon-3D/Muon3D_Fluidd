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

/** Float tolerance, mm, on distances and depths along a path (the geometry itself is exact). */
const DELTA = 1e-9

/** Travel, mm, a path may spend at its start's own level before it must be moving away (a grazing exit angle: DELTA / sin(angle)). */
const LEVEL_TRAVEL = 1e-6

/** Signed distance to the closed shape: negative (minus the depth) inside, 0 on an edge, positive outside. */
function signedAt (p: XY, outline: Outline): number {
  return pointInOutline(p, outline) ? -depthIn(p, outline) : distanceToShape(p, outline)
}

type Quad = { lo: number, hi: number, A: number, B: number, C: number }

/**
 * Each edge's squared distance to the moving point a + t(b - a) is piecewise quadratic in t (the end discs and the
 * middle strip). These are those pieces over [0, tMax], with the t at which the regime changes.
 */
function quadPieces (a: XY, b: XY, c: XY, d: XY, tMax: number): Quad[] {
  const vx = b[0] - a[0]
  const vy = b[1] - a[1]
  const ex = d[0] - c[0]
  const ey = d[1] - c[1]
  const len = Math.hypot(ex, ey)
  const cuts = [0, tMax]
  let x0 = 0
  let xv = 0
  let y0 = 0
  let yv = 0
  if (len > 0) {
    const ux = ex / len
    const uy = ey / len
    x0 = (a[0] - c[0]) * ux + (a[1] - c[1]) * uy
    xv = vx * ux + vy * uy
    y0 = -(a[0] - c[0]) * uy + (a[1] - c[1]) * ux
    yv = -vx * uy + vy * ux
    if (xv !== 0) for (const edge of [0, len]) { const t = (edge - x0) / xv; if (t > 0 && t < tMax) cuts.push(t) }
  }
  cuts.sort((p, q) => p - q)
  const out: Quad[] = []
  for (let k = 1; k < cuts.length; k++) {
    const lo = cuts[k - 1]
    const hi = cuts[k]
    if (hi <= lo) continue
    const mid = (lo + hi) / 2
    const x = x0 + xv * mid
    if (len > 0 && x >= 0 && x <= len) out.push({ lo, hi, A: yv * yv, B: 2 * y0 * yv, C: y0 * y0 })
    else {
      const e = len > 0 && x > len ? d : c
      const wx = a[0] - e[0]
      const wy = a[1] - e[1]
      out.push({ lo, hi, A: vx * vx + vy * vy, B: 2 * (vx * wx + vy * wy), C: wx * wx + wy * wy })
    }
  }
  return out
}

/**
 * The t in [0, tMax] where the shape's distance along the path can change direction: where a piece's squared distance
 * is least, where two edges are equally near (the nearest edge changes) and where the regime changes. Between two
 * consecutive such times the distance is monotone, so its values at these times say whether it is non-decreasing.
 */
function criticalTimes (a: XY, b: XY, outline: Outline, tMax: number): number[] {
  const pieces: Quad[] = []
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) pieces.push(...quadPieces(a, b, outline[j], outline[i], tMax))
  const ts = new Set<number>([0, tMax])
  for (const p of pieces) {
    ts.add(p.lo)
    ts.add(p.hi)
    if (p.A > 0) { const t = -p.B / (2 * p.A); if (t > p.lo && t < p.hi) ts.add(t) }
  }
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const lo = Math.max(pieces[i].lo, pieces[j].lo)
      const hi = Math.min(pieces[i].hi, pieces[j].hi)
      if (hi <= lo) continue
      const A = pieces[i].A - pieces[j].A
      const B = pieces[i].B - pieces[j].B
      const C = pieces[i].C - pieces[j].C
      const roots: number[] = []
      if (Math.abs(A) < 1e-18) { if (B !== 0) roots.push(-C / B) } else {
        const disc = B * B - 4 * A * C
        if (disc >= 0) { const sq = Math.sqrt(disc); roots.push((-B - sq) / (2 * A), (-B + sq) / (2 * A)) }
      }
      for (const t of roots) if (t > lo && t < hi) ts.add(t)
    }
  }
  return [...ts].sort((p, q) => p - q)
}

/**
 * Is the straight move a-b only a way AWAY from the outline, for a head that starts inside it, on its edge or within
 * `pad` mm of it? Exact closed-set geometry (touchSet, capsule intervals, critical times; no sampling).
 *
 * THE INVARIANT, for every start whose distance to the shape is <= pad (signed: negative inside):
 *  1. the end is farther than `pad` from the shape;
 *  2. the touch set at radius `pad` (inside the shape, or within `pad` of an edge) is ONE interval [0, t_exit] that
 *     starts at the start: after t_exit the path stays beyond `pad`, it can never skim back into the margin;
 *  3. along [0, t_exit] the signed distance is non-decreasing (checked exactly at every time it can change
 *     direction): never deeper than the start, never nearer, and no dip after a rise;
 *  4. it moves strictly away: it spends at most LEVEL_TRAVEL of travel at its start's own level, so it cannot slide
 *     along an edge or hold a distance.
 */
export function leavesOutline (a: XY, b: XY, outline: Outline, pad: number): boolean {
  if (distanceToShape(b, outline) <= pad) return false
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  const single = (set: Interval[]) => set.length === 1 && set[0][0] <= 1e-12
  // 2. one touch interval from the start, ending before the path does.
  const touch = touchSet(a, b, outline, pad)
  if (!single(touch) || touch[0][1] >= 1) return false
  const tExit = touch[0][1]
  // 3. the signed distance never decreases between the times it can change direction.
  const at = (t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  let prev = signedAt(a, outline)
  for (const t of criticalTimes(a, b, outline, tExit)) {
    const v = signedAt(at(t), outline)
    if (v < prev - DELTA) return false
    prev = Math.max(prev, v)
  }
  // 4. strictly away: the stretch at the start's own level is short.
  const s0 = signedAt(a, outline)
  const level = s0 < -DELTA ? deeperThan(a, b, outline, -s0 - DELTA) : touchSet(a, b, outline, Math.max(s0, 0) + DELTA)
  return single(level) && length * level[0][1] <= LEVEL_TRAVEL
}
