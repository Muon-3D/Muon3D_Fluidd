import { GLASS } from './rig'

/**
 * Which lines of a print hold together. A print that is stopped early is often several things that would only have met higher
 * up: taken off the plate, each falls by itself. Two lines hold together where they lie side by side in one layer or one on the
 * other; how near that is, is looked up in a grid over the plate, so it takes one pass over the lines.
 */
export interface Pieces {
  /** How many there are. */
  count: number;
  /** For each line, which it belongs to. */
  of: Uint16Array;
  /** For each piece, the stretches of lines that are its: from, to, from, to. */
  runs: number[][];
}

/** More than so many and the smallest go together, as one: nobody could tell them apart. */
export const MOST_PIECES = 24
/** So many stretches in all; past it the print falls whole, since each is drawn by itself. */
const MOST_RUNS = 6000
/** The grid's cell, mm, for a print of so much line; a coarser one where there is more, so that it stays quick. */
const CELLS: Array<[number, number]> = [[400_000, 0.5], [1_500_000, 1], [Infinity, 2]]
/** A layer lies on another when it is no further above it than this, mm. */
const LAYER = 0.65

export function piecesOf (lines: Float32Array, count: number): Pieces {
  const whole = (): Pieces => ({ count: count ? 1 : 0, of: new Uint16Array(count), runs: count ? [[0, count]] : [] })
  let far = 0
  for (let i = 0; i < count; i++) far += Math.hypot(lines[i * 6 + 3] - lines[i * 6], lines[i * 6 + 4] - lines[i * 6 + 1])
  const cell = CELLS.find(([most]) => far <= most)![1]
  const [wide, deep] = [Math.ceil(GLASS.x * 2 / cell) + 4, Math.ceil(GLASS.z * 2 / cell) + 4]
  // For each place on the plate, the piece last laid there, and how high.
  const last = new Int32Array(wide * deep).fill(-1)
  const high = new Float32Array(wide * deep)
  const joined: number[] = []
  const root = (a: number): number => {
    while (joined[a] !== a) a = joined[a] = joined[joined[a]]
    return a
  }
  const first = new Int32Array(count)
  const length: number[] = []
  let [ax, ay, az, now] = [NaN, NaN, NaN, -1]
  for (let i = 0; i < count; i++) {
    const o = i * 6
    const [x0, y0, x1, y1, z] = [lines[o], lines[o + 1], lines[o + 3], lines[o + 4], lines[o + 5]]
    // A line that goes on where the one before ended is the same thing.
    if (now < 0 || Math.abs(x0 - ax) > 0.01 || Math.abs(y0 - ay) > 0.01 || Math.abs(z - az) > 0.01) {
      now = joined.length
      joined.push(now)
      length.push(0)
    }
    [ax, ay, az] = [x1, y1, z]
    now = root(now)
    const long = Math.hypot(x1 - x0, y1 - y0)
    const steps = Math.max(1, Math.ceil(long / cell * 1.5))
    for (let k = 0; k <= steps; k++) {
      const cx = Math.min(wide - 2, Math.max(1, Math.round((x0 + (x1 - x0) * k / steps) / cell) + 1))
      const cy = Math.min(deep - 2, Math.max(1, Math.round((y0 + (y1 - y0) * k / steps) / cell) + 1))
      const at = cy * wide + cx
      for (let dy = -wide; dy <= wide; dy += wide) {
        for (let dx = -1; dx <= 1; dx++) {
          const n = last[at + dy + dx]
          if (n < 0 || Math.abs(z - high[at + dy + dx]) > LAYER) continue
          const other = root(n)
          if (other === now) continue
          joined[other] = now
          length[now] += length[other]
        }
      }
      last[at] = now
      high[at] = z
    }
    length[now] += long
    first[i] = now
  }
  const roots = [...new Set(joined.map((_, a) => root(a)))].sort((a, b) => length[b] - length[a])
  if (roots.length < 2) return whole()
  const number = new Map(roots.map((a, i) => [a, Math.min(i, MOST_PIECES - 1)]))
  const pieces: Pieces = { count: Math.min(roots.length, MOST_PIECES), of: new Uint16Array(count), runs: [] }
  pieces.runs = Array.from({ length: pieces.count }, () => [])
  let runs = 0
  for (let i = 0; i < count; i++) {
    const p = pieces.of[i] = number.get(root(first[i]))!
    const own = pieces.runs[p]
    if (own.length && own[own.length - 1] === i) own[own.length - 1] = i + 1
    else {
      own.push(i, i + 1)
      if (++runs > MOST_RUNS) return whole()
    }
  }
  return pieces
}
