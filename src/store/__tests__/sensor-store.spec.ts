import { expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { SocketActions } from '@/api/socketActions'
import { FiltersPlugin } from '@/plugins/filters'

it('starts without asking for the removed dashboard sensor list', async () => {
  const list = vi.spyOn(SocketActions, 'serverSensorsList').mockResolvedValue(undefined)
  try {
    await store.dispatch('server/initComponents', { components: ['sensor'] })
    expect(list).not.toHaveBeenCalled()
    expect(store.hasModule('sensors')).toBe(false)
  } finally {
    list.mockRestore()
  }
})

it('accepts stray sensor messages while the printer temperature feed remains live', async () => {
  const original = Vue.$colorset
  Vue.use(FiltersPlugin)
  Vue.$colorset = { next: () => '' } as never
  const errors = vi.spyOn(console, 'error')
  const key = 'temperature_sensor aux'
  try {
    store.commit('printer/setSocketNotify', { key, payload: { temperature: 25 } })
    expect(store.getters['printer/getSensors']).toContainEqual(expect.objectContaining({ key, temperature: 25 }))
    await store.dispatch('sensors/onSensorsList', { sensors: { aux: { values: {} } } })
    await store.dispatch('socket/notifySensorUpdate', { aux: { temperature: 99 } })
    expect(store.getters['printer/getSensors']).toContainEqual(expect.objectContaining({ key, temperature: 25 }))
    store.commit('printer/setSocketNotify', { key, payload: { temperature: 27 } })
    expect(store.getters['printer/getSensors']).toContainEqual(expect.objectContaining({ key, temperature: 27 }))
    expect(errors).not.toHaveBeenCalled()
    expect(store.state).not.toHaveProperty('sensors')
  } finally {
    errors.mockRestore()
    Vue.$colorset = original
    store.commit('printer/setReset')
  }
})
