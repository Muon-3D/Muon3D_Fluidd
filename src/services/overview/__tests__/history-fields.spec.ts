import { expect, it } from 'vitest'
import { retainedSamples } from '../timeline'

it('looks up each history column once even for a full temperature store', () => {
  const temperatures = Array.from({ length: 1200 }, (_, i) => i)
  const reads: Record<string, number> = {}
  const sensor = new Proxy({ temperatures, powers: [0, 0.7], speeds: [0.5], targets: [100, 101] }, {
    get (fields, key: string) {
      reads[key] = (reads[key] ?? 0) + 1
      return Reflect.get(fields, key)
    }
  })
  const rows = retainedSamples({ extruder: sensor }, 1200000, 1200)
  expect(rows).toHaveLength(1200)
  expect(rows[0]).toEqual({ date: new Date(1000), extruder: 0 })
  expect(rows[1198]).toEqual({ date: new Date(1199000), extruder: 1198, extruderPower: 0, extruderTarget: 100 })
  expect(rows[1199]).toEqual({ date: new Date(1200000), extruder: 1199, extruderPower: 0.7, extruderSpeed: 0.5, extruderTarget: 101 })
  expect(reads).toEqual({ temperatures: 1, targets: 1, powers: 1, speeds: 1 })
})

it('aligns the ends of unequal histories, keeping finite samples and only real targets', () => {
  const history = {
    extruder: { temperatures: [15, 20, Infinity, 19], targets: [30, Number.NaN, 32, 33, 34], powers: [false, null, 1] },
    temperature_probe: { temperatures: [11, 12], targets: [80] },
    temperature_sensor: { temperatures: [null, 17], targets: [18] },
    other: { speeds: [1] }
  }
  expect(retainedSamples(history, 5000, 2.9)).toEqual([
    { date: new Date(4000), extruderTarget: 33, temperature_probe: 11 },
    { date: new Date(5000), extruder: 19, extruderTarget: 34, extruderPower: 1, temperature_probe: 12, temperature_sensor: 17 }
  ])
  expect(retainedSamples(history, 5000, 0)).toEqual([])
  expect(retainedSamples({}, 5000, 1200)).toEqual([])
})
