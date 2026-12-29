import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import MaintenanceCalibration from '../MaintenanceCalibration.vue'
import ProbeCard from '../ProbeCard.vue'
import MeshProfiles from '../MeshProfiles.vue'
import { panelStore, panelStubs, waits } from '@/components/control/__tests__/panel-fixture'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { httpClientActions } from '@/api/httpClientActions'
import { fresh } from '@/services/print-start/__tests__/fresh'
import { EventBus } from '@/eventBus'
import { answerParts, clearPending, partsGate } from '@/services/setup-anim/gate'
import { running } from '@/services/maintenance/running'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn(), printerQueryEndstops: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'mock' }))
// The gates ask the printer over the network; these tests are about the guards, not the gates.
vi.mock('@/services/gates', () => ({ gateState: { epoch: 0 }, valueFor: () => null, refreshCanManageAccess: vi.fn(), refreshGateDevMode: vi.fn() }))

function show (component: any = MaintenanceCalibration) {
  const store = panelStore()
  store.getters['printer/getHomedAxes'] = () => true
  Vue.set(store.state.printer.printer, 'muon_guard', { dev_mode: true })
  Vue.set(store.state.printer.printer, 'gcode', { commands: { BED_MESH_CALIBRATE: {}, PROBE_CALIBRATE: {}, SHAPER_CALIBRATE: {}, PID_CALIBRATE: {}, PROBE_ACCURACY: {} } })
  Vue.set(store.getters, 'printer/getSaveConfigPending', true)
  Vue.set(store.getters, 'printer/getSaveConfigPendingItems', {})
  store.getters['server/componentSupport'] = () => false
  store.getters['mesh/getBedMeshProfiles'] = [{ name: 'default', range: 0.1, active: false }]
  store.getters['printer/getProbe'] = { name: 'probe', last_query: false }
  store.getters['printer/getPrinterSettings'] = () => ({ z_offset: 0 })
  store.state.printer.printer.bed_mesh = { profile_name: 'default' }
  const route = Vue.observable({ params: { printer: 'mock' } })
  const confirm = vi.fn().mockResolvedValue(true)
  const wrapper = mount(component, {
    mocks: { $store: store, $waits: { ...waits, onSaveConfig: 'save', onQueryProbe: 'query', onProbeAccuracy: 'accuracy' }, $confirm: confirm, $route: route },
    computed: { isMobileViewport: () => false },
    stubs: { ...panelStubs, 'router-link': { template: '<a><slot /></a>' } }
  })
  return { wrapper, store, route, confirm, vm: wrapper.vm as any }
}
afterEach(() => { vi.clearAllMocks(); cloudState.account = null; cloudState.activePrinterId = null; cloudState.printers = []; printerTransportBinding.remote = false; running.check = null })

it.each(['route', 'account', 'connection', 'authority', 'busy', 'capability'])('refuses calibration after %s changes during confirmation', async change => {
  const { wrapper, vm, store, route, confirm } = show()
  confirm.mockImplementation(async () => {
    if (change === 'route') route.params.printer = 'other'
    if (change === 'account') cloudState.account = { id: 'other' } as any
    if (change === 'connection') store.getters['socket/getConnectionState'] = false
    if (change === 'authority') store.getters['auth/getAuthenticated'] = false
    if (change === 'busy') store.getters['printer/getPrinterState'] = 'busy'
    if (change === 'capability') store.state.printer.printer.gcode.commands = {}
    return true
  })
  await vm.runCheck(vm.checks.find((r: any) => r.id === 'shaper'))
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(running.check).toBeNull()
  wrapper.destroy()
})

it('sends calibration once and records nothing until changed reported results exist', async () => {
  const { wrapper, vm, store } = show()
  await vm.runCheck(vm.checks.find((r: any) => r.id === 'shaper'))
  expect(socket.printerGcodeScript.mock.calls.map(c => c[0])).toEqual(['SHAPER_CALIBRATE'])
  vm.recordIfDone()
  expect(store.dispatch.mock.calls.filter(c => c[0] === 'config/saveByPath')).toEqual([])
  store.getters['printer/getSaveConfigPendingItems'] = { input_shaper: { shaper_freq_x: '47.4' } }
  vm.recordIfDone()
  expect(store.dispatch).toHaveBeenCalledWith('config/saveByPath', expect.objectContaining({ value: expect.objectContaining({ shaper: expect.any(Number) }) }))
  wrapper.destroy()
})

it.each(['route', 'account', 'busy', 'connection', 'authority'])('refuses SAVE_CONFIG after %s changes in the shared confirmation', async change => {
  const { wrapper, vm, route, store, confirm } = show()
  confirm.mockImplementation(async () => {
    if (change === 'route') route.params.printer = 'other'
    if (change === 'account') cloudState.account = { id: 'other' } as any
    if (change === 'busy') store.getters['printer/getPrinterState'] = 'busy'
    if (change === 'connection') store.getters['socket/getConnectionState'] = false
    if (change === 'authority') store.getters['auth/getAuthenticated'] = false
    return true
  })
  await vm.saveResults()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it('confirms Save and restart once with the save wait', async () => {
  const { wrapper, vm, confirm } = show()
  await vm.saveResults()
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(confirm.mock.calls[0][1].buttonTrueText).toContain('Save')
  expect(socket.printerGcodeScript).toHaveBeenCalledWith('SAVE_CONFIG', 'save')
  wrapper.destroy()
})

it('keeps a probe query unknown until its response rather than claiming the cached open value', async () => {
  const { wrapper, vm, store } = show(ProbeCard)
  vm.query(); await Vue.nextTick()
  expect(wrapper.find('.probe__state:not(.probe__state--unknown)').exists()).toBe(false)
  expect(socket.printerGcodeScript).toHaveBeenCalledWith('QUERY_PROBE', 'query')
  store.state.console.console.push({ type: 'response', message: '// probe: TRIGGERED', time: Date.now() / 1000 })
  await Vue.nextTick()
  expect(wrapper.find('.probe__state').text()).toBe('Triggered: yes')
  wrapper.destroy()
})

it('ignores old probe responses from the same second and clears a reading on the next query', async () => {
  const { wrapper, vm, store } = show(ProbeCard)
  store.state.console.console.push({ type: 'response', message: '// probe: open', time: Math.floor(Date.now() / 1000) })
  vm.query(); await Vue.nextTick()
  expect(wrapper.find('.probe__state:not(.probe__state--unknown)').exists()).toBe(false)
  store.state.console.console.push({ type: 'response', message: '// probe: TRIGGERED', time: Math.floor(Date.now() / 1000) })
  await Vue.nextTick()
  expect(wrapper.find('.probe__state').text()).toBe('Triggered: yes')
  vm.query(); await Vue.nextTick()
  expect(wrapper.find('.probe__state:not(.probe__state--unknown)').exists()).toBe(false)
  wrapper.destroy()
})

it.each(['query', 'checkAccuracy'])('refuses probe %s after control is lost', async method => {
  const { wrapper, vm, store } = show(ProbeCard)
  store.getters['auth/getAuthenticated'] = false
  await vm[method]()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it('refuses probe motion after a printer switch in confirmation', async () => {
  const { wrapper, vm, route, confirm } = show(ProbeCard)
  confirm.mockImplementation(async () => { route.params.printer = 'other'; return true })
  await vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it.each(['load', 'remove', 'clear', 'saveAs'])('refuses profile %s after control is lost', async method => {
  const { wrapper, vm, store } = show(MeshProfiles)
  store.getters['auth/getAuthenticated'] = false
  await vm[method]('default')
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it('rejects a profile removal after an account switch in confirmation', async () => {
  const { wrapper, vm, confirm } = show(MeshProfiles)
  confirm.mockImplementation(async () => { cloudState.account = { id: 'other' } as any; return true })
  await vm.remove('default')
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it('dims the Probe and Profiles tiles and says why when control is lost', async () => {
  for (const component of [ProbeCard, MeshProfiles]) {
    const { wrapper, store } = show(component)
    expect(wrapper.find('.mtile--locked').exists()).toBe(false)
    store.getters['auth/getAuthenticated'] = false
    await Vue.nextTick()
    expect(wrapper.find('.mtile--locked').exists()).toBe(true)
    expect(wrapper.find('.mtile__lock').text().length).toBeGreaterThan(0)
    expect(wrapper.find('.mtile__body--locked').exists()).toBe(true)
    wrapper.destroy()
  }
})

it('names each confirmation for its row', async () => {
  const { wrapper, vm, confirm } = show()
  await vm.runCheck(vm.checks.find((r: any) => r.id === 'bedMesh'))
  await vm.runCheck(vm.checks.find((r: any) => r.id === 'shaper'))
  expect(confirm.mock.calls.map(c => c[1].title)).toEqual(['Bed mesh calibrate', 'Resonance test'])
  wrapper.destroy()
  const probe = show(ProbeCard)
  await probe.vm.checkAccuracy()
  expect(probe.confirm.mock.calls[0][1].title).toBe('Probe accuracy')
  probe.wrapper.destroy()
})

it('refuses Probe accuracy when the printer declares a notch but no notch height: never a low move to the middle', async () => {
  const { wrapper, vm, store } = show(ProbeCard)
  Vue.set(store.state.printer.printer, 'configfile', { settings: { bed_mesh: { no_go_region_1_min: '75, 0', no_go_region_1_max: '125, 34' } } })
  Vue.set(store.state.printer.printer, 'toolhead', { ...store.state.printer.printer.toolhead, position: [100, 10, 1, 0], homed_axes: 'xyz' })
  Vue.set(store.state.printer.printer, 'gcode_move', { ...store.state.printer.printer.gcode_move, gcode_position: [100, 10, 1, 0] })
  await vm.checkAccuracy()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it('checks parts before recording and sending a bed mesh', async () => {
  const { wrapper, vm, store } = show()
  Vue.set(store.state.printer.printer, 'm1_machine', { missing: { home_z: ['plate_absent'], home_xy: [] } })
  await vm.runCheck(vm.checks.find((r: any) => r.id === 'bedMesh'))
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(running.check).toBeNull()
  wrapper.destroy()
})

it.each(['probe', 'bedMesh', 'firstLayer', 'shaper', 'pid'])('uses one confirmation, one parts answer and one fresh read for %s', async id => {
  vi.useFakeTimers()
  const { wrapper, vm, store, confirm } = show(id === 'probe' ? ProbeCard : MaintenanceCalibration)
  try {
    const machine = { missing: { home_z: ['plate_absent'], home_xy: [] } }
    Vue.set(store.state.printer.printer, 'm1_machine', machine)
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: machine })
    const read = vi.spyOn(httpClientActions, 'get').mockResolvedValue(answer as never)
    if (id === 'probe') await vm.checkAccuracy()
    else await vm.runCheck(vm.checks.find((r: any) => r.id === id))
    expect(read).not.toHaveBeenCalled()
    expect(partsGate.pending).toMatchObject({ action: 'home', uncertain: true })
    const pending = partsGate.pending!
    machine.missing.home_z = []
    await Vue.nextTick()
    expect(socket.printerGcodeScript).not.toHaveBeenCalled()
    answerParts(pending, () => false)
    answerParts(pending, () => false)
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledOnce()
    expect(confirm).toHaveBeenCalledOnce()
    expect(socket.printerGcodeScript).toHaveBeenCalledOnce()
    if (id !== 'probe') expect(running.check?.id).toBe(id)
  } finally {
    wrapper.destroy()
    clearPending()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})

it.each(['probe', 'bedMesh'])('explains a newly reported sensor fault before %s and records no check', async id => {
  vi.useFakeTimers()
  const { wrapper, vm, store } = show(id === 'probe' ? ProbeCard : MaintenanceCalibration)
  try {
    Vue.set(store.state.printer.printer, 'm1_machine', { missing: { home_z: [] } })
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: { missing: { home_z: ['load_cell_fault'] } } })
    vi.spyOn(httpClientActions, 'get').mockResolvedValue(answer as never)
    const say = vi.spyOn(EventBus, '$emit')
    if (id === 'probe') await vm.checkAccuracy()
    else await vm.runCheck(vm.checks.find((r: any) => r.id === id))
    await vi.advanceTimersByTimeAsync(0)
    expect(socket.printerGcodeScript).not.toHaveBeenCalled()
    expect(running.check).toBeNull()
    expect(say).toHaveBeenCalledWith(expect.stringMatching(/load cell/i), expect.anything())
  } finally {
    wrapper.destroy()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
