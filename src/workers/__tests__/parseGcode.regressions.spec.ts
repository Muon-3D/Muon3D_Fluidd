import { describe, expect, it } from 'vitest'
import parseGcode from '../parseGcode'

describe('parseGcode regressions', () => {
  it('keeps firmware retraction separate from the absolute extrusion counter', () => {
    const { moves } = parseGcode('M82\nG1 X10 E10\nG10\nG11\nG1 X20 E12', () => {})
    expect(moves.map(move => move.e)).toEqual([10, -1, 1, 2])
  })
})
