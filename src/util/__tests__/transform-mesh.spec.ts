import { describe, expect, it } from 'vitest'
import { transformMesh } from '../transform-mesh'
import type { KlipperBedMesh } from '@/store/mesh/types'

function bedMesh (over: Partial<KlipperBedMesh> = {}): KlipperBedMesh {
  return {
    profile_name: 'default',
    mesh_min: [0, 0],
    mesh_max: [100, 200],
    probed_matrix: [
      [0.25, 0, -0.25],
      [0.5, 0.125, -0.125],
      [-0.5, 0.375, 0.75]
    ],
    ...over
  }
}

describe('transformMesh', () => {
  it('places a 3x3 matrix on the mesh bounds, row by row, with its extremes and mid', () => {
    const out = transformMesh(bedMesh(), 'probed_matrix')

    expect(out.dimensions).toEqual([3, 3])
    expect(out.coordinates).toEqual([
      { name: 'x1_y0', value: [0, 0, 0.25] },
      { name: 'x2_y0', value: [50, 0, 0] },
      { name: 'x3_y0', value: [100, 0, -0.25] },
      { name: 'x1_y1', value: [0, 100, 0.5] },
      { name: 'x2_y1', value: [50, 100, 0.125] },
      { name: 'x3_y1', value: [100, 100, -0.125] },
      { name: 'x1_y2', value: [0, 200, -0.5] },
      { name: 'x2_y2', value: [50, 200, 0.375] },
      { name: 'x3_y2', value: [100, 200, 0.75] }
    ])
    expect(out.min).toBe(-0.5)
    expect(out.max).toBe(0.75)
    expect(out.mid).toBe(0)
    expect(out.range).toBe(1.25)
  })

  it('uses the matrix it is asked for', () => {
    const mesh = bedMesh({
      mesh_matrix: [
        [1, 1, 1],
        [1, 1, 1],
        [1, 1, 1]
      ]
    })

    const out = transformMesh(mesh, 'mesh_matrix')

    expect(out.coordinates.map(c => c.value[2])).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1])
    expect(out).toMatchObject({ min: 1, max: 1, mid: 1, range: 0 })
  })

  it('takes the mid between the extremes when the mesh does not straddle zero', () => {
    const positive = transformMesh(bedMesh({
      probed_matrix: [
        [0.25, 0.5, 0.375],
        [0.25, 0.5, 0.375],
        [0.25, 0.5, 0.375]
      ]
    }), 'probed_matrix')
    expect(positive).toMatchObject({ min: 0.25, max: 0.5, mid: 0.375, range: 0.25 })

    const negative = transformMesh(bedMesh({
      probed_matrix: [
        [-0.5, -0.25, -0.375],
        [-0.5, -0.25, -0.375],
        [-0.5, -0.25, -0.375]
      ]
    }), 'probed_matrix')
    expect(negative).toMatchObject({ min: -0.5, max: -0.25, mid: -0.375, range: 0.25 })
  })

  it('flattens every height to the mid when asked, keeping the positions', () => {
    const out = transformMesh(bedMesh({
      probed_matrix: [
        [0.25, 0.5, 0.375],
        [0.25, 0.5, 0.375],
        [0.25, 0.5, 0.375]
      ]
    }), 'probed_matrix', true)

    expect(out.coordinates.map(c => c.value)).toEqual([
      [0, 0, 0.375], [50, 0, 0.375], [100, 0, 0.375],
      [0, 100, 0.375], [50, 100, 0.375], [100, 100, 0.375],
      [0, 200, 0.375], [50, 200, 0.375], [100, 200, 0.375]
    ])
  })

  it('spaces a 4-row matrix by its own row count', () => {
    const out = transformMesh(bedMesh({
      mesh_min: [10, 20],
      mesh_max: [70, 110],
      probed_matrix: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0]
      ]
    }), 'probed_matrix')

    expect(out.dimensions).toEqual([4, 3])
    expect(out.coordinates.map(c => c.value[1])).toEqual([20, 20, 20, 50, 50, 50, 80, 80, 80, 110, 110, 110])
    expect(out.coordinates.map(c => c.value[0])).toEqual([10, 40, 70, 10, 40, 70, 10, 40, 70, 10, 40, 70])
  })

  it.each([
    ['no matrix for the key', bedMesh({ probed_matrix: undefined })],
    ['a matrix under 3 rows', bedMesh({ probed_matrix: [[0, 0, 0], [0, 0, 0]] })],
    ['a first row under 3 wide', bedMesh({ probed_matrix: [[0, 0], [0, 0], [0, 0]] })],
    ['no mesh_min', bedMesh({ mesh_min: undefined })],
    ['no mesh_max', bedMesh({ mesh_max: undefined })]
  ])('returns an empty, zeroed mesh for %s', (label, mesh) => {
    expect(transformMesh(mesh, 'probed_matrix'), label).toEqual({
      coordinates: [],
      dimensions: [0, 0],
      min: 0,
      mid: 0,
      max: 0,
      range: 0
    })
  })
})
