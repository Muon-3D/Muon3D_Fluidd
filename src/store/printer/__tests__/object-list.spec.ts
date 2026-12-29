import { expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuex from 'vuex'
import { actions } from '../actions'
import { mutations } from '../mutations'
import { defaultState } from '../state'
import { SocketActions } from '@/api/socketActions'
import type { RootState } from '@/store/types'

vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null } }))
Vue.use(Vuex)

it('publishes large object lists in one mutation while keeping subscription keys and display order', async () => {
  const state = defaultState()
  const store = new Vuex.Store<RootState>({ modules: { printer: { namespaced: true, state, actions, mutations } } })
  const changes = vi.fn()
  const unsubscribe = store.subscribe(({ type }) => {
    if (type === 'printer/setPrinterObjectList') changes()
  })
  const subscribe = vi.spyOn(SocketActions, 'printerObjectsSubscribe').mockResolvedValue(undefined)
  try {
    const objects = Array.from({ length: 500 }, (_, i) => 'gcode_macro ITEM_' + i)
    const list = [...objects, 'menu entry', 'sensor group a', 'toolhead', 'toolhead']
    const keys = [...objects.map(k => k.replace(' ', '.')), 'menu.entry', 'sensor.group a', 'toolhead']
    await store.dispatch('printer/onPrinterObjectsList', { objects: list })
    expect(subscribe).toHaveBeenCalledOnce()
    expect(subscribe).toHaveBeenCalledWith(Object.fromEntries([...objects, 'sensor group a', 'toolhead'].map(k => [k, null])))
    expect(state.printer.objects).toEqual(keys)
    expect(changes).toHaveBeenCalledOnce()
    await store.dispatch('printer/onPrinterObjectsList', { objects: ['toolhead', 'fan', 'fan'] })
    expect(subscribe).toHaveBeenLastCalledWith({ toolhead: null, fan: null })
    expect(state.printer.objects).toEqual([...keys, 'fan'])
    store.commit('printer/setReset')
    expect(state.printer.objects).toEqual([])
  } finally {
    unsubscribe()
    subscribe.mockRestore()
  }
})
