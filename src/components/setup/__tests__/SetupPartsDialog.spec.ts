import VueRouter from 'vue-router'
import Vue from 'vue'
import { mount, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SetupPartsDialog from '../SetupPartsDialog.vue'
import HeldPrintBar from '../HeldPrintBar.vue'
import { clearPending, needParts, partsGate } from '@/services/setup-anim/gate'
import { waitRanOut } from '@/services/setup-anim/question'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'

const post = vi.hoisted(() => vi.fn())
// The app's router, once loaded, puts its own $route on every component, over the one a test gives.
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { post } }))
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

// The printer's own question after a wait (KAN-13018, contract of 23 Dec).
describe('Is the plate empty?', () => {
  const said: string[] = []
  const hear = (m: { text?: string }) => { said.push(m.text ?? '') }
  const asking = (id: string, more = {}) => ({ asks_before_start: true, missing: { print: [] }, activity: 'waiting', gate: { action: 'print', state: 'confirm', missing: ['start_unconfirmed'], since: 1, file: 'parts/gear.gcode', confirm_id: id, ...more } })
  const waiting = () => asking('', { state: 'waiting', missing: ['plate_absent'], confirm_id: null })

  function show (machine: Record<string, unknown> | null, { control = true, route = { name: 'Control', params: {} } as Record<string, unknown> } = {}) {
    const state = Vue.observable({ config: { apiUrl: 'http://walnut.local' }, socket: { open: true }, printer: { printer: { m1_machine: machine, print_stats: { state: 'printing', message: '' } } as any } })
    const store = { state, getters: { 'config/getDisplayName': 'Walnut', 'socket/getConnectionState': true, 'socket/getApiConnected': true, 'auth/getAuthenticated': control } }
    const wrapper = mount(SetupPartsDialog, {
      mocks: { $store: store, $route: route },
      stubs: { 'v-dialog': { props: ['value'], template: '<div v-if="value"><slot /></div>' }, 'frame-icon': true }
    })
    const tid = (id: string) => wrapper.find(`[data-tid="${id}"]`)
    const bar = shallowMount(HeldPrintBar, { mocks: { $store: store } })
    return { wrapper, vm: wrapper.vm as any, state, tid, bar }
  }

  beforeEach(() => { EventBus.bus.$on('flashMessage', hear) })
  afterEach(() => {
    EventBus.bus.$off('flashMessage', hear)
    said.length = 0
    partsGate.closedHold = ''
    post.mockReset()
    vi.mocked(SocketActions.printerPrintCancel).mockClear()
  })

  it('is asked in the same pop-up once the part is fitted, with the printer and the file, and only the press answers it', async () => {
    const { wrapper, state, tid } = show(waiting())
    expect(wrapper.find('h2').text()).toBe('Fit this part first')
    state.printer.printer.m1_machine = asking('q-1')
    await Vue.nextTick()
    expect(wrapper.find('h2').text()).toBe('Is the plate empty?')
    expect(wrapper.find('.m3-dlg__eyebrow').text()).toBe('Walnut')
    expect(tid('print-confirm-line').text()).toBe('Everything is in place. gear.gcode')
    expect(post).not.toHaveBeenCalled()
    post.mockResolvedValue({})
    await tid('print-confirm-start').trigger('click')
    await tid('print-confirm-start').trigger('click')
    expect(post.mock.calls).toEqual([['/printer/print/confirm', { id: 'q-1' }]])
  })

  it('Cancel cancels the print', async () => {
    const { tid } = show(asking('q-1'))
    await tid('print-confirm-cancel').trigger('click')
    expect(SocketActions.printerPrintCancel).toHaveBeenCalledOnce()
    expect(post).not.toHaveBeenCalled()
  })

  it('somebody who may only watch sees it, can only close it, and sends nothing', async () => {
    const { wrapper, vm, tid } = show(asking('q-1'), { control: false })
    expect(tid('setup-parts-watching').text()).toBe('Someone who controls this printer can answer.')
    expect(wrapper.findAll('button').wrappers.map(b => b.attributes('data-tid'))).toEqual(['m3-dlg-close'])
    await vm.startHeldPrint()
    vm.cancelHeldPrint()
    expect(post).not.toHaveBeenCalled()
    expect(SocketActions.printerPrintCancel).not.toHaveBeenCalled()
    await tid('m3-dlg-close').trigger('click')
    expect(wrapper.find('h2').exists()).toBe(false)
  })

  it('closed, it is one press away, and a new question opens it again', async () => {
    const { vm, state, bar } = show(asking('q-1'))
    expect(bar.find('[data-tid="held-print-bar"]').exists()).toBe(false)
    vm.dismiss()
    await Vue.nextTick()
    expect(vm.open).toBe(false)
    expect(bar.text()).toContain('A print is waiting for an answer: is the plate empty?')
    await bar.find('[data-tid="held-print-show"]').trigger('click')
    expect(vm.open).toBe(true)
    vm.dismiss()
    state.printer.printer.m1_machine = asking('q-2')
    await Vue.nextTick()
    expect(vm.open).toBe(true)
  })

  it('is never shown over All printers, nor while the printer cannot be reached', async () => {
    expect(show(asking('q-1'), { route: { name: 'Printers', params: {} } }).vm.open).toBe(false)
    const { vm, state } = show(asking('q-1'))
    state.socket.open = false
    await Vue.nextTick()
    expect(vm.open).toBe(false)
  })

  it.each([
    [{ response: { data: { error: { message: 'That question is no longer open. Answer the one the printer shows now.' } } } }, 'That question is no longer open. Answer the one the printer shows now.'],
    [{ response: { data: { error: 'viewer_read_only' } } }, "The printer didn't take the answer. Try again, or cancel the print."],
    [new Error('timeout'), "The printer didn't answer. Check the printer, then try again."]
  ])('a yes that was not taken says why, and can be given again', async (error, words) => {
    post.mockRejectedValue(error)
    const { vm, tid } = show(asking('q-1'))
    await vm.startHeldPrint()
    await Vue.nextTick()
    expect(tid('print-confirm-refused').text()).toBe(words)
    expect(tid('print-confirm-start').attributes('disabled')).toBeUndefined()
    // The toast is left to the page that asked for one: this sentence is here.
    expect(said).toEqual([])
  })

  it.each([
    ['Not ready to print after 30 min: nobody confirmed that the plate is empty', "The print didn't start: nobody confirmed that the plate is empty."],
    ['Not ready to print after 30 min: Fit the build plate', "The print didn't start: something was still missing. Fit the build plate."]
  ])('when the wait runs out it says what was not done: %s', async (message, words) => {
    const { state } = show(asking('q-1'))
    state.printer.printer = { m1_machine: { gate: null, missing: { print: [] } }, print_stats: { state: 'error', message } }
    await Vue.nextTick()
    expect(said).toEqual([words])
  })

  it('a page opened afterwards does not say it again', async () => {
    const { state } = show(null)
    state.printer.printer = { m1_machine: { gate: null, missing: { print: [] } }, print_stats: { state: 'error', message: 'Not ready to print after 30 min: Fit the build plate' } }
    await Vue.nextTick()
    expect(said).toEqual([])
    expect(waitRanOut({ state: 'error', message: 'Move out of range' })).toBeNull()
  })
})
