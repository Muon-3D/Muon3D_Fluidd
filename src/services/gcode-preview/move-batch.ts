import type { ArcMove, Move } from '@/store/gcodePreview/types'

// One worker reply per batch. The page asks for the next only after it
// has consumed this one, so a press can run between two replies.
export const BATCH = 1024
const fields = ['x', 'y', 'z', 'e', 'f', 'i', 'j', 'k', 'r'] as const
const clockwise = 1 << fields.length
const counterClockwise = clockwise << 1
const stride = fields.length + 2

// Float64 preserves offsets and modal values exactly. The mask distinguishes
// an omitted coordinate from a zero (and from a non-finite value).
export function packMoves (moves: Move[], start: number) {
  const count = Math.min(moves.length - start, BATCH)
  const data = new Float64Array(count * stride)
  for (let n = 0; n < count; n++) {
    const move = moves[start + n] as ArcMove
    const at = n * stride
    let mask = move.direction === 'clockwise' ? clockwise : move.direction ? counterClockwise : 0
    data[at] = move.filePosition
    for (let i = 0; i < fields.length; i++) {
      const value = move[fields[i]]
      if (value !== undefined) {
        data[at + 2 + i] = value
        mask |= 1 << i
      }
    }
    data[at + 1] = mask
  }
  return data
}

export function unpackMoves (data: Float64Array, moves: Move[], start: number) {
  for (let at = 0; at < data.length; at += stride) {
    const mask = data[at + 1]
    const move: Move = { filePosition: data[at] }
    for (let i = 0; i < fields.length; i++) {
      if (mask & (1 << i)) (move as ArcMove)[fields[i]] = data[at + 2 + i]
    }
    if (mask & (clockwise | counterClockwise)) {
      (move as ArcMove).direction = mask & clockwise ? 'clockwise' : 'counter-clockwise'
    }
    moves[start++] = Object.freeze(move)
  }
}
