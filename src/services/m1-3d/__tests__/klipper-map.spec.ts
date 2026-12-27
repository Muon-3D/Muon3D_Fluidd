import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { ACCURATE_RIG, placeAccurate, plateTopAt } from '../klipper-map'
import { RESTING } from '../pose'
import { placementToNozzle } from '../drag-map'
import { NOZZLE, PART } from '../look/rig'
import { headBits } from '../look/fittings'
import { unpack } from '../look/shapes'

const pose = (x: number | null, y: number | null, z: number | null) => ({ x, y, z, led: false, progress: 0 })

describe('Klipper position to the accurate M1 state', () => {
  it('puts the head and the bed where the printer says, in the model\'s state', () => {
    // Home: X 0, Y 0 (plate left, back edge) and the tip touching the plate (Z 0).
    const home = placeAccurate(pose(0, 0, 0))
    expect(home.headX).toBeCloseTo((-100 - 0.6) / 102.2, 6)
    expect(home.headZ).toBeCloseTo((-90 + 2.05) / 89.95, 6)
    // Plate top = tip (-70.2) + 0 + glass 4.11; state counts from the lowest, -76.8, over 150.5.
    expect(home.z).toBeCloseTo((-70.2 + 4.11 + 76.8) / 150.5, 6)
  })

  it('is centred when the nozzle is over the middle of the plate', () => {
    const c = placeAccurate(pose(100, 90, 50))
    expect(c.headX).toBeCloseTo((0 - 0.6) / 102.2, 6)
    expect(c.headZ).toBeCloseTo(2.05 / 89.95, 6)
    expect(c.z).toBeCloseTo((-70.2 + 50 + 4.11 + 76.8) / 150.5, 6)
  })

  it('stops at the travel limits instead of running past them', () => {
    expect(placeAccurate(pose(-50, 0, 0)).headX).toBe(-1)
    expect(placeAccurate(pose(400, 0, 0)).headX).toBe(1)
    // Y 180 would put the nozzle at +90, the rig stops at +87.9.
    expect(placeAccurate(pose(0, 180, 0)).headZ).toBe(1)
    expect(placeAccurate(pose(0, -40, 0)).headZ).toBe(-1)
    expect(placeAccurate(pose(0, 0, 400)).z).toBe(1)
    expect(placeAccurate(pose(0, 0, -50)).z).toBe(0)
  })

  it('reaches each limit exactly at the rig\'s own end of travel', () => {
    expect(plateTopAt(1)).toBeCloseTo(73.7, 6)
    expect(plateTopAt(0)).toBeCloseTo(-76.8, 6)
    // X 199.4 puts the nozzle at 99.4; the rig goes to 102.8 only for an X past the plate.
    expect(placeAccurate(pose(202.8, 0, 0)).headX).toBe(1)
    expect(placeAccurate(pose(-1.6, 0, 0)).headX).toBe(-1)
  })

  it('draws an axis that is not homed at the model\'s resting pose', () => {
    const p = placeAccurate(pose(null, null, null))
    expect(p).toEqual({ headX: RESTING.headX, headZ: RESTING.headZ, z: RESTING.z })
  })
})

describe('the same places on the light model', () => {
  const file = inflateRawSync(readFileSync(resolve(__dirname, '../../../assets/m1/m1-look.bin')))
  const { verts, index, steps } = unpack(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer, () => false)
  const pos = new Int16Array(verts.buffer)
  const bits = headBits().verts
  const drawn = Array.from({ length: bits.length / 10 }, (_, i) => Array.from(bits.subarray(i * 10, i * 10 + 3)))
  const points = [...drawn, ...[...new Set(index)].filter(v => verts[v * 16 + 6] >> 4 === PART.head).map(v => [0, 1, 2].map(k => pos[v * 8 + k] * steps[0]))]
  const rest = ACCURATE_RIG

  it('has its nozzle tip where the map says it is, and nothing of the head above it', () => {
    expect(Math.max(...points.map(p => p[1]))).toBeCloseTo(rest.tipY, 0)
    const tip = points.filter(p => p[1] > rest.tipY - 0.3)
    for (const [k, at] of [[0, rest.nozzleX], [2, rest.nozzleZ]]) expect(tip.reduce((s, p) => s + p[k], 0) / tip.length).toBeCloseTo(at, 0)
    expect([NOZZLE.x, NOZZLE.y, NOZZLE.z]).toEqual([rest.nozzleX, rest.tipY, rest.nozzleZ].map(v => expect.closeTo(v, 1)))
  })

  it('stands the head and the plate where the printer says, and stops them at the ends of their ways', () => {
    for (const [x, y, z] of [[0, 0, 0], [100, 90, 50], [200, 0, 10], [20, 170, 120]]) {
      const placed = placeAccurate(pose(x, y, z))
      const tip = placementToNozzle(placed)
      expect(tip.x).toBeCloseTo(x - 100, 4)
      expect(tip.z).toBeCloseTo(y - 90, 4)
      expect(plateTopAt(placed.z)).toBeCloseTo(rest.tipY + z + rest.plateThickness, 3)
    }
    const far = placeAccurate(pose(500, 500, 500))
    expect(placementToNozzle(far)).toMatchObject({ x: expect.closeTo(102.8, 3), z: expect.closeTo(87.9, 3) })
    expect(plateTopAt(far.z)).toBeCloseTo(73.7, 3)
  })
})
