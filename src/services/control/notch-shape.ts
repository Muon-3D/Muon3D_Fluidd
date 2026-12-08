/**
 * Point-in-shape tests for the M1's real keep-out outlines (m1-keep-out.ts,
 * generated from the slicer): a rounded notch and a curved outcrop, not a
 * rectangle. Pure maths in the printer's X/Y millimetres.
 */
import { M1_CUTTER_OUTLINE, M1_NOTCH_OUTLINE } from './m1-keep-out'

export type XY = readonly [number, number]

/** A closed outline, each edge running from a point to the next and the last back to the first. */
export type Outline = ReadonlyArray<XY>

/** The slicer's notch (Z 0..6): kept out of below the traverse height, as the printer's own region is. */
export const M1_KEEP_OUT_SHAPES: ReadonlyArray<Outline> = [M1_NOTCH_OUTLINE]

/** The slicer's outcrop beside it (full height, D-277/Q20): never entered at any Z, and paths are routed around it. */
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

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

/**
 * The corners of an outline's bounding box, grown by `pad` + 0.5 mm, that lie inside `bounds`: the places a path can
 * turn to go round it.
 */
function turnPoints (outlines: ReadonlyArray<Outline>, pad: number, bounds: { min: XY, max: XY }): XY[] {
  const out: XY[] = []
  for (const o of outlines) {
    const g = pad + 0.5
    const x0 = Math.min(...o.map(p => p[0])) - g
    const x1 = Math.max(...o.map(p => p[0])) + g
    const y0 = Math.min(...o.map(p => p[1])) - g
    const y1 = Math.max(...o.map(p => p[1])) + g
    for (const p of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[]) {
      if (p[0] >= bounds.min[0] && p[0] <= bounds.max[0] && p[1] >= bounds.min[1] && p[1] <= bounds.max[1]) out.push(p)
    }
  }
  return out
}

/**
 * The shortest way from a to b that stays `pad` mm clear of every outline, as the points to pass through between
 * them (one or two corners of the outline's grown bounding box); [] when the straight path is already clear, and
 * null when no way round exists inside `bounds`.
 */
export function routeAround (a: XY, b: XY, outlines: ReadonlyArray<Outline>, pad: number, bounds: { min: XY, max: XY }): XY[] | null {
  return routesAround(a, b, outlines, pad, bounds)[0] ?? null
}

/** Every way round `routeAround` knows, shortest first (the caller may find the shortest crosses something else). */
export function routesAround (a: XY, b: XY, outlines: ReadonlyArray<Outline>, pad: number, bounds: { min: XY, max: XY }): XY[][] {
  const clear = (p: XY, q: XY) => !outlines.some(o => pathNearOutline(p, q, o, pad))
  if (clear(a, b)) return [[]]
  const turns = turnPoints(outlines, pad, bounds)
  const found: Array<{ via: XY[], len: number }> = []
  const consider = (via: XY[]) => {
    const pts = [a, ...via, b]
    let len = 0
    for (let i = 1; i < pts.length; i++) {
      if (!clear(pts[i - 1], pts[i])) return
      len += dist(pts[i - 1], pts[i])
    }
    found.push({ via, len })
  }
  for (const t of turns) consider([t])
  for (const t of turns) for (const u of turns) if (t !== u) consider([t, u])
  return found.sort((x, y) => x.len - y.len).map(f => f.via)
}
