// The slicer's work on the bracket, done once at build time. Millimetres in,
// studio units (the camera of studio.c) out, stored as tenths.
//   section(z)  the cross-section the printer lays down at height z
//   midSection  the part cut open along the middle of its own wall
export const WALL = [0.5, 1.7] // two perimeters, offset inwards
export const INFILL = 2.3; export const PERIOD = 9 // gyroid starts inside them
export const LAYER = 40 / 24
const { sin, cos, sqrt, hypot, max, min, abs, PI } = Math
const YAW = -0.63; const C = cos(YAW); const S = sin(YAW); const E = 26 * PI / 180
export const project = ([x, y, z]) => [1.9 * (x * C - y * S), -1.9 * ((x * S + y * C) * sin(E) + z * cos(E))]
const BEND = 10; const T = 5.6; const MID = T / 2
const roundRect = (x, y, x0, x1, y0, y1, r0, r1) => { // r0 at the y0 end, r1 at y1
  const r = y < (y0 + y1) / 2 ? r0 : r1; const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2
  const qx = abs(x - cx) - (x1 - x0) / 2 + r; const qy = abs(y - cy) - (y1 - y0) / 2 + r
  return -(hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r)
}
const circle = (x, y, [cx, cy, r]) => hypot(x - cx, y - cy) - r

// Horizontal cross-section: what one layer has to cover.
export function outline (z) {
  const d = max(0, BEND - z)
  const low = z < BEND; const inner = BEND - T
  const back = low ? 7 + sqrt(max(0, BEND * BEND - d * d)) : 17
  const front = z <= T ? -17 : low ? 7 + sqrt(max(0, inner * inner - d * d)) : 17 - T
  const w = z > 32 ? 12 + sqrt(max(0, 64 - (z - 32) ** 2)) : 20
  const bore = sqrt(max(0, 64 - (z - 25.9) ** 2))
  const holes = z <= T ? [[-10, -7.2, 3.75], [10, -7.2, 3.75]] : []
  const r = z <= T ? 6 : 0
  const rects = bore > 0.4 ? [[-w, -bore], [bore, w]] : [[-w, w]]
  return {
    w,
    front,
    back,
    holes,
    r,
    rects,
    inside: (x, y) => max(...rects.map(([a, b]) => min(roundRect(x, y, a, b, front, back, r, 0),
      ...holes.map(h => circle(x, y, h)), Infinity)))
  }
}

const arc = (cx, cy, r, a, b, n) => Array.from({ length: n + 1 }, (_, i) => {
  const t = a + (n ? (b - a) * i / n : 0); return [cx + r * cos(t), cy + r * sin(t)]
})
// Closed loop d inside a rectangle whose two ends may be rounded.
function loop (x0, x1, y0, y1, r0, r1, d) {
  const l = x0 + d; const r = x1 - d; const b = y0 + d; const t = y1 - d
  if (r - l < 0.2 || t - b < 0.2) return null
  const a = min(max(0, r0 - d), (r - l) / 2); const c = min(max(0, r1 - d), (r - l) / 2)
  const p = [...arc(r - a, b + a, a, -PI / 2, 0, a ? 6 : 0), ...arc(r - c, t - c, c, 0, PI / 2, c ? 6 : 0),
    ...arc(l + c, t - c, c, PI / 2, PI, c ? 6 : 0), ...arc(l + a, b + a, a, PI, 1.5 * PI, a ? 6 : 0)]
  return [...p, p[0]]
}

// Contour of the gyroid on any surface inside the part, clipped to the
// region further than INFILL from every face that the walls follow.
export const gyroid = ([x, y, z]) => {
  const k = 2 * PI / PERIOD
  return sin(k * x) * cos(k * y) + sin(k * y) * cos(k * z) + sin(k * z) * cos(k * x)
}
function contour (box, step, value, inside) {
  const [x0, x1, y0, y1] = box
  const nx = max(1, Math.ceil((x1 - x0) / step)); const ny = max(1, Math.ceil((y1 - y0) / step))
  const P = (i, j) => { const x = x0 + (x1 - x0) * i / nx; const y = y0 + (y1 - y0) * j / ny; return { x, y, v: value(x, y), d: inside(x, y) } }
  const grid = Array.from({ length: ny + 1 }, (_, j) => Array.from({ length: nx + 1 }, (_, i) => P(i, j)))
  const segments = []
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const q = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]; const hit = []
      for (let e = 0; e < 4; e++) {
        const a = q[e]; const b = q[(e + 1) % 4]
        if ((a.v < 0) !== (b.v < 0)) {
          const u = a.v / (a.v - b.v)
          hit.push([a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u])
        }
      }
      for (let h = 0; h + 1 < hit.length; h += 2) {
        let [a, b] = [hit[h], hit[h + 1]]
        const da = inside(...a); const db = inside(...b)
        if (da < 0 && db < 0) continue
        const cut = u => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
        if (da < 0)a = cut(da / (da - db)); else if (db < 0)b = cut(da / (da - db))
        segments.push([a, b])
      }
    }
  }
  return chain(segments)
}
function chain (segments) {
  const key = p => p[0].toFixed(3) + ',' + p[1].toFixed(3); const at = new Map()
  segments.forEach((s, i) => s.forEach(p => { const k = key(p); at.set(k, [...(at.get(k) || []), i]) }))
  const used = new Set(); const out = []
  segments.forEach((s, i) => {
    if (used.has(i)) return
    used.add(i)
    const line = [...s]
    for (const end of [1, 0]) {
      for (;;) {
        const tip = line[end ? line.length - 1 : 0]
        const j = (at.get(key(tip)) || []).find(j => !used.has(j))
        if (j === undefined) break
        used.add(j)
        const [a, b] = segments[j]; const next = key(a) === key(tip) ? b : a
        end ? line.push(next) : line.unshift(next)
      }
    }
    out.push(line)
  })
  return out
}
// 45 degree solid fill, the closing layers.
function hatch (box, pitch, inside) {
  const [x0, x1, y0, y1] = box; const out = []
  for (let c = y0 - x1; c < y1 - x0; c += pitch) {
    let run = []
    const end = () => { if (run.length > 1)out.push([run[0], run.at(-1)]); run = [] }
    for (let x = x0; x <= x1; x += 0.25) {
      const y = x + c
      if (y >= y0 && y <= y1 && inside(x, y) > 0)run.push([x, y]); else end()
    }
    end()
  }
  return out
}
// Simplify without moving any point more than `slack` mm.
function thin (line, slack = 0.12) {
  if (line.length < 3) return line
  const [a, b] = [line[0], line.at(-1)]
  const dx = b[0] - a[0]; const dy = b[1] - a[1]; const n = hypot(dx, dy)
  let far = 0; let at = 0
  for (let i = 1; i < line.length - 1; i++) {
    const p = line[i]
    const d = n < 1e-6 ? hypot(p[0] - a[0], p[1] - a[1]) : abs(dy * (p[0] - a[0]) - dx * (p[1] - a[1])) / n
    if (d > far) { far = d; at = i }
  }
  return far > slack ? [...thin(line.slice(0, at + 1), slack), ...thin(line.slice(at), slack).slice(1)] : [a, b]
}

// One layer in plan: walls (outer first), then infill or a solid skin.
export function section (z, skin = false) {
  const o = outline(z); const walls = []
  for (const d of WALL) {
    for (const [a, b] of o.rects) { const p = loop(a, b, o.front, o.back, o.r, 0, d); if (p)walls.push(p) }
    for (const [cx, cy, r] of o.holes)walls.push(arc(cx, cy, r + d, 0, 2 * PI, 20))
  }
  const box = [-o.w, o.w, o.front, o.back]
  const inner = (x, y) => o.inside(x, y) - INFILL
  const fill = skin ? hatch(box, 1.5, inner) : contour(box, 0.8, (x, y) => gyroid([x, y, z]), inner).map(l => thin(l))
  return { walls, fill, outline: o }
}

// The same bracket unrolled: u across, s along foot, bend and upright.
const RM = BEND - MID; const ARC = RM * PI / 2
export const LENGTH = 24 + ARC + 30
export function surface (u, s, t = MID) {
  if (s <= 24) return [u, -17 + s, t]
  if (s <= 24 + ARC) { const a = (s - 24) / ARC * PI / 2; return [u, 7 + (BEND - t) * sin(a), BEND - (BEND - t) * cos(a)] }
  return [u, 17 - t, BEND + (s - 24 - ARC)]
}
export const HOLES = [[-10, 9.8, 3.75], [10, 9.8, 3.75], [0, 24 + ARC + 15.9, 8]]
export const middle = (u, s) => min(roundRect(u, s, -20, 20, 0, LENGTH, 6, 8), ...HOLES.map(h => circle(u, s, h)))
export function midSection () {
  const walls = []
  for (const d of WALL) {
    walls.push(loop(-20, 20, 0, LENGTH, 6, 8, d))
    for (const [cx, cy, r] of HOLES)walls.push(arc(cx, cy, r + d, 0, 2 * PI, 28))
  }
  const fill = contour([-20, 20, 0, LENGTH], 0.7, (u, s) => gyroid(surface(u, s)), (u, s) => middle(u, s) - INFILL).map(l => thin(l))
  return { walls, fill, edge: loop(-20, 20, 0, LENGTH, 6, 8, 0), holes: HOLES.map(([x, y, r]) => arc(x, y, r, 0, 2 * PI, 28)) }
}

// Side faces that the camera can see get one line per layer.
function visibleRuns (line, normalOf) {
  const out = []; let run = []
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]; const b = line[i]; const [nx, ny] = normalOf(a, b)
    if (nx * S + ny * C < -0.05) { if (!run.length)run = [a]; run.push(b) } else { if (run.length)out.push(run); run = [] }
  }
  if (run.length)out.push(run)
  return out
}
function sides (z) {
  const o = outline(z); const out = []
  for (const [a, b] of o.rects) {
    const p = loop(a, b, o.front, o.back, o.r, 0, 0.15)
    if (!p) continue
    // loops run anticlockwise, so the outward normal is to the right
    out.push(...visibleRuns(p, ([x, y], [u, v]) => { const n = hypot(u - x, v - y) || 1; return [(v - y) / n, -(u - x) / n] }))
  }
  return out
}

export function slice () {
  const flat = (lines, z) => lines.map(line => line.flatMap(([x, y]) => project([x, y, z]).map(v => Math.round(v * 10))))
  const onMid = (lines, t = MID) => lines.map(line => line.flatMap(([u, s]) => project(surface(u, s, t)).map(v => Math.round(v * 10))))
  // Long straight runs need points where they cross the bend.
  const dense = lines => lines.map(line => line.flatMap((p, i) => {
    if (!i) return [p]
    const a = line[i - 1]; const n = Math.ceil(hypot(p[0] - a[0], p[1] - a[1]) / 2)
    return Array.from({ length: n }, (_, k) => [a[0] + (p[0] - a[0]) * (k + 1) / n, a[1] + (p[1] - a[1]) * (k + 1) / n])
  }))
  const levels = Array.from({ length: 24 }, (_, i) => (i + 1) * LAYER)
  // The nozzle's layers: skins where a flat surface closes.
  const layers = levels.map(z => {
    const height = min(z, 39.6)
    const skin = abs(z - 5) < 0.1 || z > 39
    const s = section(height, skin); const o = s.outline
    return {
      z: +height.toFixed(2),
      walls: flat(s.walls, height),
      fill: flat(s.fill, height),
      face: flat(o.rects.map(([a, b]) => loop(a, b, o.front, o.back, o.r, 0, 0)).filter(Boolean), height),
      holes: flat(o.holes.map(([x, y, r]) => arc(x, y, r, 0, 2 * PI, 20)), height)
    }
  })
  // Top surfaces of the finished print: the foot, and the crown.
  const foot = section(5.59, true); const crown = section(39.6, true)
  // Only the flat part of the foot: in front of the bend.
  const flatTop = (x, y) => min(foot.outline.inside(x, y) - INFILL, 7 - y)
  const front = foot.walls.filter(w => w.every(([, y]) => y < 9))
  const skin = [...flat(front, 5.6),
    ...flat(hatch([-20, 20, -17, 7], 2.6, flatTop), 5.6),
    ...flat(crown.walls.slice(0, 1), 40)]
  const mid = midSection()
  const profile = t => Array.from({ length: 41 }, (_, i) => surface(19.9, i / 40 * LENGTH, t)).map(p => project(p).map(v => Math.round(v * 10)))
  return {
    sides: levels.slice(0, -1).map(z => flat(sides(z - LAYER / 2), z - LAYER / 2)),
    skin,
    layers,
    inside: {
      edge: onMid(dense([mid.edge]))[0],
      holes: onMid(mid.holes),
      back: onMid(dense([mid.edge]), 0.1)[0],
      cheek: [...profile(MID), ...profile(0.1).reverse()].flat(),
      walls: onMid(dense(mid.walls)),
      fill: onMid(mid.fill)
    }
  }
}
