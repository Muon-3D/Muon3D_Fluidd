import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SetupPartsDialog from '../SetupPartsDialog.vue'
import { clearPending, needParts, partsGate } from '@/services/setup-anim/gate'

vi.mock('@/api/socketActions', () => ({ SocketActions: { printerPrintCancel: vi.fn(), printerPrintStart: vi.fn() } }))

// KAN-13018: a question about starting a print goes stale when the printer does.
describe('the question after a part is fitted', () => {
  afterEach(() => clearPending())

  function show () {
    const state = Vue.observable({
      socket: { open: true },
      printer: { printer: { m1_machine: { missing: { print: ['plate_absent'] }, gate: null, activity: 'idle' } as any } },
      printerState: 'ready'
    })
    const start = vi.fn()
    needParts(state.printer.printer, 'print', start)
    const wrapper = shallowMount(SetupPartsDialog, {
      mocks: { $store: { state, getters: Object.defineProperty({}, 'printer/getPrinterState', { get: () => state.printerState }) } }
    })
    const vm = wrapper.vm as any
    const fit = async () => { state.printer.printer.m1_machine = { missing: { print: [] }, gate: null, activity: 'idle' }; await Vue.nextTick() }
    return { vm, state, start, fit }
  }

  it('starts only on the press', async () => {
    const { vm, start, fit } = show()
    await fit()
    expect(vm.ready).toBe(true)
    expect(start).not.toHaveBeenCalled()
    vm.goAhead()
    expect(start).toHaveBeenCalledOnce()
  })

  it.each([
    ['the printer has become busy', (s: any) => { s.printerState = 'printing' }],
    ['the link has dropped', (s: any) => { s.socket.open = false }],
    ['filament has run out', (s: any) => { s.printer.printer.m1_machine = { missing: { print: ['filament_absent'] }, gate: null } }]
  ])('sends nothing when %s since the question appeared', async (_, change) => {
    const { vm, state, start, fit } = show()
    await fit()
    change(state)
    await Vue.nextTick()
    expect(vm.ready).toBe(false)
    vm.goAhead()
    expect(start).not.toHaveBeenCalled()
  })

  it('is gone for good once the link dropped', async () => {
    const { state, fit } = show()
    await fit()
    state.socket.open = false
    await Vue.nextTick()
    expect(partsGate.pending).toBeNull()
  })
})
