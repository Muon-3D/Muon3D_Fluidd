import { describe, expect, it, vi } from 'vitest'
import parseGcode from '../parseGcode'

const parse = (gcode: string) => {
  const sendProgress = vi.fn()
  const result = parseGcode(gcode, sendProgress)
  return {
    ...result,
    sendProgress,
    progress: sendProgress.mock.calls.map(call => call[0] as number)
  }
}

describe('parseGcode linear moves', () => {
  it('reads G1 moves with the axes and extrusion given', () => {
    const { moves, layers, parts } = parse('G1 X10 Y20 E5 F1800\nG1 X20 E2')
    expect(moves).toEqual([
      { x: 10, y: 20, e: 5, f: 1800, filePosition: 0 },
      { x: 20, e: 2, f: 1800, filePosition: 20 }
    ])
    expect(layers).toEqual([])
    expect(parts).toEqual([])
  })

  it('treats G0 like G1 and accepts lowercase, tabs and no spaces between words', () => {
    const { moves } = parse('g0 x10\ty-2.5\nG1 X20Y30E1.5')
    expect(moves).toEqual([
      { x: 10, y: -2.5, filePosition: 0 },
      { x: 20, y: 30, e: 1.5, filePosition: 13 }
    ])
  })

  it('reads negative and leading-dot values', () => {
    const { moves } = parse('G1 X-0.5 Y.25 E-.5')
    expect(moves).toEqual([{ x: -0.5, y: 0.25, e: -0.5, filePosition: 0 }])
  })

  it('keeps only the axes given on each move', () => {
    const { moves } = parse('G1 Z0.2\nG1 X10\nG1 E3')
    expect(moves).toEqual([
      { z: 0.2, filePosition: 0 },
      { x: 10, filePosition: 8 },
      { e: 3, filePosition: 15 }
    ])
  })

  it('makes no move for a feed-only line or an unsupported command, and neither disturbs the position', () => {
    const { moves } = parse('G1 X10 F1000\nM104 S200 T1\nG28\nG4 P100\nG1 X20')
    expect(moves).toEqual([
      { x: 10, f: 1000, filePosition: 0 },
      { x: 20, f: 1000, filePosition: 38 }
    ])
  })

  it('freezes every move it returns', () => {
    const { moves } = parse('G1 X10\nG2 X20 I5 J0')
    expect(moves.map(move => Object.isFrozen(move))).toEqual([true, true])
  })
})

describe('parseGcode feed rate', () => {
  it('attaches no feed until one is given, then the last one given', () => {
    const { moves } = parse('G1 X10\nG1 X20 F1800\nG1 X30\nG1 X40 F900\nG1 X50')
    expect(moves.map(move => move.f)).toEqual([undefined, 1800, 1800, 900, 900])
    expect(moves[0]).not.toHaveProperty('f')
  })

  it('a feed-only line sets the feed for the next move', () => {
    const { moves } = parse('G1 F3000\nG1 X10')
    expect(moves).toEqual([{ x: 10, f: 3000, filePosition: 9 }])
  })

  it('an arc inherits the modal feed and can set its own', () => {
    const { moves } = parse('G1 X10 F1200\nG2 X20 I5 J0\nG3 X30 I5 J0 F600')
    expect(moves.map(move => move.f)).toEqual([1200, 1200, 600])
  })
})

describe('parseGcode positioning modes', () => {
  it('is absolute by default', () => {
    const { moves } = parse('G1 X10 Y10\nG1 X5 Y5')
    expect(moves).toEqual([
      { x: 10, y: 10, filePosition: 0 },
      { x: 5, y: 5, filePosition: 11 }
    ])
  })

  it('G91 makes X, Y and Z relative to where the toolhead is, returned as absolutes', () => {
    const { moves } = parse('G1 X10 Y10 Z2\nG91\nG1 X5 Y-2 Z0.5\nG1 X5')
    expect(moves.slice(1)).toEqual([
      { x: 15, y: 8, z: 2.5, filePosition: 18 },
      { x: 20, filePosition: 33 }
    ])
  })

  it('G90 goes back to absolute', () => {
    const { moves } = parse('G91\nG1 X10\nG1 X5\nG90\nG1 X7')
    expect(moves.map(move => move.x)).toEqual([10, 15, 7])
  })

  it('rounds relative positions to four decimals', () => {
    const { moves } = parse('G91\nG1 X0.123456\nG1 X0.00004')
    expect(moves.map(move => move.x)).toEqual([0.1235, 0.1235])
  })

  it('G92 in absolute mode redefines where the toolhead is', () => {
    const { moves } = parse('G1 X10 Y10\nG92 X100 Y100\nG91\nG1 X5 Y5')
    expect(moves[1]).toMatchObject({ x: 105, y: 105 })
  })

  it('G92 axes are ignored in relative mode', () => {
    const { moves } = parse('G1 X10\nG91\nG92 X100\nG1 X5')
    expect(moves.map(move => move.x)).toEqual([10, 15])
  })

  it('G92 with no axes changes nothing', () => {
    const { moves } = parse('G1 X10\nG92\nG90\nG1 X20')
    expect(moves.map(move => move.x)).toEqual([10, 20])
  })
})

describe('parseGcode extrusion modes', () => {
  it('is relative by default: E values are already deltas', () => {
    const { moves } = parse('G1 E5\nG1 E3\nG91\nG1 E-1')
    expect(moves.map(move => move.e)).toEqual([5, 3, -1])
  })

  it('M82 makes E absolute, returned as the delta from the last E', () => {
    const { moves } = parse('M82\nG1 X10 E10\nG1 X20 E15\nG1 X30 E15\nG1 X40 E12')
    expect(moves.map(move => move.e)).toEqual([10, 5, 0, -3])
  })

  it('M83 goes back to relative deltas', () => {
    const { moves } = parse('M82\nG1 E10\nM83\nG1 E2\nG1 E2')
    expect(moves.map(move => move.e)).toEqual([10, 2, 2])
  })

  it('M82 and G90 reset the absolute E counter (G90 also makes positioning absolute)', () => {
    const byM82 = parse('M82\nG1 E10\nM82\nG1 E3')
    expect(byM82.moves.map(move => move.e)).toEqual([10, 3])

    const byG90 = parse('M82\nG1 X10 E10\nG91\nG1 X5 E2\nG90\nG1 X99 E4')
    expect(byG90.moves.map(move => move.e)).toEqual([10, 2, 4])
    expect(byG90.moves.map(move => move.x)).toEqual([10, 15, 99])
  })

  it('G92 E redefines the absolute E counter', () => {
    const { moves } = parse('M82\nG1 E10\nG92 E20\nG1 E23\nG1 E23')
    expect(moves.map(move => move.e)).toEqual([10, 3, 0])
  })

  it('the modal counter does not carry across a re-parse', () => {
    const first = parse('M82\nG1 E10')
    const second = parse('G1 E10')
    expect(first.moves[0].e).toBe(10)
    expect(second.moves[0].e).toBe(10)
  })
})

describe('parseGcode arcs', () => {
  it('G2 is clockwise and G3 counter-clockwise, keeping I, J, K and R', () => {
    const { moves } = parse('G2 X20 Y0 I10 J0 E5\nG3 X0 Y0 R10 K2')
    expect(moves).toEqual([
      { x: 20, y: 0, i: 10, j: 0, e: 5, direction: 'clockwise', filePosition: 0 },
      { x: 0, y: 0, r: 10, k: 2, direction: 'counter-clockwise', filePosition: 20 }
    ])
  })

  it('an arc with only a centre still makes a move; an arc with no words makes none', () => {
    const { moves } = parse('G2 I5 J5\nG3\nG2')
    expect(moves).toEqual([{ i: 5, j: 5, direction: 'clockwise', filePosition: 0 }])
  })

  it('in relative mode the arc end is offset but I and J are not', () => {
    const { moves } = parse('G1 X10 Y10\nG91\nG2 X5 Y5 I2 J3')
    expect(moves[1]).toEqual({ x: 15, y: 15, i: 2, j: 3, direction: 'clockwise', filePosition: 15 })
  })

  it('absolute extrusion deltas apply to arcs too', () => {
    const { moves } = parse('M82\nG1 E10\nG2 X20 I5 J0 E14')
    expect(moves.map(move => move.e)).toEqual([10, 4])
  })
})

describe('parseGcode firmware retraction', () => {
  it('G10 and G11 retract and unretract by the default millimetre', () => {
    const { moves } = parse('G1 X10 E5\nG10\nG11')
    expect(moves.map(move => move.e)).toEqual([5, -1, 1])
    expect(moves[1]).not.toHaveProperty('z')
  })

  it('SET_RETRACTION sets the retract length and the unretract extra', () => {
    const { moves } = parse('SET_RETRACTION RETRACT_LENGTH=0.8 UNRETRACT_EXTRA_LENGTH=0.25\nG10\nG11')
    expect(moves.map(move => move.e)).toEqual([-0.8, 1.05])
  })

  it('a partial SET_RETRACTION leaves the other value as it was', () => {
    const { moves } = parse('SET_RETRACTION RETRACT_LENGTH=0.8 UNRETRACT_EXTRA_LENGTH=0.25\nSET_RETRACTION RETRACT_LENGTH=0.5\nG10\nG11')
    expect(moves.map(move => move.e)).toEqual([-0.5, 0.75])
  })

  it('M207 sets the retract length and the Z hop, applied around the current Z', () => {
    const { moves } = parse('G1 Z0.4\nM207 S0.5 Z0.2\nG10\nG11')
    expect(moves.slice(1)).toEqual([
      { e: -0.5, z: 0.6, filePosition: 23 },
      { e: 0.5, z: 0.4, filePosition: 27 }
    ])
  })

  it('M207 with no words changes nothing', () => {
    const { moves } = parse('M207\nG10')
    expect(moves).toEqual([{ e: -1, filePosition: 5 }])
  })
})

describe('parseGcode layers', () => {
  const gcode = [
    'G1 Z0.2 F1200',
    'G1 X10 Y10 E5',
    'SET_PRINT_STATS_INFO CURRENT_LAYER=2',
    'G1 Z0.4',
    'G1 X20 Y10',
    'G1 X30 Y10 E5',
    'G1 X40 Y10 E5',
    'SET_PRINT_STATS_INFO CURRENT_LAYER=3',
    'G1 Z0.6',
    'G1 X50 Y10 E5'
  ].join('\n')

  it('marks a layer at the first positive extrusion move after CURRENT_LAYER, pointing at the move before it', () => {
    const { layers } = parse(gcode)
    expect(layers).toEqual([
      { z: 0.4, move: 3, filePosition: gcode.indexOf('G1 X30') },
      { z: 0.6, move: 6, filePosition: gcode.indexOf('G1 X50') }
    ])
    expect(layers.every(layer => Object.isFrozen(layer))).toBe(true)
  })

  it('travel, zero and negative extrusion do not claim the new layer', () => {
    const text = [
      'G1 Z0.2',
      'SET_PRINT_STATS_INFO CURRENT_LAYER=2',
      'G1 X10 Y10',
      'G1 X20 Y10 E-1',
      'G1 E5',
      'G1 X30 Y10 E5'
    ].join('\n')
    const { layers } = parse(text)
    // The E-only move is the move before the first XY extrusion that claims it.
    expect(layers).toEqual([{ z: 0.2, move: 3, filePosition: text.indexOf('G1 X30') }])
  })

  it('SET_PRINT_STATS_INFO without CURRENT_LAYER marks no layer', () => {
    const { layers } = parse('SET_PRINT_STATS_INFO TOTAL_LAYER=9\nG1 X10 Y10 E5')
    expect(layers).toEqual([])
  })

  it('no SET_PRINT_STATS_INFO means no layers from the parser', () => {
    const { layers } = parse('G1 Z0.2\nG1 X10 Y10 E5\nG1 Z0.4\nG1 X20 Y10 E5')
    expect(layers).toEqual([])
  })

  it('the layer Z is where the toolhead is when the layer starts, G92 included', () => {
    const text = 'G1 X1\nG92 Z5\nSET_PRINT_STATS_INFO CURRENT_LAYER=1\nG1 X10 E5'
    const { layers } = parse(text)
    expect(layers).toEqual([{ z: 5, move: 0, filePosition: text.indexOf('G1 X10') }])
  })
})

describe('parseGcode parts', () => {
  it('reads EXCLUDE_OBJECT_DEFINE polygons into points', () => {
    const { parts } = parse('EXCLUDE_OBJECT_DEFINE NAME=a POLYGON=[[0,0],[10.5,0],[10.5,20]]\nG1 X1')
    expect(parts).toEqual([{ polygon: [{ x: 0, y: 0 }, { x: 10.5, y: 0 }, { x: 10.5, y: 20 }] }])
    expect(Object.isFrozen(parts[0])).toBe(true)
  })

  it('keeps several parts in order and ignores a define with no polygon', () => {
    const { parts } = parse([
      'EXCLUDE_OBJECT_DEFINE NAME=empty',
      'EXCLUDE_OBJECT_DEFINE POLYGON=[[1,2],[3,4]]',
      'EXCLUDE_OBJECT_DEFINE POLYGON=[[5,6]]'
    ].join('\n'))
    expect(parts).toEqual([
      { polygon: [{ x: 1, y: 2 }, { x: 3, y: 4 }] },
      { polygon: [{ x: 5, y: 6 }] }
    ])
  })
})

describe('parseGcode comments, empty and malformed lines', () => {
  it('strips semicolon comments and whole comment lines', () => {
    const { moves } = parse('; heading\nG1 X10 Y10 ; E99 X999\n; G1 X500\nG1 Y20')
    expect(moves).toEqual([
      { x: 10, y: 10, filePosition: 10 },
      { y: 20, filePosition: 42 }
    ])
  })

  it('empty and whitespace-only input has no moves, layers or parts', () => {
    for (const gcode of ['', '\n\n', '   \n\t\n; nothing here']) {
      const { moves, layers, parts } = parse(gcode)
      expect(moves).toEqual([])
      expect(layers).toEqual([])
      expect(parts).toEqual([])
    }
  })

  it('malformed lines are skipped, not fatal', () => {
    const { moves } = parse('hello world\nG\nG1\nG1 X\nX10\nG1 Xabc\nG1 X10 garbage')
    expect(moves).toEqual([{ x: 10, filePosition: 34 }])
  })

  it('handles leading whitespace and CRLF line endings', () => {
    const { moves } = parse('  G1 X10\r\n\tG1 Y20\r\n')
    expect(moves).toEqual([
      { x: 10, filePosition: 0 },
      { y: 20, filePosition: 10 }
    ])
  })
})

describe('parseGcode file positions and progress', () => {
  it('each move carries the offset of the start of its line', () => {
    const gcode = '; comment\n\nG1 X10\nG1 Y20 F1000'
    const { moves } = parse(gcode)
    expect(moves.map(move => move.filePosition)).toEqual([
      gcode.indexOf('G1 X10'),
      gcode.indexOf('G1 Y20')
    ])
  })

  it('always reports the final position at the end', () => {
    for (const gcode of ['', 'G1 X10', 'G1 X10\n', 'G1 X10\nG1 Y20\n\nG1 Z1']) {
      const { progress } = parse(gcode)
      expect(progress.at(-1)).toBe(gcode.length + 1)
    }
  })

  it('reports progress about every hundredth of the file', () => {
    const gcode = Array.from({ length: 100 }, () => 'G1 X1').join('\n')
    const { moves, progress } = parse(gcode)
    expect(moves).toHaveLength(100)
    expect(progress[0]).toBe(0)
    expect(progress[1]).toBe(6)
    expect(progress.at(-1)).toBe(gcode.length + 1)
    expect(progress).toHaveLength(101)
    expect([...progress].sort((a, b) => a - b)).toEqual(progress)
  })

  it('progress for a 200-line file steps by two lines', () => {
    const gcode = Array.from({ length: 200 }, () => 'G1 X1').join('\n')
    const { progress } = parse(gcode)
    expect(progress).toHaveLength(101)
    expect(progress[1]).toBe(12)
    expect(progress.at(-1)).toBe(gcode.length + 1)
  })
})
