/**
 * One smooth surface through heights measured anywhere on the plate: bent as little as a thin sheet would be that touches them
 * all (a thin-plate spline). The places need not stand in rows: near the notch the printer moves some of them, and where rows
 * and columns were taken from the places, each moved one made a stripe of its own.
 */
export interface Height { x: number, y: number, z: number }

const bend = (d2: number) => d2 > 1e-9 ? d2 * Math.log(d2) : 0

/** The height at any place. Never beyond what was measured. */
export function surfaceThrough (points: readonly Height[]): (x: number, y: number) => number {
  const n = points.length
  if (!n) return () => 0
  const [low, high] = [Math.min(...points.map(p => p.z)), Math.max(...points.map(p => p.z))]
  // In hundreds of millimetres, so that the sums stay near one.
  const at = points.map(({ x, y, z }) => ({ x: x / 100, y: y / 100, z }))
  const size = n + 3
  const m = Array.from({ length: size }, () => new Float64Array(size + 1))
  at.forEach((p, i) => {
    at.forEach((q, j) => { m[i][j] = bend((p.x - q.x) ** 2 + (p.y - q.y) ** 2) + (i === j ? 1e-6 : 0) })
    ;[1, p.x, p.y].forEach((v, k) => { m[i][n + k] = m[n + k][i] = v })
    m[i][size] = p.z
  })
  // Too few places, or all in a line: nothing says how it leans across that, so it doesn't.
  for (let k = 0; k < 3; k++) m[n + k][n + k] = -1e-7
  for (let c = 0; c < size; c++) {
    let best = c
    for (let r = c + 1; r < size; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r
    if (Math.abs(m[best][c]) < 1e-12) continue
    ;[m[c], m[best]] = [m[best], m[c]]
    for (let r = 0; r < size; r++) {
      if (r === c) continue
      const k = m[r][c] / m[c][c]
      if (k) for (let j = c; j <= size; j++) m[r][j] -= k * m[c][j]
    }
  }
  const w = m.map((row, i) => Math.abs(row[i]) < 1e-12 ? 0 : row[size] / row[i])
  return (x, y) => {
    const [px, py] = [x / 100, y / 100]
    let z = w[n] + w[n + 1] * px + w[n + 2] * py
    for (let i = 0; i < n; i++) z += w[i] * bend((px - at[i].x) ** 2 + (py - at[i].y) ** 2)
    return Math.min(high, Math.max(low, z))
  }
}
