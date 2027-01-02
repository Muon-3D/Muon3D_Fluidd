import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { mutations } from '@/store/printer/mutations'
import { HeaterHistory, heaterText, liveHeater } from '../heater'

describe('heater observations', () => {
  it('retains a hot sample received while no tile was mounted and isolates printers and heaters', () => {
    const state = { printer: {} }
    const store = { state: { printer: state }, getters: {} }
    const update = (key: string, temperature: number) => mutations.setSocketNotify(state, { key, payload: { target: 0, temperature } })
    update('extruder', 51)
    update('extruder', 49)
    update('heater_bed', 49)
    expect(liveHeater(store, 'extruder').status).toBe('cooling')
    expect(liveHeater(store, 'heater_bed').status).toBe('off')
    state.printer = {}
    update('extruder', 49)
    expect(liveHeater(store, 'extruder').status).toBe('off')
  })

  it('does not reuse active cooling, invalid targets or old samples as evidence', () => {
    const history = new HeaterHistory()
    const read = (temperature: number, target: number | null, stale = false) => history.read('bed', { temperature, target, stale })
    expect(read(60, 55).status).toBe('cooling')
    expect(read(49, 0).status).toBe('off')
    expect(read(51, null).status).toBe('unknown')
    expect(read(51, 0, true)).toMatchObject({ temperature: null, old: 51, status: 'unknown' })
    expect(read(49, 0).status).toBe('off')
    expect(read(55, 0).status).toBe('cooling')
    expect(read(NaN, 0).status).toBe('unknown')
    expect(read(49, 0).status).toBe('cooling')
  })

  it('translates through the current locale and ships each word in every catalogue', () => {
    const r = new HeaterHistory().read('bed', { temperature: 51, target: 0 })
    expect(heaterText({ $i18n: { t: key => key } }, r).label).toBe('app.heater_state.cooling')
    for (const file of readdirSync('src/locales').filter(f => f.endsWith('.yaml'))) {
      const section = readFileSync(`src/locales/${file}`, 'utf8').replace(/\r\n/g, '\n').split('  heater_state:\n')[1]?.split(/\n {2}\S/)[0]
      for (const key of ['unknown', 'old', 'cooling', 'heating', 'holding', '"off"', 'noPlate', 'hot', 'chamber', 'nozzle', 'bed']) {
        expect(section, file).toMatch(new RegExp(`    ${key}: ".+"`))
      }
    }
  })
})

it('does not revive a retained reading on a reconnect that omits that sensor', () => {
  const state = { printer: { heaters: { available_heaters: ['extruder'] }, extruder: { temperature: 21, target: 0 } } }
  const store = { state: { printer: state }, getters: {} }
  mutations.setReadingsStale(state, true)
  mutations.setSocketNotify(state, { key: 'extruder', payload: { target: 0 } })
  mutations.setReadingsStale(state, false)
  expect(liveHeater(store, 'extruder')).toMatchObject({ status: 'unknown', temperature: null, old: 21 })
  mutations.setSocketNotify(state, { key: 'extruder', payload: { temperature: 21 } })
  expect(liveHeater(store, 'extruder').status).toBe('off')
})

it('does not show cached heat as live when the API is disconnected', () => {
  const state = { printer: { printer: { heater_bed: { temperature: 39, target: 0 } } } }
  expect(liveHeater({ state, getters: { 'socket/getApiConnected': false } }, 'heater_bed')).toMatchObject({ status: 'unknown', temperature: null, old: 39 })
})

it('uses the reported plate first, falling back only for an M1 bed at or below -20', () => {
  const read = (temperature: number, muon: boolean, extra = {}, key = 'heater_bed') => {
    const printer = { [key]: { temperature, target: 0 }, ...extra }
    return heaterText({}, liveHeater({ state: { printer: { printer } }, getters: { 'server/isMuonPrinter': muon } }, key)).text
  }
  const removed = { bed_removal_detector: { bedRemoved: true } }
  expect(read(23, true, removed)).toBe('No plate')
  expect(read(23, true, { m1_machine: { conditions: { plate: 'absent' } } })).toBe('No plate')
  expect(read(-25, true, { ...removed, m1_machine: { conditions: { plate: 'present' } } })).toBe('-25.0° Off')
  expect(read(-25, true, { bed_removal_detector: { bedRemoved: false } })).toBe('-25.0° Off')
  expect(read(-20, true)).toBe('No plate')
  expect(read(-25, true)).toBe('No plate')
  expect(read(-19.99, true)).toBe('-20.0° Off')
  expect(read(-25, false)).toBe('-25.0° Off')
  expect(read(-25, true, {}, 'extruder')).toBe('-25.0° Off')
  expect(read(-25, true, { ...removed, readingsStale: true })).toContain('Old -25.0°')
})

it('shows heat without guessing direction for a chamber warmed by the bed', () => {
  const history = new HeaterHistory()
  for (const key of ['heater_generic chamber_heater', 'chamber']) {
    const read = (temperature: number, target = 0) => heaterText({}, history.read(key, { temperature, target })).text
    expect(read(50)).toBe('50.0° Hot')
    expect(read(53)).toBe('53.0° Hot')
    expect(read(49)).toBe('49.0° Hot')
    expect(read(48)).toBe('48.0° Off')
    expect(read(53, 70)).toBe('53.0° Heating')
  }
})
