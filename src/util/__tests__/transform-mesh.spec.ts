import { describe, expect, it } from 'vitest'
import { transformMesh } from '../transform-mesh'
import type { KlipperBedMesh } from '@/store/mesh/types'

function bedMesh (over: Partial<KlipperBedMesh> = {}): KlipperBedMesh {
  return {
    profile_name: 'fake-default',
    mesh_min: [0, 0],
    mesh_max: [100, 200],
    probed_matrix: [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9]
    ],
    ...over
  }
}

const empty = { coordinates: [], dimensions: [0, 0] as [number, number], min: 0, mid: 0, max: 0, range: 0 }

describe('transformMesh', () => {
  it('lays a 3x3 probed matrix out over the mesh area, row by row', () => {
    const out = transformMesh(bedMesh(), 'probed_matrix')
    expect(out.dimensions).toEqual([3, 3])
    expect(out.coordinates).toHaveLength(9)
    expect(out.coordinates[0].value).toEqual([0, 0, 1])
    expect(out.coordinates[1].value).toEqual([50, 0, 2])
    expect(out.coordinates[2].value).toEqual([100, 0, 3])
    expect(out.coordinates[3].value).toEqual([0, 100, 4])
    expect(out.coordinates[8].value).toEqual([100, 200, 9])
  })

  it('names each point by its place in the grid', () => {
    const out = transformMesh(bedMesh(), 'probed_matrix')
    expect(out.coordinates.map(c => c.name)).toEqual([
      'x1_y0', 'x2_y0', 'x3_y0',
      'x1_y1', 'x2_y1', 'x3_y1',
      'x1_y2', 'x2_y2', 'x3_y2'
    ])
  })

  it('reports the range, with the middle of the heights', () => {
    const out = transformMesh(bedMesh(), 'probed_matrix')
    expect({ min: out.min, mid: out.mid, max: out.max, range: out.range }).toEqual({ min: 1, mid: 5, max: 9, range: 8 })
  })

  it('puts the middle at zero when the heights straddle it', () => {
    const out = transformMesh(bedMesh({
      probed_matrix: [
        [-2, 0, 2],
        [-1, 0, 1],
        [0, 1, -1]
      ]
    }), 'probed_matrix')
    expect({ min: out.min, mid: out.mid, max: out.max, range: out.range }).toEqual({ min: -2, mid: 0, max: 2, range: 4 })
  })

  it('averages the middle when every height is below zero', () => {
    const out = transformMesh(bedMesh({
      probed_matrix: [
        [-9, -8, -7],
        [-6, -5, -4],
        [-3, -2, -1]
      ]
    }), 'probed_matrix')
    expect({ min: out.min, mid: out.mid, max: out.max, range: out.range }).toEqual({ min: -9, mid: -5, max: -1, range: 8 })
  })

  it('flattens every height to the middle when asked', () => {
    const out = transformMesh(bedMesh(), 'probed_matrix', true)
    expect(out.coordinates.map(c => c.value[2])).toEqual([5, 5, 5, 5, 5, 5, 5, 5, 5])
    expect(out.coordinates[0].value.slice(0, 2)).toEqual([0, 0])
    expect(out.coordinates[8].value.slice(0, 2)).toEqual([100, 200])
  })

  it('uses the mesh matrix when that is the one asked for', () => {
    const mesh = bedMesh({
      probed_matrix: [
        [9, 9, 9],
        [9, 9, 9],
        [9, 9, 9]
      ],
      mesh_matrix: [
        [1, 1, 1],
        [1, 1, 1],
        [1, 1, 1]
      ]
    })
    const out = transformMesh(mesh, 'mesh_matrix')
    expect(out.coordinates.map(c => c.value[2])).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1])
    expect(out.range).toBe(0)
  })

  it('spreads a non-square matrix over the area by its own counts', () => {
    const out = transformMesh(bedMesh({
      mesh_min: [10, 20],
      mesh_max: [70, 80],
      probed_matrix: [
        [0, 1, 2, 3],
        [4, 5, 6, 7],
        [8, 9, 10, 11]
      ]
    }), 'probed_matrix')
    expect(out.dimensions).toEqual([3, 4])
    expect(out.coordinates[0].value).toEqual([10, 20, 0])
    expect(out.coordinates[3].value).toEqual([70, 20, 3])
    expect(out.coordinates[4].value).toEqual([10, 50, 4])
    expect(out.coordinates[11].value).toEqual([70, 80, 11])
  })

  it.each([
    ['no matrix at all', bedMesh({ probed_matrix: undefined })],
    ['a matrix under three rows', bedMesh({ probed_matrix: [[1, 2, 3], [4, 5, 6]] })],
    ['a first row under three points', bedMesh({ probed_matrix: [[1, 2], [3, 4], [5, 6]] })],
    ['an empty first row', bedMesh({ probed_matrix: [[], [1, 2, 3], [1, 2, 3]] })],
    ['no mesh minimum', bedMesh({ mesh_min: undefined })],
    ['no mesh maximum', bedMesh({ mesh_max: undefined })]
  ] as const)('is empty with %s', (_label, mesh) => {
    expect(transformMesh(mesh, 'probed_matrix')).toEqual(empty)
  })

  it('is empty when the asked-for matrix is the missing one', () => {
    const mesh = bedMesh({ mesh_matrix: undefined })
    expect(transformMesh(mesh, 'mesh_matrix')).toEqual(empty)
    expect(transformMesh(mesh, 'probed_matrix').coordinates).toHaveLength(9)
  })
})
