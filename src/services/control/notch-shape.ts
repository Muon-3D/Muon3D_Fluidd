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

/** Does the straight path a-b enter the outline, or come within `pad` mm of its edge? */
export function pathNearOutline (a: XY, b: XY, outline: Outline, pad: number): boolean {
  if (nearOutline(a, outline, pad) || nearOutline(b, outline, pad)) return true
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const c = outline[i]
    const d = outline[j]
    if (segmentsIntersect(a, b, c, d)) return true
    if (pad > 0 && (distToSegment(c, a, b) <= pad || distToSegment(d, a, b) <= pad)) return true
  }
  return false
}

/** An SVG path (`M x y L ... Z`) for an outline, each point mapped by `project` (null when off-screen gives ''). */
export function outlinePath (outline: Outline, project: (x: number, y: number) => { x: number, y: number } | null): string {
  const pts = outline.map(p => project(p[0], p[1]))
  if (pts.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return ''
  return `M${(pts as Array<{ x: number, y: number }>).map(p => `${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`).join('L')}Z`
}

/** Distance from a point to the outline's edges (0 on an edge). */
function edgeDistance (p: XY, outline: Outline): number {
  let d = Infinity
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) d = Math.min(d, distToSegment(p, outline[i], outline[j]))
  return d
}

/** Signed distance to the closed shape: negative inside, 0 on an edge or vertex, positive outside. */
export function signedDistance (p: XY, outline: Outline): number {
  const d = edgeDistance(p, outline)
  return d <= 1e-9 ? 0 : pointInOutline(p, outline) ? -d : d
}

/** Sampling step along a path, mm. Distances change by at most this per step, so a touch cannot slip between samples by more than it. */
const STEP_MM = 0.05

/** A head inside the shape may take a way out whose length inside is at most this many times its depth (distance to the nearest edge). */
const OUT_FACTOR = 2

/** Band around an edge, mm, in which a head counts as touching it (inside or on it), whichever side float error puts it. */
const EPS = 1e-6

/** While within the margin, the signed distance must rise by more than this at every sample: no sliding along an edge. */
const MIN_GAIN = 1e-5

/**
 * Is the straight move a-b only a way AWAY from the outline, for a head that starts inside it, on its edge or within
 * `pad` mm of it? A closed-set test (touching, running along an edge and passing a vertex all count), deliberately not
 * ray casting or edge-crossing counts, which let a move run across the whole shape:
 * - the end must be clear of the outline by more than `pad`;
 * - a head inside or on the edge (signed distance at or below EPS) gets a short way out only: it must be past EPS
 *   within OUT_FACTOR times its depth (plus one step); the band around the edge counts as still inside, so running
 *   along an edge never gets out;
 * - once out, EVERY later sample must be beyond EPS (never back to the edge, never sinking), and while still within
 *   the margin the signed distance must rise by more than MIN_GAIN per sample (strictly moving away); beyond the
 *   margin it must not come back down.
 */
export function leavesOutline (a: XY, b: XY, outline: Outline, pad: number): boolean {
  if (signedDistance(b, outline) <= pad) return false
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  const start = signedDistance(a, outline)
  const n = Math.max(1, Math.ceil(length / STEP_MM))
  let prev = start
  let inside = start <= EPS
  for (let k = 1; k <= n; k++) {
    const t = k / n
    const v = signedDistance([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], outline)
    if (inside) {
      if (v <= EPS) { prev = v; continue }
      // Out of the shape and its edge band: it must have been a short way.
      if (length * t > Math.max(0, -start) * OUT_FACTOR + STEP_MM + 1e-9) return false
      inside = false
      prev = v
      continue
    }
    if (v <= EPS) return false
    if (prev <= pad ? v < prev + MIN_GAIN : v < prev - EPS) return false
    prev = v
  }
  return !inside
}
