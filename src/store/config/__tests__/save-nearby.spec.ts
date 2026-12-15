import { afterEach, expect, it } from 'vitest'
import { Globals } from '@/globals'
import { defaultState } from '../state'
import { mutations } from '../mutations'

const key = Globals.LOCAL_INSTANCES_STORAGE_KEY
afterEach(() => localStorage.removeItem(key))

it('saves a nearby printer once without switching or replacing an identity at the same address', () => {
  const state = defaultState()
  const current = { apiUrl: 'http://printer.local', socketUrl: 'ws://printer.local/websocket', name: 'Elm', active: true, endpointId: 'elm' }
  state.instances = [current]
  localStorage.setItem(key, JSON.stringify(state.instances))
  const nearby = { ...current, name: 'Ash', endpointId: 'ash' }
  mutations.setSaveNearbyInstance(state, nearby)
  mutations.setSaveNearbyInstance(state, { ...nearby, endpointId: 'ASH' })
  expect(state.instances).toEqual([current, { ...nearby, active: false }])
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(state.instances)
})
