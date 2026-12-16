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

it('keeps a temporary open out of storage and leaves the previous startup choice intact', () => {
  const state = defaultState()
  const saved = { apiUrl: 'http://elm.local', socketUrl: 'ws://elm.local/websocket', name: 'Elm', active: true }
  localStorage.setItem(key, JSON.stringify([saved]))
  const nearby = { apiUrl: 'http://ash.local', socketUrl: 'ws://ash.local/websocket', name: 'Ash', active: true }
  mutations.setInitInstances(state, { apiConfig: { ...nearby, temporary: true } })
  expect(state.instances).toEqual([{ ...saved, active: false }])
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual([saved])
  mutations.setSaveNearbyInstance(state, nearby)
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual([saved, { ...nearby, active: false }])
})

it('moves and ungroups only the selected printer and account at a shared address', () => {
  const state = defaultState()
  const elm = { apiUrl: 'http://printer.local', socketUrl: 'ws://printer.local/websocket', name: 'Elm', active: false, endpointId: 'elm' }
  const ash = { ...elm, name: 'Ash', endpointId: 'ash', localGroups: { bob: 'studio' } }
  state.instances = [elm, ash]
  localStorage.setItem(key, JSON.stringify([{ ...elm, active: true }, ash]))
  const move = (group: string) => mutations.setLocalGroup(state, { saved: [ash], accountId: 'alice', group })
  move('workshop')
  expect(state.instances[1].localGroups).toEqual({ bob: 'studio', alice: 'workshop' })
  expect(JSON.parse(localStorage.getItem(key)!)[0]).toEqual({ ...elm, active: true })
  move('ungrouped')
  expect(JSON.parse(localStorage.getItem(key)!)[1]).toEqual(ash)
})
