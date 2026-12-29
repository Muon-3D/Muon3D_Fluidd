import Vue from 'vue'
import Vuex from 'vuex'
import { expect, it } from 'vitest'
import { getters as charts } from '../charts/getters'
import { getters as spoolman } from '../spoolman/getters'
import { getters as version } from '../version/getters'

Vue.use(Vuex)

it('exposes samples, legend choices and server retention through the chart namespace', () => {
  const state = { chart: [{ value: 42 }], selectedLegends: { bed: false } }
  const store = new Vuex.Store({
    getters: { 'server/getConfig': () => ({ data_store: { temperature_store_size: 45 } }) },
    modules: { charts: { namespaced: true, state, getters: charts } }
  })
  expect(store.getters['charts/getChartData']).toBe(state.chart)
  expect(store.getters['charts/getSelectedLegends']).toBe(state.selectedLegends)
  expect(store.getters['charts/getChartRetention']).toBe(45)
  expect(Object.keys(charts)).toHaveLength(3)
})

it('finds the selected spool through the registered getters as selection changes', () => {
  const state = { activeSpool: 2, connected: true, availableSpools: [{ id: 1 }, { id: 2 }] }
  const store = new Vuex.Store({ modules: { spoolman: { namespaced: true, state, getters: spoolman } } })
  expect(store.getters['spoolman/getAvailableSpools']).toBe(state.availableSpools)
  expect(store.getters['spoolman/getAvailable']).toBe(2)
  expect(store.getters['spoolman/getActiveSpool']).toBe(state.availableSpools[1])
  state.activeSpool = 3
  expect(store.getters['spoolman/getActiveSpool']).toBeUndefined()
  expect(Object.keys(spoolman)).toHaveLength(3)
})

it('reports available updates, honors notification settings and returns a separate response list', () => {
  const general = { enableVersionNotifications: true }
  const state = { version_info: { ui: { name: 'ui', version: '1.0.0-beta.1', remote_version: '1.0.0' } }, responses: ['ok'] }
  const store = new Vuex.Store({
    modules: {
      config: { state: { uiSettings: { general } } },
      version: { namespaced: true, state, getters: version }
    }
  })
  expect(store.getters['version/hasUpdate']('ui')).toBe(true)
  expect(store.getters['version/hasUpdates']).toBe(true)
  general.enableVersionNotifications = false
  expect(store.getters['version/hasUpdates']).toBe(false)
  const responses = store.getters['version/getResponses']
  expect(responses).toEqual(state.responses)
  expect(responses).not.toBe(state.responses)
  expect(Object.keys(version)).toHaveLength(3)
})
