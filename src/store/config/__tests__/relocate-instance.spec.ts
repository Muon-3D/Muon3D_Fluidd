import { afterEach, describe, expect, it } from 'vitest'
import { defaultState } from '../state'
import { mutations } from '../mutations'
import type { InstanceConfig } from '../types'

const A = 'aaaa1111'.repeat(8)
const B = 'bbbb2222'.repeat(8)

function saved (apiUrl: string, fields: Partial<InstanceConfig> = {}): InstanceConfig {
  return { name: apiUrl, apiUrl, socketUrl: `${apiUrl.replace(/^http/, 'ws')}/websocket`, active: false, ...fields }
}

function relocate (instances: InstanceConfig[], apiUrl: string, changes: Partial<InstanceConfig>) {
  const state = defaultState()
  state.instances = instances
  mutations.setRelocateInstance(state, { apiUrl, changes })
  return state.instances
}

const toNew = { apiUrl: 'http://192.168.1.40', socketUrl: 'ws://192.168.1.40/websocket' }

afterEach(() => {
  localStorage.clear()
})

describe('setRelocateInstance', () => {
  it('moves a saved printer to its new address', () => {
    const list = relocate([saved('http://192.168.1.37', { endpointId: A })], 'http://192.168.1.37', toNew)
    expect(list).toEqual([expect.objectContaining({ apiUrl: 'http://192.168.1.40', endpointId: A })])
  })

  it('drops the moving entry when the new address is saved already for the same printer', () => {
    const list = relocate(
      [saved('http://192.168.1.37', { endpointId: A }), saved('http://192.168.1.40', { endpointId: A })],
      'http://192.168.1.37', toNew)
    expect(list.map(i => i.apiUrl)).toEqual(['http://192.168.1.40'])
  })

  it('keeps another printer saved at the new address: two printers can share one (KAN-9809)', () => {
    // Printer A answers at the address printer B was saved at. B may be at another hotspot that hands out the same
    // addresses, so B's entry is never removed as stale.
    const list = relocate(
      [saved('http://192.168.1.37', { name: 'A', endpointId: A }), saved('http://192.168.1.40', { name: 'B', endpointId: B })],
      'http://192.168.1.37', toNew)
    expect(list.map(i => [i.name, i.apiUrl, i.endpointId])).toEqual([
      ['A', 'http://192.168.1.40', A],
      ['B', 'http://192.168.1.40', B]
    ])
  })

  it('keeps the other printer even when Fluidd is connected through it', () => {
    const list = relocate(
      [saved('http://192.168.1.37', { endpointId: A }), saved('http://192.168.1.40', { endpointId: B, active: true })],
      'http://192.168.1.37', toNew)
    expect(list.map(i => [i.apiUrl, i.endpointId, i.active])).toEqual([['http://192.168.1.40', A, false], ['http://192.168.1.40', B, true]])
  })

  it('drops an old entry with no id when its printer is saved at the new address beside another printer', () => {
    const state = defaultState()
    state.instances = [
      saved('http://192.168.1.40', { name: 'B', endpointId: B }),
      saved('http://192.168.1.40', { name: 'A', endpointId: A }),
      saved('http://192.168.1.37', { name: 'old' })
    ]
    mutations.setRelocateInstance(state, { apiUrl: 'http://192.168.1.37', sameAs: '', changes: { ...toNew, endpointId: A } })
    expect(state.instances.map(i => [i.name, i.apiUrl])).toEqual([['B', 'http://192.168.1.40'], ['A', 'http://192.168.1.40']])
  })
})
