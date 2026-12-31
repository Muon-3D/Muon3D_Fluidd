import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ControlQuickCommands from '../ControlQuickCommands.vue'
import { panelStore, panelStubs, waits } from './panel-fixture'
import { cloudState } from '@/services/muon-cloud/state'
import { recoveryState } from '@/services/recovery/state'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'alpha' }))

const WORDS = 'Klipper isn\'t running. Restart it under System, with "Restart Klipper service".'
const BUSY = 'Wait until the printer has finished and is no longer paused or busy.'
const LOADING = 'Wait for the printer status before restarting.'

afterEach(() => {
  vi.clearAllMocks()
  cloudState.account = null
  recoveryState.phase = 'idle'
})

/** Klipper not connected; `klippy` '' is the default after a load or a reconnect, not Moonraker's word. */
function show (printerState: string, klippy: string, before?: (store: any) => void) {
  const store = panelStore()
  store.getters['printer/getKlippyConnected'] = false
  store.getters['printer/getKlippyReady'] = false
  store.getters['printer/getKlippyState'] = klippy
  store.getters['printer/getPrinterState'] = printerState
  store.state.printer.printer.print_stats = { state: printerState.toLowerCase() }
  before?.(store)
  const confirm = vi.fn().mockResolvedValue(true)
  const push = vi.fn()
  const wrapper = mount(ControlQuickCommands, {
    mocks: { $store: store, $route: { params: { printer: 'alpha' } }, $router: { push }, $confirm: confirm, $waits: waits },
    stubs: panelStubs
  })
  return { wrapper, vm: wrapper.vm as any, store, confirm, push }
}

const firmware = '[data-tid="qc-FIRMWARE_RESTART"]'
const reasonOf = (wrapper: ReturnType<typeof show>['wrapper']) => wrapper.get(`${firmware} small`).text()

async function refused (t: ReturnType<typeof show>, words: string) {
  for (const gcode of ['RESTART', 'FIRMWARE_RESTART']) {
    expect(await t.vm.sendTypedGcode(gcode)).toBe(false)
    expect(t.vm.commandRefusal).toBe(words)
  }
  // Both commands can be typed. Only the firmware restart has a row here.
  await t.wrapper.get(firmware).trigger('click')
  expect(t.confirm).not.toHaveBeenCalled()
  expect(socket.printerGcodeScript).not.toHaveBeenCalled()
}

describe('Klipper restart words with Klipper not running', () => {
  it('KAN-15025 before Moonraker has said anything, a printing printer reads the words it always did', async () => {
    const t = show('printing', '')
    expect(reasonOf(t.wrapper)).toBe(BUSY)
    expect(t.wrapper.find('[data-tid="quick-system"]').exists()).toBe(false)
    await refused(t, `Not sent. ${BUSY}`)
    t.wrapper.destroy()
  })

  it('KAN-15025 before Moonraker has said anything, a loading printer reads the words it always did', async () => {
    const t = show('loading', '')
    expect(reasonOf(t.wrapper)).toBe(LOADING)
    expect(t.wrapper.find('[data-tid="quick-system"]').exists()).toBe(false)
    await refused(t, `Not sent. ${LOADING}`)
    t.wrapper.destroy()
  })

  it.each(['paused', 'printing'])('KAN-15025 disconnected and %s: still refused, with the way to System', async state => {
    const t = show(state, 'Disconnected')
    expect(reasonOf(t.wrapper)).toBe(WORDS)
    expect(t.wrapper.find('[data-tid="qc-RESTART"]').exists()).toBe(false)
    const row = t.wrapper.get(firmware)
    expect(row.element.tagName).toBe('DIV')
    expect(row.attributes('aria-disabled')).toBe('true')
    await refused(t, WORDS)
    const link = t.wrapper.find('[data-tid="quick-system"]')
    expect(link.text()).toBe('System')
    expect(link.attributes('href')).toBe('/alpha/system')
    await link.trigger('click')
    expect(t.push).toHaveBeenCalledWith('/alpha/system')
    t.wrapper.destroy()
  })

  it.each(['waiting', 'restarting'] as const)('KAN-15025 recovery %s: the words it always did, and the line keeps its room', async phase => {
    const t = show('printing', 'Disconnected')
    recoveryState.phase = phase
    await t.wrapper.vm.$nextTick()
    expect(reasonOf(t.wrapper)).toBe(BUSY)
    expect(t.wrapper.find('[data-tid="quick-system"]').exists()).toBe(false)
    expect(t.wrapper.get(`${firmware} small`).attributes('data-room')).toBe(WORDS)
    await refused(t, `Not sent. ${BUSY}`)
    t.wrapper.destroy()
  })

  it('KAN-15025 an update under way: the words it always did, no way to System', async () => {
    const t = show('printing', 'Disconnected', store => { store.state.version = { ...(store.state.version ?? {}), busy: true } })
    expect(t.vm.klipperNotRunning).toBe(false)
    expect(t.wrapper.find('[data-tid="quick-system"]').exists()).toBe(false)
    expect(t.vm.restartRefusal).toBe(`Not sent. ${BUSY}`)
    t.wrapper.destroy()
  })

  it('KAN-15025 the link to System opens System and presses nothing else', async () => {
    const t = show('paused', 'Disconnected')
    t.vm.commandRefusal = ''
    await t.wrapper.find('[data-tid="quick-system"]').trigger('click')
    expect(t.push).toHaveBeenCalledWith('/alpha/system')
    expect(t.vm.commandRefusal).toBe('')
    expect(t.confirm).not.toHaveBeenCalled()
    t.wrapper.destroy()
  })

  it('KAN-15025 somebody without control reads the words they always did', async () => {
    const t = show('printing', 'Disconnected')
    t.store.getters['auth/getAuthenticated'] = false
    await t.wrapper.vm.$nextTick()
    expect(reasonOf(t.wrapper)).toBe('Connect to a printer you can control first.')
    expect(t.wrapper.find('[data-tid="quick-system"]').exists()).toBe(false)
    expect(t.vm.restartRefusal).toBe('Not sent. Connect to a printer you can control first.')
    t.wrapper.destroy()
  })
})
