import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import ControlActions from '../ControlActions.vue'
import { panelStore, panelStubs, waits } from './panel-fixture'
import { cloudState } from '@/services/muon-cloud/state'
import ControlQuickCommands from '../ControlQuickCommands.vue'
import { takeAsked } from '@/services/system/restart'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
const open = vi.hoisted(() => ({ slug: 'mock' as string | null }))
vi.mock('@/services/printer-pages', async original => ({ ...await original<Record<string, unknown>>(), activeSlug: () => open.slug }))
afterEach(() => { socket.printerGcodeScript.mockClear(); cloudState.account = null; open.slug = 'mock' })

/** The way to the System page is fetched at the press (KAN-15204): once that and what follows it are done. */
const arrived = async () => {
  await vi.dynamicImportSettled()
  await new Promise(resolve => setTimeout(resolve, 0))
}

/** A router whose push arrives. */
const router = () => {
  const currentRoute = { path: '/', params: {} }
  return { currentRoute, push: vi.fn(async (path: string) => { currentRoute.path = path }) }
}

/** At rest and cold: the shared printer is warm, and a warm one is asked about on the System page (KAN-15200). */
const cold = [{ name: 'extruder', temperature: 24, target: 0 }, { name: 'heater_bed', temperature: 24, target: 0 }]

it('shows only unique actions on desktop and keeps Cool down in the phone menu (homing and Motors off are in the Move tile)', () => {
  const store = panelStore()
  const mountActions = (phone: boolean) => mount(ControlActions, { propsData: { phone }, mocks: { $store: store, $waits: waits, $route: { params: {} }, $confirm: vi.fn() }, stubs: panelStubs })
  const desktop = mountActions(false)
  expect(desktop.find('[data-tid="home-all"]').exists()).toBe(false)
  expect(desktop.find('[data-tid="cool-down"]').exists()).toBe(false)
  expect(desktop.find('[data-tid="motors-off"]').exists()).toBe(false)
  expect(desktop.find('summary').exists()).toBe(false)
  desktop.destroy()
  const phone = mountActions(true)
  expect(phone.find('[data-tid="home-all"]').exists()).toBe(false)
  expect(phone.find('[data-tid="cool-down"]').exists()).toBe(true)
  expect(phone.find('summary').exists()).toBe(true)
  phone.destroy()
})

it('refuses a SAVE_CONFIG confirmation completed after the signed-in account changed', async () => {
  const store = panelStore()
  const confirm = vi.fn().mockImplementation(async () => { cloudState.account = { id: 'other' } as any; return true })
  const wrapper = mount(ControlActions, { mocks: { $store: store, $waits: waits, $route: { params: {} }, $confirm: confirm }, stubs: panelStubs })
  await (wrapper.vm as any).sendTypedGcode('SAVE_CONFIG')
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  cloudState.account = null; wrapper.destroy()
})

it('offers a confirmed Save config with the mode off and refuses a print that starts during confirmation', async () => {
  const store = panelStore()
  store.getters['printer/getHeaters'] = cold
  store.state.printer.printer.configfile = { settings: {}, config: {}, save_config_pending: true }
  const confirm = vi.fn().mockImplementation(async () => { store.getters['printer/getPrinterState'] = 'printing'; return true })
  const wrapper = mount(ControlActions, { mocks: { $store: store, $waits: waits, $route: { params: { printer: 'mock' } }, $confirm: confirm }, stubs: panelStubs })
  const save = wrapper.find('[data-tid="save-config"]')
  await save.trigger('click'); await Promise.resolve(); await wrapper.vm.$nextTick()
  expect(confirm).toHaveBeenCalledTimes(1); expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('Not sent')
  store.getters['printer/getPrinterState'] = 'ready'; confirm.mockResolvedValue(true)
  await wrapper.vm.$nextTick(); await save.trigger('click'); await arrived()
  expect(socket.printerGcodeScript.mock.calls.map(c => c[0])).toEqual(['SAVE_CONFIG'])
  wrapper.destroy()
})

it('keeps motors locked while paused and offers recovery restarts without Klipper ready', async () => {
  const store = panelStore()
  store.getters['printer/getPrinterState'] = 'paused'
  const to = router()
  const push = to.push
  const confirm = vi.fn()
  const wrapper = mount(ControlActions, { mocks: { $store: store, $waits: waits, $route: { params: { printer: 'mock' } }, $confirm: confirm }, stubs: panelStubs })
  Object.defineProperty(wrapper.vm, '$router', { value: to })
  ;(wrapper.vm as any).motorsOff(); expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  store.getters['printer/getPrinterState'] = 'error'; store.getters['printer/getKlippyState'] = 'error'; store.getters['printer/getKlippyReady'] = false; store.getters['printer/getKlippyConnected'] = false
  await wrapper.vm.$nextTick()
  const firmware = wrapper.find('[data-tid="restart-firmware"]')
  expect(firmware.attributes('disabled')).toBeUndefined(); await firmware.trigger('click'); await arrived()
  expect(push).toHaveBeenCalledWith('/mock/system')
  expect(takeAsked(slug => slug === 'mock')).toBe('boards')
  expect(confirm).not.toHaveBeenCalled()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it.each([
  ['printing', ControlActions, 'restart-klipper', 'klipper'],
  ['printing', ControlActions, 'restart-firmware', 'boards'],
  ['printing', ControlQuickCommands, 'qc-FIRMWARE_RESTART', 'boards'],
  ['paused', ControlActions, 'restart-klipper', 'klipper'],
  ['hot', ControlActions, 'restart-klipper', 'klipper'],
  ['hot', ControlQuickCommands, 'qc-FIRMWARE_RESTART', 'boards'],
  ['ready', ControlActions, 'restart-klipper', 'klipper'],
  ['ready', ControlQuickCommands, 'qc-FIRMWARE_RESTART', 'boards'],
  ['loading', ControlActions, 'restart-firmware', 'boards']
] as const)('KAN-15200: %s, a restart from Muon3D Print leads to the System page\'s question (%#): nothing is asked or sent here', async (state, component, tid, row) => {
  const store = panelStore()
  if (state !== 'hot') { store.getters['printer/getHeaters'] = cold; store.getters['printer/getPrinterState'] = state }
  Object.assign(store.getters, { 'macros/getVisibleMacros': [], 'macros/getMacros': [] })
  const to = router()
  const push = to.push
  const confirm = vi.fn()
  const wrapper = mount(component as any, { mocks: { $store: store, $waits: waits, $route: { params: { printer: 'mock' } }, $confirm: confirm }, stubs: panelStubs })
  Object.defineProperty(wrapper.vm, '$router', { value: to })
  const button = wrapper.find(`[data-tid="${tid}"]`)
  expect(button.attributes('disabled')).toBeUndefined()
  expect(button.attributes('aria-disabled')).toBeUndefined()
  await button.trigger('click'); await arrived()
  expect(push).toHaveBeenCalledWith('/mock/system')
  expect(takeAsked(slug => slug === 'mock')).toBe(row)
  expect(confirm).not.toHaveBeenCalled()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it('without the right to control the printer they stay off', async () => {
  const store = panelStore()
  store.getters['auth/getAuthenticated'] = false
  const wrapper = mount(ControlActions, { mocks: { $store: store, $waits: waits, $route: { params: {} }, $confirm: vi.fn() }, stubs: panelStubs })
  for (const tid of ['restart-klipper', 'restart-firmware']) expect(wrapper.find(`[data-tid="${tid}"]`).attributes('disabled')).toBeDefined()
  wrapper.destroy()
})

it.each([
  [ControlActions, 'restart-klipper'],
  [ControlQuickCommands, 'qc-FIRMWARE_RESTART']
] as const)('KAN-15204: with the printer not known for certain a restart says so and goes nowhere (%#)', async (component, tid) => {
  open.slug = null
  const store = panelStore()
  store.state.config.apiUrl = 'https://muon-wt.invalid'
  Object.assign(store.getters, { 'macros/getVisibleMacros': [], 'macros/getMacros': [] })
  const push = vi.fn(async () => undefined)
  const wrapper = mount(component as any, { mocks: { $store: store, $waits: waits, $route: { params: { printer: 'mock' } }, $confirm: vi.fn() }, stubs: panelStubs })
  Object.defineProperty(wrapper.vm, '$router', { value: { push, currentRoute: { params: { printer: 'mock' } } } })
  await wrapper.find(`[data-tid="${tid}"]`).trigger('click'); await arrived()
  expect(wrapper.text()).toContain("Muon3D Print doesn't know which printer this is yet. Try again in a moment.")
  expect(push).not.toHaveBeenCalled()
  expect(takeAsked(() => true)).toBeNull()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})

it.each([
  [ControlActions, 'restart-klipper'],
  [ControlQuickCommands, 'qc-FIRMWARE_RESTART']
] as const)('KAN-15204: a System page that does not open is said where the restart was pressed (%#)', async (component, tid) => {
  const store = panelStore()
  Object.assign(store.getters, { 'macros/getVisibleMacros': [], 'macros/getMacros': [] })
  const wrapper = mount(component as any, { mocks: { $store: store, $waits: waits, $route: { params: { printer: 'mock' } }, $confirm: vi.fn() }, stubs: panelStubs })
  Object.defineProperty(wrapper.vm, '$router', { value: { push: vi.fn(async () => { throw new Error('Navigation aborted') }), currentRoute: { path: '/mock', params: {} } } })
  await wrapper.find(`[data-tid="${tid}"]`).trigger('click'); await arrived()
  expect(wrapper.text()).toContain("Muon3D Print couldn't open the System page. Try again.")
  expect(takeAsked(() => true)).toBeNull()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
  wrapper.destroy()
})
