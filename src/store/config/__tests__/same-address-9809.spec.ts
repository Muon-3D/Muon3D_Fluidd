import { afterEach, describe, expect, it } from 'vitest'
import { defaultState } from '../state'
import { mutations } from '../mutations'
import type { InitConfig, InstanceConfig } from '../types'

// KAN-9809: saved printers were found by address alone, so two printers saved at one address (two laptop hotspots both
// hand out 192.168.137.x) were one printer to the store: opening Smew renamed Newt's entry, and removing Smew removed Newt.
const NEWT = '1b2c3d4e'.repeat(8)
const SMEW = '9f8e7d6c'.repeat(8)
const AT = 'http://192.168.137.5'

const saved = (name: string, endpointId?: string, active = false): InstanceConfig =>
  ({ name, apiUrl: AT, socketUrl: 'ws://192.168.137.5/websocket', active, ...(endpointId ? { endpointId } : {}) })

function stateWith (instances: InstanceConfig[]) {
  const state = defaultState()
  state.instances = instances
  state.uiSettings = { ...state.uiSettings, general: { ...state.uiSettings.general, instanceName: 'Smew 9F8E' } }
  localStorage.setItem('appInstances', JSON.stringify(instances))
  return state
}

afterEach(() => { localStorage.clear() })

describe('setInitInstances with two printers saved at one address', () => {
  it('keeps a temporary open unsaved and saves once without activating a different printer', () => {
    const original = saved('Newt', NEWT, true)
    const state = stateWith([original])
    const smew = saved('Smew', SMEW, true)
    mutations.setInitInstances(state, { apiConfig: { ...smew, temporary: true } } as InitConfig)
    expect(JSON.parse(localStorage.appInstances)).toEqual([original])
    expect(state.instances.some(i => i.active)).toBe(false)
    mutations.setSaveInstance(state, smew)
    mutations.setSaveInstance(state, smew)
    expect(JSON.parse(localStorage.appInstances)).toEqual([original, { ...saved('Smew', SMEW), savedAt: expect.any(Number) }])
  })

  it('marks and names the one that opened, by its id, and leaves the other alone', () => {
    const state = stateWith([saved('Newt EAD9', NEWT, true), saved('Smew 9F8E', SMEW)])
    mutations.setInitInstances(state, { apiConfig: { ...saved('x', SMEW) } } as unknown as InitConfig)
    expect(state.instances.map(i => [i.name, i.active])).toEqual([['Newt EAD9', false], ['Smew 9F8E', true]])
  })

  it('adds the printer as its own entry when every entry at that address is another printer', () => {
    const state = stateWith([saved('Newt EAD9', NEWT, true)])
    mutations.setInitInstances(state, { apiConfig: { ...saved('x', SMEW) } } as unknown as InitConfig)
    expect(state.instances.map(i => [i.name, i.endpointId, i.active])).toEqual([['Newt EAD9', NEWT, false], ['Smew 9F8E', SMEW, true]])
  })

  it('still finds an entry by address when it opens with no id to go by', () => {
    const state = stateWith([saved('old', undefined, false)])
    mutations.setInitInstances(state, { apiConfig: { apiUrl: AT, socketUrl: 'ws://192.168.137.5/websocket' } } as unknown as InitConfig)
    expect(state.instances).toHaveLength(1)
    expect(state.instances[0].active).toBe(true)
  })
})

describe('setUpdateInstanceName and setRemoveInstance with two printers saved at one address', () => {
  it('update touches only the entry whose id it names', () => {
    const state = stateWith([saved('Newt EAD9', NEWT), saved('Smew 9F8E', SMEW)])
    mutations.setUpdateInstanceName(state, { apiUrl: AT, sameAs: SMEW, mdnsHost: 'smew.local' })
    expect(state.instances.map(i => i.mdnsHost)).toEqual([undefined, 'smew.local'])
    expect(state.instances.every(i => !('sameAs' in i))).toBe(true)
  })

  it('update with sameAs "" matches the entry that has no id yet', () => {
    const state = stateWith([saved('Newt EAD9', NEWT), saved('old')])
    mutations.setUpdateInstanceName(state, { apiUrl: AT, sameAs: '', endpointId: SMEW })
    expect(state.instances.map(i => i.endpointId)).toEqual([NEWT, SMEW])
  })

  it('update with no sameAs still goes by address, as before', () => {
    const state = stateWith([saved('old')])
    mutations.setUpdateInstanceName(state, { apiUrl: AT, name: 'renamed' })
    expect(state.instances[0].name).toBe('renamed')
  })

  it('removing Smew keeps Newt, and removing an entry with no id never takes a printer that has one', () => {
    const state = stateWith([saved('Newt EAD9', NEWT), saved('Smew 9F8E', SMEW)])
    mutations.setRemoveInstance(state, saved('Smew 9F8E', SMEW.toUpperCase()))
    expect(state.instances.map(i => i.endpointId)).toEqual([NEWT])
    mutations.setRemoveInstance(state, saved('anything'))
    expect(state.instances.map(i => i.endpointId)).toEqual([NEWT])
    mutations.setRemoveInstance(state, saved('Newt EAD9', NEWT))
    expect(state.instances).toEqual([])
  })

  it('removing an entry with no id leaves a sibling that has one, and takes the one without', () => {
    const state = stateWith([saved('Newt EAD9', NEWT), saved('old')])
    mutations.setRemoveInstance(state, saved('old'))
    expect(state.instances.map(i => i.endpointId)).toEqual([NEWT])
  })
})

describe('setRelocateInstance with two printers saved at one address', () => {
  const relocate = (state: ReturnType<typeof stateWith>, payload: Record<string, unknown>) =>
    mutations.setRelocateInstance(state, payload as never)

  it('moves only the entry whose id it names, even when the other one comes first', () => {
    const state = stateWith([saved('Smew 9F8E', SMEW, true), saved('Newt EAD9', NEWT)])
    relocate(state, { apiUrl: AT, sameAs: NEWT, changes: { apiUrl: 'http://192.168.137.7', socketUrl: 'ws://192.168.137.7/websocket' } })
    expect(state.instances.map(i => [i.name, i.apiUrl, i.active])).toEqual([
      ['Smew 9F8E', AT, true],
      ['Newt EAD9', 'http://192.168.137.7', false]
    ])
  })

  it('renames only the entry whose id it names', () => {
    const state = stateWith([saved('Newt EAD9', NEWT), saved('Smew 9F8E', SMEW, true)])
    relocate(state, { apiUrl: AT, sameAs: SMEW.toUpperCase(), changes: { name: 'Smew at the cafe' } })
    expect(state.instances.map(i => i.name)).toEqual(['Newt EAD9', 'Smew at the cafe'])
  })

  it('sameAs "" names the entry with no id yet, and does nothing when there is none', () => {
    const state = stateWith([saved('Newt EAD9', NEWT), saved('old')])
    relocate(state, { apiUrl: AT, sameAs: '', changes: { endpointId: SMEW } })
    expect(state.instances.map(i => i.endpointId)).toEqual([NEWT, SMEW])
    relocate(state, { apiUrl: AT, sameAs: '', changes: { name: 'nobody' } })
    expect(state.instances.map(i => i.name)).toEqual(['Newt EAD9', 'old'])
  })

  it('with no sameAs it still goes by address, as before', () => {
    const state = stateWith([saved('old')])
    relocate(state, { apiUrl: AT, changes: { name: 'renamed' } })
    expect(state.instances[0].name).toBe('renamed')
  })
})
