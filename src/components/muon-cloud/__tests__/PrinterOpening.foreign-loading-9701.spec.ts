import { describe, it, expect, vi } from 'vitest'
import { createLocalVue, shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import Vuetify from 'vuetify'

import PrinterOpening from '../PrinterOpening.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { activationState } from '@/services/muon-cloud/activate'
import { foreignRegistry } from '@/services/foreign-printers/registry'

vi.mock('@/services/printer-pages', () => ({
  openPrinterAt: vi.fn(() => Promise.resolve()),
  printerPagesState: { missing: 'octo-1a2b' },
  resolveSlug: () => null,
  namesakeKeyFor: () => ''
}))
vi.mock('@/services/muon-cloud/presence-watch', () => ({ watchPresence: () => () => {} }))
vi.mock('@/services/muon-ble/pairing', () => ({ startPairing: vi.fn() }))

Vue.use(Vuetify)
const localVue = createLocalVue()

describe('PrinterOpening: a browser-only printer\'s address while the saved printers are loading (KAN-9701)', () => {
  it('does not say "No printer called ... here" until they have been read', () => {
    activationState.switching = null
    activationState.error = null
    const wrapper = shallowMount(PrinterOpening, { localVue, vuetify: new Vuetify(), propsData: { slug: 'octo-1a2b' } })
    const vm = wrapper.vm as unknown as { missing: boolean }
    foreignRegistry.loading = true
    expect(vm.missing).toBe(false)
    foreignRegistry.loading = false
    cloudState.ready = false
    expect(vm.missing).toBe(false)
    cloudState.ready = true
    activationState.switching = 'slow'
    expect(vm.missing).toBe(false)
    activationState.switching = null
    expect(vm.missing).toBe(true)
  })
})
