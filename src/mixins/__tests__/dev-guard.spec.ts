import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/services/printer-pages', () => ({ activeSlug: () => null }))

// eslint-disable-next-line import/first
import DevGuardMixin from '../dev-guard'

function host (isMuon: boolean | null, devMode: unknown) {
  const Probe = Vue.extend({ mixins: [DevGuardMixin as never], render: h => h('i') })
  const store = {
    getters: { 'server/isMuonPrinter': isMuon },
    state: { printer: { printer: devMode === undefined ? {} : { muon_guard: { dev_mode: devMode } } }, config: { apiUrl: '' } }
  }
  return shallowMount(Probe, { mocks: { $store: store } }).vm as never as Record<string, any>
}

describe('DevGuardMixin', () => {
  it('locks dev-only commands on a Muon printer with no developer mode', () => {
    expect(host(true, false).devOnlyLocked).toBe(true)
    expect(host(null, false).devOnlyLocked).toBe(true)
    expect(host(true, undefined).devOnlyLocked).toBe(true)
  })

  it('unlocks them when the printer reports developer mode', () => {
    expect(host(true, true).devOnlyLocked).toBe(false)
  })

  it('never locks them on a printer known not to be Muon', () => {
    expect(host(false, false).devOnlyLocked).toBe(false)
    expect(host(false, undefined).devOnlyLocked).toBe(false)
  })

  it('shows the note the guard is locked with', () => {
    expect(host(true, false).devOnlyNote).toBe('Needs developer mode')
  })
})
