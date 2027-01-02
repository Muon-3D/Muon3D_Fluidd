import { describe, expect, it } from 'vitest'
import { M1_CUTTER_OUTLINE, M1_NOTCH_OUTLINE, M1_KEEP_OUT_SOURCE } from '../m1-keep-out'
import { distToSegment, M1_FULL_HEIGHT_SHAPES, M1_KEEP_OUT_SHAPES, M1_NOTCH_Z, leavesOutline, nearOutline, outlinePath, pathNearOutline, pointInOutline, segmentOutlineDistance, segmentsIntersect, touchSet, type Outline } from '../notch-shape'
import { createHash } from 'node:crypto'
import { planMove, planXYMove, readNoGo, zNudgeRefusal, type Limits, type NoGoConfig } from '../safe-move'

const SQUARE: Outline = [[0, 0], [10, 0], [10, 10], [0, 10]]
// An L: the square's top-right quarter is missing, so a rectangle test would call it inside.
const L: Outline = [[0, 0], [10, 0], [10, 5], [5, 5], [5, 10], [0, 10]]

describe('the vendored slicer outlines', () => {
  it('are pinned: any change to the points is a deliberate regeneration (scripts/sync-m1-keep-out.mjs)', () => {
    const hash = createHash('sha256').update(JSON.stringify([M1_NOTCH_OUTLINE, M1_CUTTER_OUTLINE])).digest('hex')
    expect(hash).toBe('42f2914da59b183aa0bafb2a772ec958ba9bb589d4e2b27c9febb8a430db97e8')
  })

  it('came from a pinned slicer commit', () => {
    expect(M1_KEEP_OUT_SOURCE).toMatch(/^[0-9a-f]{40}$/)
  })

  it('has the rounded notch at x 80.5-119.5, y 0-27.084 on the front edge', () => {
    const xs = M1_NOTCH_OUTLINE.map(p => p[0])
    const ys = M1_NOTCH_OUTLINE.map(p => p[1])
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([80.5, 119.5])
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([0, 27.084])
  })

  it('has the curved outcrop beside it, x 94.505-137.679, y 0-11', () => {
    const xs = M1_CUTTER_OUTLINE.map(p => p[0])
    const ys = M1_CUTTER_OUTLINE.map(p => p[1])
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([94.505, 137.679])
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([0, 11])
  })

  it('is not a rectangle: the notch\'s corners are rounded', () => {
    expect(pointInOutline([81, 26], M1_NOTCH_OUTLINE)).toBe(false) // inside the bounding box, in the rounded-off corner
    expect(pointInOutline([100, 20], M1_NOTCH_OUTLINE)).toBe(true)
    expect(pointInOutline([81, 5], M1_NOTCH_OUTLINE)).toBe(true)
  })

  it('has an outcrop that sticks out past the notch on the right, low down', () => {
    expect(pointInOutline([130, 3], M1_NOTCH_OUTLINE)).toBe(false)
    expect(pointInOutline([130, 3], M1_CUTTER_OUTLINE)).toBe(true)
    expect(pointInOutline([130, 9], M1_CUTTER_OUTLINE)).toBe(false) // the curve falls away
    expect(M1_KEEP_OUT_SHAPES).toEqual([M1_NOTCH_OUTLINE])
    expect(M1_FULL_HEIGHT_SHAPES).toEqual([M1_CUTTER_OUTLINE])
  })
})

describe('point in shape', () => {
  it('uses the outline, not its bounding box', () => {
    expect(pointInOutline([2, 8], L)).toBe(true)
    expect(pointInOutline([8, 8], L)).toBe(false)
    expect(pointInOutline([8, 2], L)).toBe(true)
  })

  it('counts the edge and corners as inside', () => {
    expect(pointInOutline([5, 0], SQUARE)).toBe(true)
    expect(pointInOutline([10, 10], SQUARE)).toBe(true)
    expect(pointInOutline([10.01, 5], SQUARE)).toBe(false)
  })

  it('grows by a margin measured from the edge', () => {
    expect(nearOutline([11.5, 5], SQUARE, 2)).toBe(true)
    expect(nearOutline([12.5, 5], SQUARE, 2)).toBe(false)
    expect(nearOutline([8, 8], L, 2)).toBe(false) // 3 mm from the L's inner corner
    expect(nearOutline([7, 7], L, 2.9)).toBe(true)
  })
})

describe('a path against a shape', () => {
  it('detects a crossing with both ends outside', () => {
    expect(pathNearOutline([-5, 5], [15, 5], SQUARE, 0)).toBe(true)
    expect(segmentsIntersect([-5, 5], [15, 5], [0, 0], [0, 10])).toBe(true)
  })

  it('passes through the missing corner of the L', () => {
    expect(pathNearOutline([6, 11], [11, 6], L, 0)).toBe(false)
    expect(pathNearOutline([6, 11], [11, 6], L, 2)).toBe(true)
  })

  it('misses a shape that is clear of it', () => {
    expect(pathNearOutline([20, 0], [20, 10], SQUARE, 2)).toBe(false)
    expect(pathNearOutline([13, 0], [13, 10], SQUARE, 2)).toBe(false)
    expect(pathNearOutline([11.9, 0], [11.9, 10], SQUARE, 2)).toBe(true)
  })
})

describe('outlinePath', () => {
  it('maps each point and closes', () => {
    expect(outlinePath(SQUARE, (x, y) => ({ x: x * 2, y: y + 1 }))).toBe('M0 1L20 1L20 11L0 11Z')
    expect(outlinePath(SQUARE, () => null)).toBe('')
  })
})

describe('the planner keeps out of the real outline, and Klipper\'s rectangle stays a clamp', () => {
  const LIMITS: Limits = { min: [0, 0, 0], max: [200, 180, 180] }
  const bedMesh = { no_go_region_1_min: [75, 0], no_go_region_1_max: [125, 34], no_go_traverse_z: 6 }
  const noGo = readNoGo(bedMesh, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES) as NoGoConfig
  const high = { x: 100, y: 60, z: 1 }

  it('refuses a low move that ends inside the notch', () => {
    const plan = planMove(high, { x: 100, y: 15, z: 1 }, noGo, LIMITS)
    expect(plan.ok).toBe(false)
  })

  it('allows a low move into the rounded-off corner, which the notch bounding box would have refused', () => {
    // Klipper's rectangle moved out of the way, so only the shape judges: (81, 27) is in the notch's bounding box but 4+ mm outside its outline.
    const shapeOnly = readNoGo({ ...bedMesh, no_go_region_1_min: [200, 170], no_go_region_1_max: [201, 171] }, M1_KEEP_OUT_SHAPES)
    expect(nearOutline([81, 27], M1_NOTCH_OUTLINE, 2)).toBe(false)
    expect(planMove({ x: 60, y: 31, z: 1 }, { x: 81, y: 27, z: 1 }, shapeOnly, LIMITS).ok).toBe(true)
  })

  it('keeps the Klipper rectangle as a clamp: a spot inside it but clear of both outlines is still refused', () => {
    const plan = planMove({ x: 60, y: 31, z: 1 }, { x: 78, y: 31, z: 1 }, noGo, LIMITS)
    expect(plan.ok).toBe(false)
    expect(pointInOutline([78, 31], M1_NOTCH_OUTLINE)).toBe(false)
    expect(nearOutline([78, 31], M1_NOTCH_OUTLINE, 2)).toBe(false)
  })

  it('refuses a move that ends in the outcrop at every Z, beyond the Klipper rectangle', () => {
    for (const z of [0.4, 1, 5.9, 6, 10, 60, 160]) {
      const plan = planMove({ x: 150, y: 3, z }, { x: 132, y: 3, z }, noGo, LIMITS)
      expect(plan.ok, `Z ${z}`).toBe(false)
    }
  })

  it('refuses a path across the outcrop at every Z: never lifted over, never routed', () => {
    for (const z of [1, 6, 10, 100, 160]) {
      expect(planMove({ x: 150, y: 3, z }, { x: 80, y: 3, z }, noGo, LIMITS).ok, `Z ${z}`).toBe(false)
    }
    // A leg that ends clear but passes through the tip of the outcrop (y 10, x ~113) is refused too.
    expect(planMove({ x: 60, y: 20, z: 10 }, { x: 140, y: 4, z: 10 }, noGo, LIMITS).ok).toBe(false)
  })

  it('allows a path that passes clear of the outcrop', () => {
    expect(planMove({ x: 150, y: 30, z: 10 }, { x: 80, y: 30, z: 10 }, noGo, LIMITS).ok).toBe(true)
  })

  it('refuses the outcrop even with Z not homed, and with X/Y not homed', () => {
    expect(planMove({ x: 150, y: 3, z: 10 }, { x: 132, y: 3, z: 10 }, noGo, LIMITS, 0, false).ok).toBe(false)
    expect(planMove({ x: 150, y: 3, z: 10 }, { x: 132, y: 3, z: 10 }, noGo, LIMITS, 0, true, false).ok).toBe(false)
  })

  it('lets a head that is already in the outcrop area move straight out, and only that', () => {
    expect(planMove({ x: 113, y: 8, z: 50 }, { x: 113, y: 40, z: 50 }, noGo, LIMITS).ok).toBe(true)
    expect(planMove({ x: 132, y: 6, z: 10 }, { x: 160, y: 30, z: 10 }, noGo, LIMITS).ok).toBe(true)
    expect(planMove({ x: 132, y: 3, z: 10 }, { x: 100, y: 3, z: 10 }, noGo, LIMITS).ok).toBe(false)
  })

  it('refuses a move that starts in, on or beside the outcrop and runs ACROSS it (edge, vertex and collinear cases along y=0)', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    const moves: Array<[number, number, number, number]> = [
      [96, 1, 145, 1], // inside, across the whole outcrop
      [93, 0, 140, 0], // collinear with the y=0 edge, ends on vertices
      [100, 0, 145, 0], // starts on the edge, along it
      [94.505, 0, 137.679, 0], // vertex to vertex
      [137.679, 0, 94.505, 0],
      [100, 0, 100, 5], // from the edge into the shape
      [96, 1, 96, 6], // deeper in
      [92.5, 0.5, 140, 0.5] // starts in the margin, across
    ]
    for (const z of [1, 50, 160]) {
      for (const noGoCfg of [noGo, bare]) {
        for (const [x0, y0, x1, y1] of moves) {
          expect(planMove({ x: x0, y: y0, z }, { x: x1, y: y1, z }, noGoCfg, LIMITS).ok, `(${x0},${y0}) to (${x1},${y1}) Z ${z}`).toBe(false)
        }
      }
    }
  })

  it('allows every straight-out move from the edge, a vertex and the margin, for every direction away', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    // From the outline's top (y ~ 11 at x 113) straight up, and from beside the right end straight right.
    for (const [x0, y0, x1, y1] of [[113, 8, 113, 40], [113, 11, 113, 40], [113, 12.5, 113, 40], [139, 3, 170, 3], [139, 3, 170, 20]] as const) {
      expect(planMove({ x: x0, y: y0, z: 50 }, { x: x1, y: y1, z: 50 }, bare, LIMITS).ok, `(${x0},${y0}) to (${x1},${y1})`).toBe(true)
    }
  })

  it('treats ordinary outside-to-outside moves by whether they cross: refused when they cross, allowed when they clear', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    for (const [x0, y0, x1, y1, ok] of [
      [150, 3, 80, 3, false], [150, 5, 90, 5, false], [150, 0.5, 90, 0.5, false], [150, 10, 100, 10, false], [90, 20, 150, 0, false],
      [150, 30, 80, 30, true], [150, 14, 80, 14, true], [150, 20, 90, 12.9, true], [60, 5, 60, 80, true]
    ] as const) {
      expect(planMove({ x: x0, y: y0, z: 50 }, { x: x1, y: y1, z: 50 }, bare, LIMITS).ok, `(${x0},${y0}) to (${x1},${y1})`).toBe(ok)
    }
  })

  it('refuses the second review counterexamples (corner clipped between samples, re-touch, margin drop)', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    for (const [x0, y0, x1, y1] of [
      [137.634171, -0.003922, 144.657465, 9.726101], // cut 0.0174 mm into the shape
      [137.678125, -0.000485, 137.483131, 14.998248], // re-touch
      [94.505, -0.001, 90.435, 14.436] // margin distance drops
    ] as const) {
      expect(leavesOutline([x0, y0], [x1, y1], M1_CUTTER_OUTLINE, 2), `leavesOutline (${x0},${y0})`).toBe(false)
      expect(planMove({ x: x0, y: y0, z: 50 }, { x: x1, y: y1, z: 50 }, bare, LIMITS).ok, `plan (${x0},${y0}) to (${x1},${y1})`).toBe(false)
    }
  })

  it('refuses a start ON the outline that cuts a corner into the outcrop (third review): no travel inside for an edge start', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    const moves: Array<[number, number, number, number]> = [
      [94.8, 0, 90, 6], // 0.164 mm deep at the X94.505 corner
      [94.753, 0, 90.879, 6.016], // 0.150 mm
      [94.8, -1e-7, 90, 6],
      [94.8, -9e-7, 90, 6],
      [94.753, -1e-7, 90.879, 6.016],
      [94.753, -9e-7, 90.879, 6.016],
      [137.43608, 0.3846, 128.564, -11.267] // 0.209 mm
    ]
    for (const z of [50, 160]) {
      for (const cfg of [noGo, bare]) {
        for (const [x0, y0, x1, y1] of moves) {
          expect(planMove({ x: x0, y: y0, z }, { x: x1, y: y1, z }, cfg, LIMITS).ok, `(${x0},${y0}) to (${x1},${y1}) Z ${z}`).toBe(false)
        }
      }
    }
  })

  it('refuses a head that leaves and then skims back into the margin (fourth review)', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    const moves: Array<[number, number, number, number]> = [
      [102.409, 7.695, 140.495, 19.921], // 14.2 mm inside the margin, passes 0.00015 mm from vertex 112.515,10.939
      [127.117, 7.299, 88.472, 17.622], // 0.0003 mm from 113.448,10.95
      [125.945, 7.359, 66.939, 24.319], // 0.0014 mm
      [102.3255, 8.188, 140, 20.6] // starts 0.5 mm out, dips back to 0.576 mm
    ]
    for (const z of [1, 50]) {
      for (const cfg of [noGo, bare]) {
        for (const [x0, y0, x1, y1] of moves) {
          expect(planMove({ x: x0, y: y0, z }, { x: x1, y: y1, z }, cfg, LIMITS).ok, `(${x0},${y0}) to (${x1},${y1}) Z ${z}`).toBe(false)
        }
      }
      expect(leavesOutline([102.409, 7.695], [140.495, 19.921], M1_CUTTER_OUTLINE, 2)).toBe(false)
    }
  })

  it('tells a head with no way out to Home first', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    for (const [x, y] of [[113, 5], [96, -0.3]] as const) {
      const plan = planMove({ x, y, z: 50 }, { x: x + 5, y: y + 0.5, z: 50 }, bare, LIMITS)
      expect(plan.ok).toBe(false)
      if (!plan.ok) expect(plan.reason).toMatch(/Home X and Y first/)
    }
    // A head that was never near it is not told to home.
    const far = planMove({ x: 150, y: 3, z: 50 }, { x: 132, y: 3, z: 50 }, bare, LIMITS)
    if (!far.ok) expect(far.reason).not.toMatch(/Home X and Y first/)
  })

  it('property: from inside, on the edge and in the margin, a planned path never falls back into the margin after leaving it, nor below its start (exact reference)', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    let seed = 1357911
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
    const outline = M1_CUTTER_OUTLINE
    const edgeDist = (p: [number, number]) => { let d = Infinity; for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) d = Math.min(d, distToSegment(p, outline[j], outline[i])); return d }
    // Per edge the distance to a moving point is convex in t, so a ternary search gives its exact least value on a path.
    const pathMin = (a: [number, number], b: [number, number]) => {
      let m = Infinity
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const f = (t: number) => distToSegment([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], outline[j], outline[i])
        let lo = 0
        let hi = 1
        for (let k = 0; k < 120; k++) { const m1 = lo + (hi - lo) / 3; const m2 = hi - (hi - lo) / 3; if (f(m1) < f(m2)) hi = m2; else lo = m1 }
        m = Math.min(m, f(lo), f(hi), f(0), f(1))
      }
      return m
    }
    const lerp = (a: [number, number], b: [number, number], t: [number][0]): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    const starts: Array<[number, number]> = []
    for (let i = 0; i < 700; i++) starts.push([92 + rnd() * 48, -1 + rnd() * 14])
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [p, q] = [outline[j], outline[i]]
      for (const t of [0, 0.3, 0.7]) for (const off of [0, 1e-7, -1e-7, 0.001, -0.001]) starts.push([p[0] + (q[0] - p[0]) * t + off, p[1] + (q[1] - p[1]) * t - off])
    }
    let planned = 0
    for (const a of starts) {
      const inside = pointInOutline(a, outline)
      const g0 = inside ? 0 : edgeDist(a)
      if (g0 > 2 + 1e-9) continue
      const h0 = inside ? edgeDist(a) : 0
      for (let k = 0; k < 10; k++) {
        const ang = rnd() * 2 * Math.PI
        const dist = 3 + rnd() * 45
        const b: [number, number] = [a[0] + Math.cos(ang) * dist, a[1] + Math.sin(ang) * dist]
        const plan = planMove({ x: a[0], y: a[1], z: 50 }, { x: b[0], y: b[1], z: 50 }, bare, LIMITS)
        if (!plan.ok) continue
        planned++
        let at = a
        for (const st of plan.steps) {
          if (st.X === undefined || st.Y === undefined) continue
          const next: [number, number] = [st.X, st.Y]
          // Never below the start's distance (outside/margin start: exact; inside start: never deeper, by a fine sample).
          if (!inside) expect(pathMin(at, next), `(${at}) to (${next}) fell below its start ${g0}`).toBeGreaterThanOrEqual(g0 - 1e-6)
          else {
            const n = Math.ceil(Math.hypot(next[0] - at[0], next[1] - at[1]) / 0.004)
            for (let q = 0; q <= n; q++) { const pt = lerp(at, next, q / n); if (pointInOutline(pt, outline)) expect(edgeDist(pt)).toBeLessThanOrEqual(h0 + 0.0025) }
          }
          // After the path first exceeds the margin (by 1 um), it never comes back to it: exact on the rest of the path.
          const n2 = Math.ceil(Math.hypot(next[0] - at[0], next[1] - at[1]) / 0.002)
          let ts = -1
          for (let q = 0; q <= n2; q++) { const pt = lerp(at, next, q / n2); if (!pointInOutline(pt, outline) && edgeDist(pt) > 2.001) { ts = q / n2; break } }
          if (ts >= 0) expect(pathMin(lerp(at, next, ts), next), `(${at}) to (${next}) skims back after leaving`).toBeGreaterThan(2 - 1e-6)
          at = next
        }
      }
    }
    expect(planned).toBeGreaterThan(100)
  })

  it('a deeper start never goes deeper: moving toward the middle is refused, straight out still goes', () => {
    expect(leavesOutline([113, 5], [113, 2], M1_CUTTER_OUTLINE, 2)).toBe(false)
    expect(leavesOutline([113, 8], [113, 40], M1_CUTTER_OUTLINE, 2)).toBe(true)
    expect(leavesOutline([100, 8], [100, 40], M1_CUTTER_OUTLINE, 2)).toBe(true)
  })

  it('property: from random points on every edge and vertex (+-1e-6, +-1e-7), no planned step goes deeper than where it started', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    let seed = 24680
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
    const outline = M1_CUTTER_OUTLINE
    // Reference depth of a point: its distance to the nearest edge when inside, else 0. The path is sampled every
    // 0.004 mm and depth is 1-Lipschitz, so the deepest point it misses is at most 0.002 mm deeper than the deepest sample.
    const depthOf = (p: [number, number]) => {
      if (!pointInOutline(p, outline)) return 0
      let d = Infinity
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) d = Math.min(d, distToSegment(p, outline[j], outline[i]))
      return d
    }
    const maxDepth = (a: [number, number], b: [number, number]) => {
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.004))
      let m = 0
      for (let k = 0; k <= n; k++) m = Math.max(m, depthOf([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]))
      return m
    }
    const offsets = [0, 1e-6, -1e-6, 1e-7, -1e-7, 9e-7, -9e-7]
    const pts: Array<[number, number]> = []
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [p, q] = [outline[j], outline[i]]
      const len = Math.hypot(q[0] - p[0], q[1] - p[1])
      const nrm = len > 0 ? [-(q[1] - p[1]) / len, (q[0] - p[0]) / len] : [0, 1]
      for (const off of offsets) {
        pts.push([q[0] + nrm[0] * off, q[1] + nrm[1] * off])
        for (let k = 0; k < 3; k++) {
          const t = rnd()
          pts.push([p[0] + (q[0] - p[0]) * t + nrm[0] * off, p[1] + (q[1] - p[1]) * t + nrm[1] * off])
        }
      }
    }
    let planned = 0
    for (const a of pts) {
      const h0 = depthOf(a)
      for (let k = 0; k < 8; k++) {
        const ang = rnd() * 2 * Math.PI
        const dist = 0.5 + rnd() * 15
        const b: [number, number] = [a[0] + Math.cos(ang) * dist, a[1] + Math.sin(ang) * dist]
        const plan = planMove({ x: a[0], y: a[1], z: 50 }, { x: b[0], y: b[1], z: 50 }, bare, LIMITS)
        if (!plan.ok) continue
        planned++
        let at = a
        for (const st of plan.steps) {
          if (st.X === undefined || st.Y === undefined) continue
          const next: [number, number] = [st.X, st.Y]
          expect(maxDepth(at, next), `(${at}) to (${next}) start depth ${h0}`).toBeLessThanOrEqual(depthOf(at) + 0.0025)
          at = next
        }
      }
    }
    expect(planned).toBeGreaterThan(100)
  })

  it('exact geometry: touchSet and segment distance agree with hand cases', () => {
    // A path through the square's corner region: inside between x 0..10 along y 5; within 1 mm of it either side.
    expect(touchSet([-5, 5], [15, 5], SQUARE, 0)).toEqual([[0.25, 0.75]])
    const grown = touchSet([-5, 5], [15, 5], SQUARE, 1)
    expect(grown).toHaveLength(1)
    expect(grown[0][0]).toBeCloseTo(0.2, 9)
    expect(grown[0][1]).toBeCloseTo(0.8, 9)
    expect(segmentOutlineDistance([20, 0], [20, 10], SQUARE)).toBeCloseTo(10, 9)
    expect(segmentOutlineDistance([-5, 5], [15, 5], SQUARE)).toBe(0)
    expect(segmentOutlineDistance([12, 12], [20, 12], SQUARE)).toBeCloseTo(Math.hypot(2, 2), 9)
  })

  it('property: every planned step stays out of the margin unless it moves strictly outward (independent reference)', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    let seed = 987654321
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
    const outline = M1_CUTTER_OUTLINE
    // Reference: per edge, the distance from a moving point to that edge is convex in t, so a ternary search finds its
    // exact least value over the path without sampling the path.
    const edgeMin = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], d: readonly [number, number]) => {
      const f = (t: number) => distToSegment([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], c, d)
      let lo = 0
      let hi = 1
      for (let i = 0; i < 200; i++) {
        const m1 = lo + (hi - lo) / 3
        const m2 = hi - (hi - lo) / 3
        if (f(m1) < f(m2)) hi = m2
        else lo = m1
      }
      return Math.min(f(lo), f(hi), f(0), f(1))
    }
    const minOverEdges = (a: readonly [number, number], b: readonly [number, number]) => {
      let m = Infinity
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) m = Math.min(m, edgeMin(a, b, outline[j], outline[i]))
      return m
    }
    const starts: Array<[number, number]> = []
    for (const v of outline) for (const [dx, dy] of [[0, -0.001], [0.001, 0], [-0.001, 0.001], [0, -1e-5], [1e-5, 1e-5], [0, -0.5], [0.5, -0.2], [0, 1.9], [0, 2.1]] as const) starts.push([v[0] + dx, v[1] + dy])
    for (let i = 0; i < 600; i++) starts.push([90 + rnd() * 52, -3 + rnd() * 20])
    const ends: Array<[number, number]> = []
    for (const v of outline) for (const [dx, dy] of [[0, -0.001], [3, 3], [-3, 4], [0, 15]] as const) ends.push([v[0] + dx, v[1] + dy])
    for (let i = 0; i < 200; i++) ends.push([80 + rnd() * 80, -3 + rnd() * 50])
    let planned = 0
    let outward = 0
    for (const a of starts) {
      if (pointInOutline(a, outline)) continue
      const g0 = minOverEdges(a, a)
      for (let k = 0; k < 12; k++) {
        const b = ends[Math.floor(rnd() * ends.length)]
        if (a[0] === b[0] && a[1] === b[1]) continue
        const plan = planMove({ x: a[0], y: a[1], z: 50 }, { x: b[0], y: b[1], z: 50 }, bare, LIMITS)
        if (!plan.ok) continue
        planned++
        let at: [number, number] = [a[0], a[1]]
        for (const st of plan.steps) {
          if (st.X === undefined || st.Y === undefined) continue
          const next: [number, number] = [st.X, st.Y]
          const m = minOverEdges(at, next)
          const g = minOverEdges(at, at)
          const clear = m > 2 && !pointInOutline(next, outline)
          // Within the margin the only way a step is planned is moving strictly outward from where it starts.
          const out = g <= 2 && m >= g - 1e-9 && minOverEdges(next, next) > 2 && !pointInOutline(next, outline)
          expect(clear || out, `(${at}) to (${next}) least ${m} start ${g} g0 ${g0}`).toBe(true)
          if (!clear) outward++
          at = next
        }
      }
    }
    expect(planned).toBeGreaterThan(500)
    expect(outward).toBeGreaterThan(20)
  })

  it('refuses the reviewer escapes: a start a hair inside or outside the edge that then runs along it', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    for (const [x0, y0, x1, y1] of [[100, 1.0000001e-6, 145, 5e-7], [135.332, 2.981, 107.020, 31.238], [100, -1e-6, 145, 0], [100, 2e-6, 145, 2e-6], [100, 1e-9, 145, -1e-9]] as const) {
      expect(planMove({ x: x0, y: y0, z: 50 }, { x: x1, y: y1, z: 50 }, bare, LIMITS).ok, `(${x0},${y0}) to (${x1},${y1})`).toBe(false)
      expect(leavesOutline([x0, y0], [x1, y1], M1_CUTTER_OUTLINE, 2), `leavesOutline (${x0},${y0})`).toBe(false)
    }
  })

  it('property: random starts within 2e-6 of a long edge, moving along it, are refused', () => {
    let seed = 12345
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
    for (const outline of [M1_CUTTER_OUTLINE, M1_NOTCH_OUTLINE]) {
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [p, q] = [outline[j], outline[i]]
        const len = Math.hypot(q[0] - p[0], q[1] - p[1])
        if (len < 10) continue
        const u = [(q[0] - p[0]) / len, (q[1] - p[1]) / len]
        const nrm = [-u[1], u[0]]
        for (let k = 0; k < 40; k++) {
          const along = rnd() * len * 0.6
          const off = (rnd() * 2 - 1) * 2e-6
          for (const dir of [1, -1]) {
            const s0 = dir === 1 ? along : len - along
            const sx = p[0] + u[0] * s0 + nrm[0] * off
            const sy = p[1] + u[1] * s0 + nrm[1] * off
            const e = dir === 1 ? len + 3 : -3
            const ex = p[0] + u[0] * e + nrm[0] * off
            const ey = p[1] + u[1] * e + nrm[1] * off
            expect(leavesOutline([sx, sy], [ex, ey], outline, 2), `edge ${j}-${i} start ${s0.toFixed(3)} off ${off} dir ${dir}`).toBe(false)
          }
        }
      }
    }
  })

  it('property: along y=0 no start on or in the outcrop may run across a long span of it', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    for (let x0 = 94.5; x0 <= 137; x0 += 1.5) {
      for (const y of [0, 0.5, 1]) {
        if (x0 <= 117) expect(planMove({ x: x0, y, z: 50 }, { x: 150, y, z: 50 }, bare, LIMITS).ok, `(${x0},${y}) to the right`).toBe(false)
        if (x0 >= 115) expect(planMove({ x: x0, y, z: 50 }, { x: 90, y, z: 50 }, bare, LIMITS).ok, `(${x0},${y}) to the left`).toBe(false)
      }
    }
  })

  it('refuses a trackpad drag step (planXYMove) onto the outcrop at any Z', () => {
    for (const z of [1, 50]) {
      expect(planXYMove({ x: 150, y: 3, z }, { x: 125, y: 5 }, noGo, LIMITS).ok, `Z ${z}`).toBe(false)
    }
  })

  it('still lifts over the notch low down, as the slicer Z range says', () => {
    const plan = planMove({ x: 60, y: 20, z: 1 }, { x: 140, y: 20, z: 1 }, noGo, LIMITS)
    expect(plan.ok && plan.lifted).toBe(true)
  })

  it('is a plain move high up, over the notch outline only', () => {
    const plan = planMove({ x: 100, y: 60, z: 10 }, { x: 100, y: 15, z: 10 }, noGo, LIMITS)
    expect(plan).toEqual({ ok: true, steps: [{ X: 100, Y: 15, Z: 10 }], lifted: false })
  })

  it('enforces the outlines on an M1 with no Klipper rectangle at all, using the slicer notch Z range', () => {
    const bare = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z) as NoGoConfig
    expect(bare.regions).toEqual([])
    expect(bare.traverseZ).toBe(6)
    expect(planMove({ x: 150, y: 3, z: 10 }, { x: 132, y: 3, z: 10 }, bare, LIMITS).ok).toBe(false)
    expect(planMove({ x: 100, y: 60, z: 1 }, { x: 100, y: 15, z: 1 }, bare, LIMITS).ok).toBe(false)
    expect(planMove({ x: 100, y: 60, z: 8 }, { x: 100, y: 15, z: 8 }, bare, LIMITS).ok).toBe(true)
    expect(readNoGo(undefined, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z)).not.toBeNull()
  })

  it('draws and enforces nothing on a printer that is not an M1 and declares no region', () => {
    expect(readNoGo({})).toBeNull()
  })

  it('stops a Z-nudge down over the notch, and over the outcrop at any Z', () => {
    expect(zNudgeRefusal({ x: 100, y: 15, z: 3 }, -1, noGo)).toMatch(/over the bed notch/)
    expect(zNudgeRefusal({ x: 132, y: 3, z: 30 }, -1, noGo)).toMatch(/outcrop/)
    expect(zNudgeRefusal({ x: 150, y: 50, z: 3 }, -1, noGo)).toBe('')
  })
})
