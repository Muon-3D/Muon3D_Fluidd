import VueRouter from 'vue-router'
import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SetupPartsDialog from '../SetupPartsDialog.vue'
import { clearPending, needParts, partsGate } from '@/services/setup-anim/gate'
import { SocketActions } from '@/api/socketActions'

vi.mock('@/api/socketActions', () => ({ SocketActions: { printerPrintCancel: vi.fn(), printerPrintStart: vi.fn() } }))

// KAN-13018: a question about starting a print goes stale when the printer does.
Vue.use(VueRouter)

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

  it('keeps the waiting print while the printer finishes its checks, then asks, and starts only on the press', async () => {
    const { vm, state, start } = show()
    const report = async (print: string[]) => {
      state.printer.printer.m1_machine = { missing: { print }, gate: null, activity: 'idle' }
      await Vue.nextTick()
    }
    for (const print of [['plate_absent'], ['plate_unknown'], ['bed_power_starting'], ['bed_power_starting', 'hotend_detecting'], ['hotend_detecting']]) {
      await report(print)
      expect(partsGate.pending).not.toBeNull()
      expect(start).not.toHaveBeenCalled()
      // Nothing is sent while a check is still running, even on a press.
      if (print.includes('bed_power_starting') || print.includes('hotend_detecting')) {
        expect(vm.ready).toBe(false)
        vm.goAhead()
        expect(start).not.toHaveBeenCalled()
      }
    }
    await report([])
    expect(vm.ready).toBe(true)
    expect(vm.open).toBe(true)
    expect(vm.ask.line).toBe('Start printing now? Check the plate is empty.')
    expect(partsGate.pending).not.toBeNull()
    expect(start).not.toHaveBeenCalled()
    expect(SocketActions.printerPrintStart).not.toHaveBeenCalled()
    vm.goAhead()
    expect(start).toHaveBeenCalledOnce()
  })

  it('lets the print go for a lasting reason, even during a check', async () => {
    const { state, start } = show()
    state.printer.printer.m1_machine = { missing: { print: ['bed_power_starting', 'filament_absent'] }, gate: null, activity: 'idle' }
    await Vue.nextTick()
    expect(partsGate.pending).toBeNull()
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

// The printer's own held print (review of #938).
describe('a print the printer is holding', () => {
  afterEach(() => clearPending())

  const gate = { action: 'print', missing: ['plate_absent', 'filament_absent'], since: 1 }
  const show = (machine: Record<string, unknown>, route: Record<string, unknown> = { name: 'Control', params: {} }) => {
    const state = Vue.observable({ socket: { open: true }, printer: { printer: { m1_machine: machine as any } } })
    // A real router: once vue-router is installed, `$route` cannot be mocked.
    const router = new VueRouter({ mode: 'abstract', routes: [{ path: '/', name: 'Control', component: {} }, { path: '/printers', name: 'Printers', component: {} }, { path: '/jobs', name: 'Jobs', component: {} }] })
    router.push({ name: route.name as string }).catch(() => {})
    const wrapper = shallowMount(SetupPartsDialog, { router, mocks: { $store: { state, getters: {} } } })
    return { vm: wrapper.vm as any, state }
  }
  const held = () => ({ missing: { print: [] }, gate: { ...gate }, activity: 'waiting' })

  it('can be closed, and comes back when what is missing changes', async () => {
    const { vm, state } = show(held())
    expect(vm.open).toBe(true)
    expect(vm.otherMissing).toEqual(['Load filament'])
    vm.dismiss()
    expect(vm.open).toBe(false)
    state.printer.printer.m1_machine = { missing: { print: [] }, gate: { ...gate, missing: ['filament_absent'] } }
    await Vue.nextTick()
    expect(vm.open).toBe(true)
  })

  it('is not shown over All printers, nor while the printer cannot be reached', async () => {
    expect(show(held(), { name: 'Printers', params: {} }).vm.open).toBe(false)
    const { vm, state } = show(held())
    state.socket.open = false
    await Vue.nextTick()
    expect(vm.open).toBe(false)
  })

  it('takes the place of a Home that was waiting here: nothing is asked while it holds', async () => {
    const machine = { missing: { home_z: ['plate_absent'], home_xy: [], print: [] }, gate: null, activity: 'idle' }
    const proceed = vi.fn()
    needParts({ m1_machine: machine }, 'home', proceed)
    const { vm, state } = show(machine)
    state.printer.printer.m1_machine = { missing: { home_z: ['plate_absent'], home_xy: [], print: ['plate_absent'] }, gate: { action: 'print', missing: ['plate_absent'], since: 2 } }
    await Vue.nextTick()
    expect(partsGate.pending).toBeNull()
    expect(vm.held).toBe(true)
    vm.goAhead()
    expect(proceed).not.toHaveBeenCalled()
  })

  it('a waiting print that lacks filament once its parts are on is let go', async () => {
    const machine = { missing: { print: ['plate_absent', 'filament_absent'] }, gate: null, activity: 'idle' }
    needParts({ m1_machine: machine }, 'print', vi.fn())
    const { vm, state } = show(machine, { name: 'Jobs', params: {} })
    expect(vm.otherMissing).toEqual(['Load filament'])
    state.printer.printer.m1_machine = { missing: { print: ['filament_absent'] }, gate: null, activity: 'idle' }
    await Vue.nextTick()
    expect(partsGate.pending).toBeNull()
  })
})
