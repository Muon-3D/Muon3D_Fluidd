import { describe, expect, it, vi } from 'vitest'
import parseGcode from '../parseGcode'

describe('parseGcode leading-zero commands', () => {
  it('parses G01 and G00 moves at their original file positions', () => {
    const { moves } = parseGcode('G01 X10\nG00 X20', vi.fn())

    expect(moves).toEqual([
      { x: 10, filePosition: 0 },
      { x: 20, filePosition: 8 }
    ])
  })

  it('parses padded clockwise and counter-clockwise arcs', () => {
    const { moves } = parseGcode('g02X10 I5\nG03 X20 I5', vi.fn())

    expect(moves).toEqual([
      { x: 10, i: 5, direction: 'clockwise', filePosition: 0 },
      { x: 20, i: 5, direction: 'counter-clockwise', filePosition: 10 }
    ])
  })

  it('applies padded positioning mode and position reset commands', () => {
    const { moves } = parseGcode('G1 X10\nG091\nG1 X5\nG090\nG092 X100\nG0091\nG1 X5', vi.fn())

    expect(moves.map(move => move.x)).toEqual([10, 15, 105])
  })

  it('applies padded extrusion mode commands', () => {
    const { moves } = parseGcode('M082\nG1 E10\nG1 E12\nM083\nG1 E3', vi.fn())

    expect(moves.map(move => move.e)).toEqual([10, 2, 3])
  })

  it('applies padded firmware retraction commands', () => {
    const { moves } = parseGcode('M0207 S0.5\nG010\nG011', vi.fn())

    expect(moves.map(move => move.e)).toEqual([-0.5, 0.5])
  })
})
