import Vue from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { settingsPrinter } from '../printer'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { cloudState } from '@/services/muon-cloud/state'

vi.mock('@/services/muon-cloud/state', async () => {
  const { default: Vue } = await import('vue')
  return { cloudState: Vue.observable({ activePrinterId: 'unrelated' }) }
})

describe('settings printer', () => {
  it('follows the active endpoint through aliases and invalidates both legs of a synchronous switch', () => {
    const apiUrl = 'http://192.168.1.50'
    const a = { apiUrl, active: true, endpointId: 'ABC' }
    const b = { apiUrl, active: false, endpointId: 'def' }
    const alias = { ...a, apiUrl: 'http://boxwood.local', endpointId: 'abc' }
    const config = Vue.observable({ apiUrl, instances: [b, a, alias] })
    const store = { state: { config } }
    const first = settingsPrinter(store)
    expect(first.endpointId).toBe('abc')
    config.apiUrl = alias.apiUrl
    expect(settingsPrinter(store)).toBe(first)
    config.apiUrl = apiUrl
    b.active = true
    const second = settingsPrinter(store)
    expect(second.endpointId).toBe('def')
    b.active = false
    expect(settingsPrinter(store).generation).toBe(first.generation + 2)
    expect(first.current()).toBe(false)
    expect(second.current()).toBe(false)
  })

  it('tracks the managed EndpointId and survives destruction of the first consumer', () => {
    const store = { state: { config: { apiUrl: MANAGED_API_URL } } }
    const vm = new Vue({ computed: { printer: () => settingsPrinter(store) } })
    const first = vm.printer
    vm.$destroy()
    cloudState.activePrinterId = 'OTHER'
    expect(first.current()).toBe(false)
    expect(settingsPrinter(store).endpointId).toBe('other')
  })
})
