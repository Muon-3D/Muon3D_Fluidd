/**
 * The lines of a print that can be seen. A sliced part is mostly filling, which its walls hide; drawing it costs a computer
 * without a graphics chip most of its time. Everything within reach of the open air around the part stays, nothing else.
 * Printer millimetres; six numbers a line, as toolpath.ts has them.
 */
export interface Thin {
  positions: Float32Array;
  /** At n: how many of these are among the first n lines of the whole print. Null: all of them are there. */
  before: Uint32Array | null;
}

/** For the first n lines of the whole print, how many are drawn. */
export const upTo = (before: Uint32Array | null, n: number): number => before ? before[Math.min(n, before.length - 1)] : n

/** A print with more lines than this is thinned to the ones that can be seen: without a graphics chip, and with one. */
export const THIN_SOFT = 20_000
export const THIN_CHIP = 250_000

const CELL = 1
/** Past this many cells the grid gets coarser. */
const MOST = 6_000_000

export function outerLines (positions: Float32Array): Thin {
  const count = positions.length / 6
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k]
      if (v < lo[k]) lo[k] = v
      if (v > hi[k]) hi[k] = v
    }
  }
  if (!count) return { positions, before: null }
  let cell = CELL
  const cells = () => [0, 1, 2].map(k => Math.floor((hi[k] - lo[k]) / cell) + 3)
  while (cells().reduce((a, b) => a * b, 1) > MOST) cell *= 1.25
  const [nx, ny, nz] = cells()
  const [sy, sz] = [nx, nx * ny]
  const at = (x: number, y: number, z: number) => Math.floor((x - lo[0]) / cell) + 1 + (Math.floor((y - lo[1]) / cell) + 1) * sy + (Math.floor((z - lo[2]) / cell) + 1) * sz
  // 1 plastic, 2 the air around the part
  const grid = new Uint8Array(nx * ny * nz)
  const each = (i: number, see: (c: number) => boolean | void): boolean => {
    const o = i * 6
    const [x, y, z] = [positions[o], positions[o + 1], positions[o + 5]]
    const [dx, dy] = [positions[o + 3] - x, positions[o + 4] - y]
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (cell * 0.5)))
    for (let k = 0; k <= n; k++) if (see(at(x + (dx * k) / n, y + (dy * k) / n, z))) return true
    return false
  }
  for (let i = 0; i < count; i++) each(i, c => { grid[c] = 1 })
  const stack = new Int32Array(grid.length)
  let top = 0
  stack[top++] = 0
  grid[0] = 2
  while (top) {
    const c = stack[--top]
    const x = c % nx
    const y = Math.floor(c / sy) % ny
    const z = Math.floor(c / sz)
    if (x > 0 && !grid[c - 1]) { grid[c - 1] = 2; stack[top++] = c - 1 }
    if (x < nx - 1 && !grid[c + 1]) { grid[c + 1] = 2; stack[top++] = c + 1 }
    if (y > 0 && !grid[c - sy]) { grid[c - sy] = 2; stack[top++] = c - sy }
    if (y < ny - 1 && !grid[c + sy]) { grid[c + sy] = 2; stack[top++] = c + sy }
    if (z > 0 && !grid[c - sz]) { grid[c - sz] = 2; stack[top++] = c - sz }
    if (z < nz - 1 && !grid[c + sz]) { grid[c + sz] = 2; stack[top++] = c + sz }
  }
  const open = (c: number) => grid[c - 1] === 2 || grid[c + 1] === 2 || grid[c - sy] === 2 || grid[c + sy] === 2 || grid[c - sz] === 2 || grid[c + sz] === 2
  const before = new Uint32Array(count + 1)
  const out = new Float32Array(positions.length)
  let n = 0
  for (let i = 0; i < count; i++) {
    if (each(i, open)) {
      for (let k = 0; k < 6; k++) out[n * 6 + k] = positions[i * 6 + k]
      n++
    }
    before[i + 1] = n
  }
  return { positions: out.slice(0, n * 6), before }
}
