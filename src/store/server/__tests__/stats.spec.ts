import { expect, it } from 'vitest'
import { defaultState } from '../state'
import { getters } from '../getters'
import { mutations } from '../mutations'

it('keeps the temperature and throttle flags without mirroring the chart history in Vuex', () => {
  const state = defaultState()
  const sample = { cpu_usage: 12, memory: 1, time: 100 }
  mutations.setMoonrakerStats(state, { moonraker_stats: [sample], cpu_temp: 40, throttled_state: { bits: 0, flags: [] } })
  mutations.setMoonrakerStats(state, { moonraker_stats: sample, cpu_temp: 42 })
  mutations.setMoonrakerStats(state, { throttled_state: { bits: 1 } })
  expect(state.cpu_temp).toBe(42)
  expect(state.throttled_state).toEqual({ bits: 1, flags: [] })
  expect(state).not.toHaveProperty('moonraker_stats')
  expect(getters).not.toHaveProperty('getProcessStats')
})
