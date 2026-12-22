import { describe, expect, it } from 'vitest'
import parseGcode from '../parseGcode'

describe('parseGcode regressions', () => {
  it('keeps firmware retraction separate from the absolute extrusion counter', () => {
    const { moves } = parseGcode('M82\nG1 X10 E10\nG10\nG11\nG1 X20 E12', () => {})
    expect(moves.map(move => move.e)).toEqual([10, -1, 1, 2])
  })

  it('applies each firmware Z hop once under relative positioning', () => {
    const { moves } = parseGcode('G1 Z10\nM207 S0.5 Z2\nG91\nG10\nG11', () => {})
    expect(moves.map(move => move.z)).toEqual([10, 12, 10])
  })

  it('points the first layer to move zero when printing starts on the first move', () => {
    const gcode = 'SET_PRINT_STATS_INFO CURRENT_LAYER=1\nG1 X10 E5'
    const { layers } = parseGcode(gcode, () => {})
    expect(layers).toEqual([{ z: 0, move: 0, filePosition: gcode.indexOf('G1') }])
  })

  it.each([
    { args: 'POLYGON=notjson' },
    { args: 'POLYGON=null' },
    { args: 'POLYGON={}' },
    { args: 'POLYGON=[null]' },
    { args: 'POLYGON=[[1]]' },
    { args: 'POLYGON=\'[[1,"2"]]\'' },
    { args: 'NAME=a POLYGON=\'[[0,0],[10,0],[10,20]]' },
    { args: 'NAME=Dragon\'s_head POLYGON=[[1,2],[3,4],[5,6]]', recovered: [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }] }
  ])('keeps parsing after EXCLUDE_OBJECT_DEFINE $args', ({ args, recovered }) => {
    const gcode = [
      `EXCLUDE_OBJECT_DEFINE ${args}`,
      'G1 X10',
      'EXCLUDE_OBJECT_DEFINE POLYGON=[[0,0],[10,0],[10,20]]'
    ].join('\n')
    const { moves, parts } = parseGcode(gcode, () => {})
    const laterPart = { polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }] }

    expect(moves).toEqual([{ x: 10, filePosition: gcode.indexOf('G1') }])
    expect(parts).toEqual(recovered ? [{ polygon: recovered }, laterPart] : [laterPart])
  })
})
