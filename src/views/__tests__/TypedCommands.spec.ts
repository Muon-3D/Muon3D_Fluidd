import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import Console from '../Console.vue'
import ConsoleBox from '@/components/widgets/console/Console.vue'
import { SocketActions } from '@/api/socketActions'
import * as estop from '@/services/control/emergency-stop'
import { noteStopPressed } from '@/services/print-start/interrupt'
import { EventBus } from '@/eventBus'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { takeAsked } from '@/services/system/restart'

// The real module pulls in the app's UI library, which would replace these tests' own stand-in.
vi.mock('@/services/dev-mode/state', () => ({ knowDevMode: vi.fn(), showsErrorDetail: () => false }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: vi.fn(), printerEmergencyStop: vi.fn() } }))
const open = vi.hoisted(() => ({ slug: 'hazel-1234' as string | null }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => open.slug }))
vi.mock('@/services/muon-cloud/state', async () => {
  const Vue = (await import('vue')).default
  return { cloudState: Vue.observable({ account: null, activePrinterId: null, printers: [] }) }
})

const configfile = {
  settings: {
    'filament_switch_sensor loader': { insert_gcode: 'INSERT_FILAMENT_SENSOR' },
    'filament_motion_sensor runout': { insert_gcode: '' }
  }
}

function show (component: typeof Console, connected = true) {
  return shallowMount(component, {
    mocks: {
      $store: {
        state: { printer: { printer: { configfile } }, console: { console: [], commandHistory: [] }, config: { apiUrl: 'http://hazel.local', uiSettings: { general: {} } } },
        getters: { 'socket/getConnectionState': connected, 'socket/getApiConnected': connected, 'auth/getAuthenticated': true, 'printer/getKlippyReady': true, 'printer/getKlippyConnected': true, 'printer/getPrinterState': 'ready' },
        dispatch: vi.fn()
      },
      $vuetify: { breakpoint: { mdAndDown: false } },
      $confirm: vi.fn().mockResolvedValue(true)
    },
    stubs: { 'router-link': true, 'dynamic-scroller': { template: '<div />', methods: { scrollToBottom () {} } } }
  })
}

/** The page's router, so that a way to the System page can be seen. */
function routed (w: ReturnType<typeof show>) {
  const currentRoute = { path: '/' }
  const push = vi.fn(async (path: string) => { currentRoute.path = path })
  Object.defineProperty(w.vm, '$router', { value: { push, currentRoute } })
  return push
}

/** The row the System page was asked for, if it was. */
const asked = () => takeAsked(slug => slug === 'hazel-1234')

afterEach(async () => {
  takeAsked(() => true)
  open.slug = 'hazel-1234'
  vi.clearAllMocks()
  vi.restoreAllMocks()
  // Ends any words still being followed, so none of one test's are said in the next.
  estop.stopState.phase = 'idle'
  await Vue.nextTick()
  cloudState.account = null
  cloudState.activePrinterId = null
  cloudState.printers = []
  printerTransportBinding.remote = false
})

/** The stop ends as `state` says, with nothing really sent. */
function stopEnds (state: Partial<typeof estop.stopState>) {
  vi.spyOn(estop, 'openPrinter').mockReturnValue({ id: 'hazel', apiUrl: '', name: 'Hazel', store: null } as never)
  return vi.spyOn(estop, 'sendStop').mockImplementation(async () => {
    Object.assign(estop.stopState, { phase: 'failed', printerName: 'Hazel', trying: false, nothingSent: false, why: null, ...state })
    return 'failed'
  })
}

describe.each([Console])('typed batch submission', component => {
  it.each([
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0',
    'M105\nset_filament_sensor sensor="loader" enable=0 ; do not send any line',
    'N12 SET_FILAMENT_SENSOR SENSOR=loader ENABLE="+00"*42',
    'SET_FILAMENT_SENSOR SENSOR=runout ENABLE=1 SENSOR=loader ENABLE=0',
    'SET_FILAMENT_SENSOR SENSOR=missing ENABLE=0',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE='
  ])('refuses the whole unsafe batch and keeps it editable: %s', async command => {
    const wrapper = show(component)
    await wrapper.setData({ command })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(SocketActions.printerEmergencyStop).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe(command)
    expect(wrapper.find('[role="alert"]').text()).toContain('Not sent.')
    wrapper.destroy()
  })

  it.each(['M105', 'QUERY_FILAMENT_SENSOR SENSOR=loader', 'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=1', 'SET_FILAMENT_SENSOR SENSOR=runout ENABLE=0'])('sends a safe command exactly once: %s', async command => {
    const wrapper = show(component)
    await wrapper.setData({ command })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith(command, undefined)
    expect((wrapper.vm as Console).command).toBe('')
    wrapper.destroy()
  })

  it('refuses disconnected invocation even when a ready value is stale', async () => {
    const wrapper = show(component, false)
    await wrapper.setData({ command: 'M105' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe('M105')
    wrapper.destroy()
  })

  it('keeps an unknown-config sensor armed but permits enabling it', async () => {
    const wrapper = show(component)
    wrapper.vm.$store.state.printer.printer.configfile = undefined
    await wrapper.setData({ command: 'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    await wrapper.setData({ command: 'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=1' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })

  it.each(['viewer', undefined] as const)('refuses a cloud caller without control (%s)', async role => {
    const wrapper = show(component)
    wrapper.vm.$store.state.config.apiUrl = 'https://muon-cloud.invalid'
    cloudState.activePrinterId = 'hazel'
    cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role }]
    printerTransportBinding.remote = true
    await wrapper.setData({ command: 'M105' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('control')
    wrapper.destroy()
  })

  it('refuses unauthenticated direct invocation', async () => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['auth/getAuthenticated'] = false
    await wrapper.setData({ command: 'M105' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it.each(['printing', 'paused', 'busy'])('refuses SAVE_CONFIG while %s, in the same words', async state => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getPrinterState'] = state
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.vm.$confirm).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('Not sent. Wait until the printer has finished and is no longer paused or busy.')
    wrapper.destroy()
  })

  it('asks its own question before SAVE_CONFIG at rest', async () => {
    const wrapper = show(component)
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ title: 'Save the results?', buttonTrueText: 'Save and restart Klipper' }))
    wrapper.destroy()
  })

  it('rechecks busy state after the SAVE_CONFIG confirmation', async () => {
    const wrapper = show(component)
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      wrapper.vm.$store.getters['printer/getPrinterState'] = 'printing'
      return true
    })
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe('SAVE_CONFIG')
    wrapper.destroy()
  })

  it('refuses SAVE_CONFIG when the signed-in account changes during confirmation', async () => {
    const wrapper = show(component)
    cloudState.account = { id: 'account-before' } as typeof cloudState.account
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      cloudState.account = { id: 'account-after' } as typeof cloudState.account
      return true
    })
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe('SAVE_CONFIG')
    wrapper.destroy()
  })

  it('sends SAVE_CONFIG once when the confirmed account target is unchanged', async () => {
    const wrapper = show(component)
    cloudState.account = { id: 'account-before' } as typeof cloudState.account
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith('SAVE_CONFIG', undefined)
    wrapper.destroy()
  })

  it('rechecks the Klipper connection after confirming a mixed SAVE_CONFIG batch', async () => {
    const wrapper = show(component)
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      wrapper.vm.$store.getters['printer/getKlippyConnected'] = false
      return true
    })
    await wrapper.setData({ command: 'SAVE_CONFIG\nM105' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe('SAVE_CONFIG\nM105')
    wrapper.destroy()
  })

  it.each([
    ['disconnected', false, false, 'disconnected'],
    ['not ready', true, false, 'startup'],
    ['shutdown', false, false, 'shutdown']
  ] as const)('refuses SAVE_CONFIG when Klipper is %s', async (_case, connected, ready, state) => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getKlippyConnected'] = connected
    wrapper.vm.$store.getters['printer/getKlippyReady'] = ready
    wrapper.vm.$store.getters['printer/getKlippyState'] = state
    wrapper.vm.$store.getters['printer/getPrinterState'] = state === 'shutdown' ? 'loading' : 'ready'
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('Klipper must be running to save settings')
    wrapper.destroy()
  })

  it('sends SAVE_CONFIG once when Klipper is ready', async () => {
    const wrapper = show(component)
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith('SAVE_CONFIG', undefined)
    wrapper.destroy()
  })

  it('rechecks Klipper readiness after confirming SAVE_CONFIG', async () => {
    const wrapper = show(component)
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      wrapper.vm.$store.getters['printer/getKlippyReady'] = false
      return true
    })
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('Klipper must be running to save settings')
    wrapper.destroy()
  })

  it('refuses a mixed SAVE_CONFIG batch as a whole when Klipper is not ready', async () => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getKlippyReady'] = false
    wrapper.vm.$store.getters['printer/getKlippyState'] = 'startup'
    await wrapper.setData({ command: 'M105\nSAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('Klipper must be running to save settings')
    wrapper.destroy()
  })

  it('keeps tuning available during a print', async () => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getPrinterState'] = 'printing'
    await wrapper.setData({ command: 'M220 S90' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })
})

/** Klipper has shut down (or errored) while its last print state still says printing (KAN-2040). */
function showHalted (klippyState: 'Shutdown' | 'Error', printerState: 'printing' | 'busy' = 'printing') {
  const w = show(Console)
  Object.assign(w.vm.$store.getters, { 'printer/getKlippyReady': false, 'printer/getKlippyState': klippyState, 'printer/getPrinterState': printerState })
  return w
}

describe('after Klipper shuts down or errors (KAN-2040)', () => {
  it.each([['Shutdown', 'printing'], ['Error', 'busy']] as const)('leads FIRMWARE_RESTART and RESTART to the System page though the stale state says %s / %s', async (k, p) => {
    for (const [command, row] of [['FIRMWARE_RESTART', 'boards'], ['RESTART', 'klipper']] as const) {
      vi.clearAllMocks()
      const w = showHalted(k, p)
      const push = routed(w)
      await w.setData({ command })
      await (w.vm as Console).send()
      expect(push).toHaveBeenCalledWith('/hazel-1234/system')
      expect(asked()).toBe(row)
      expect(w.vm.$confirm).not.toHaveBeenCalled()
      expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
      w.destroy()
    }
  })

  it('sends STATUS without asking, and M112 also calls the emergency stop', async () => {
    const w = showHalted('Shutdown')
    await w.setData({ command: 'STATUS' })
    await (w.vm as Console).send()
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith('STATUS', undefined)
    await w.setData({ command: 'M112' })
    await (w.vm as Console).send()
    expect(SocketActions.printerEmergencyStop).toHaveBeenCalledTimes(1)
    w.destroy()
  })

  it.each(['G28\nM112', 'M112\nM24', 'SDCARD_PRINT_FILE FILENAME=a.gcode\nm112 ; stop'])('sends only the emergency stop for %j (KAN-14047)', async command => {
    const stop = stopEnds({ phase: 'stopped' })
    const w = showHalted('Shutdown')
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toContain('Only the emergency stop was sent.')
    w.destroy()
  })

  it.each(['M 112\nM24', 'M112.5\nSDCARD_PRINT_FILE FILENAME=a.gcode'])('sends only the emergency stop for %j, which the printer would not read as one', async command => {
    const stop = stopEnds({ phase: 'stopped' })
    const w = showHalted('Shutdown')
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toContain('Only the emergency stop was sent.')
    w.destroy()
  })

  it.each([
    ['no way sent it', { why: 'unreachable' as const, nothingSent: true }, 'Nothing was sent. Use the stop on the printer\'s screen if it shows one, or switch it off at the power.'],
    ['it was sent', { why: 'unconfirmed' as const }, 'Only the emergency stop was sent.'],
    ['the press is still under way', { why: 'unconfirmed' as const, trying: true, nothingSent: true }, 'Hazel: not confirmed yet. Still trying.']
  ])('says on the command line that %s', async (_, state, words) => {
    stopEnds(state)
    const w = showHalted('Shutdown')
    await w.setData({ command: 'M112' })
    await (w.vm as Console).send()
    expect(w.find('[role="alert"]').text()).toContain(words)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })

  it('ends the command line\'s words with "not confirmed" when the notice is put away, with no toast', async () => {
    stopEnds({ why: 'unconfirmed', trying: true })
    const toast = vi.spyOn(EventBus, '$emit')
    const w = showHalted('Shutdown')
    await w.setData({ command: 'M112' })
    await (w.vm as Console).send()
    expect(w.find('[role="alert"]').text()).toContain('Hazel: not confirmed yet. Still trying.')
    estop.stopState.phase = 'idle'
    await Vue.nextTick()
    await Vue.nextTick()
    expect(w.find('[role="alert"]').text()).toContain('Hazel: not confirmed. Check the printer.')
    expect(toast).not.toHaveBeenCalled()
    w.destroy()
  })

  it.each(['G28', 'M105', 'FIRMWARE_RESTART 1', '; G28'])('refuses %j and says which commands work', async command => {
    const w = showHalted('Shutdown')
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toContain('Only FIRMWARE_RESTART, RESTART, STATUS and M112 work until it restarts.')
    w.destroy()
  })

  it('says "stopped with an error" for an error state', async () => {
    const w = showHalted('Error')
    await w.setData({ command: 'G28' })
    await (w.vm as Console).send()
    expect(w.find('[role="alert"]').text()).toContain('Klipper has stopped with an error.')
    w.destroy()
  })
})

/** Every way the printer can be. */
const STATES = [
  ['idle', {}],
  ['printing', { 'printer/getPrinterState': 'printing' }],
  ['paused', { 'printer/getPrinterState': 'paused' }],
  ['busy', { 'printer/getPrinterState': 'busy' }],
  ['hot', { 'printer/getHeaters': [{ name: 'extruder', temperature: 215, target: 215 }] }],
  ['loading', { 'printer/getPrinterState': 'loading' }],
  ['Klipper halted', { 'printer/getKlippyReady': false, 'printer/getKlippyState': 'Shutdown', 'printer/getPrinterState': 'printing' }],
  ['Klipper not connected', { 'printer/getKlippyReady': false, 'printer/getKlippyConnected': false, 'printer/getKlippyState': 'disconnected', 'printer/getPrinterState': 'loading' }]
] as const

const RESTARTS = [
  ['RESTART', 'klipper'],
  ['FIRMWARE_RESTART', 'boards'],
  ['restart ; again\n; a note', 'klipper'],
  ['RESTART\nFIRMWARE_RESTART', 'boards']
] as const

describe('KAN-15204: a typed restart is the System page\'s question', () => {
  function inState (state: Record<string, unknown>) {
    const w = show(Console)
    for (const [key, value] of Object.entries(state)) Vue.set(w.vm.$store.getters, key, value)
    return w
  }

  it.each(STATES.flatMap(([name, state]) => RESTARTS.map(([command, row]) => [name, command, row, state] as const)))('while %s, %j leads there for %s: nothing is asked or sent here', async (_, command, row, state) => {
    const w = inState(state)
    const push = routed(w)
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(asked()).toBe(row)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect((w.vm as Console).command).toBe('')
    expect(w.find('[role="alert"]').exists()).toBe(false)
    w.destroy()
  })

  it.each(['RESTART', 'FIRMWARE_RESTART'])('without the right to control the printer %s is not sent and leads nowhere', async command => {
    const w = show(Console)
    const push = routed(w)
    w.vm.$store.getters['auth/getAuthenticated'] = false
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(w.find('[role="alert"]').text()).toContain('Not sent. Connect to a printer you can control first.')
    expect(push).not.toHaveBeenCalled()
    expect(asked()).toBeNull()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })

  const MIXED = ['RESTART\nG28', 'FIRMWARE_RESTART\nSAVE_CONFIG', 'G28\nFIRMWARE_RESTART', 'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0\nRESTART']

  it.each(STATES.flatMap(([name, state]) => MIXED.map(command => [name, command, state] as const)))('while %s, %j is refused whole', async (_, command, state) => {
    const w = inState(state)
    const push = routed(w)
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(w.find('[role="alert"]').text()).toBe('Not sent. Send the restart on its own.')
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(asked()).toBeNull()
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect((w.vm as Console).command).toBe(command)
    w.destroy()
  })

  it.each(['M112', 'M112\nRESTART', 'FIRMWARE_RESTART\nM112'])('%j is the stop at once, never a question', async command => {
    const stop = stopEnds({ phase: 'stopped' })
    const w = inState({ 'printer/getPrinterState': 'printing' })
    const push = routed(w)
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
    expect(asked()).toBeNull()
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })
})

describe('KAN-15204: a typed restart before the printer has a name', () => {
  function typed (apiUrl: string) {
    open.slug = null
    const wrapper = show(Console)
    wrapper.vm.$store.state.config.apiUrl = apiUrl
    const currentRoute = { path: '/', params: { printer: 'hazel-1234' } }
    const push = vi.fn(async (path: string) => { currentRoute.path = path })
    Object.defineProperty(wrapper.vm, '$router', { value: { push, currentRoute } })
    return { wrapper, push, vm: wrapper.vm as Console }
  }

  it('leads to the question when the printer is known for certain', async () => {
    const { wrapper, push, vm } = typed('http://hazel.local')
    await wrapper.setData({ command: 'RESTART' })
    await vm.send()
    expect(push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(takeAsked(() => false, Date.now(), 'http://hazel.local')).toBe('klipper')
    expect(vm.command).toBe('')
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('keeps the line and says why when it is not known', async () => {
    const { wrapper, push, vm } = typed('https://muon-wt.invalid')
    expect(await (vm as any).sendTypedGcode('RESTART')).toBe(false)
    await wrapper.setData({ command: 'RESTART' })
    await vm.send()
    expect(vm.command).toBe('RESTART')
    expect(wrapper.find('[role="alert"]').text()).toContain("Muon3D Print doesn't know which printer this is yet. Try again in a moment.")
    expect(push).not.toHaveBeenCalled()
    expect(takeAsked(() => true)).toBeNull()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    wrapper.destroy()
  })
})

describe('KAN-15204: a typed restart and the page change', () => {
  it('turned away: the line is kept, and says why', async () => {
    const wrapper = show(Console)
    const push = routed(wrapper)
    push.mockImplementation(async () => { throw new Error('Navigation aborted') })
    const vm = wrapper.vm as Console
    expect(await (vm as any).sendTypedGcode('RESTART')).toBe(false)
    expect((vm as any).commandRefusal).toBe("Muon3D Print couldn't open the System page. Try again.")
    await wrapper.setData({ command: 'RESTART' })
    await vm.send()
    expect(vm.command).toBe('RESTART')
    expect(asked()).toBeNull()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('the account changes while the way to the System page loads: nothing is asked for, and it says why', async () => {
    const wrapper = show(Console)
    const push = routed(wrapper)
    const sent = (wrapper.vm as any).sendTypedGcode('RESTART')
    cloudState.account = { id: 'account-after' } as typeof cloudState.account
    expect(await sent).toBe(false)
    expect((wrapper.vm as any).commandRefusal).toBe('Not sent. The selected printer or account changed. Try again.')
    expect(push).not.toHaveBeenCalled()
    expect(asked()).toBeNull()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('a stop pressed while the way to the System page loads: nothing is asked for, the line stays, and that is said', async () => {
    const wrapper = show(Console)
    const push = routed(wrapper)
    const sent = (wrapper.vm as any).sendTypedGcode('RESTART')
    noteStopPressed()
    expect(await sent).toBe(false)
    expect((wrapper.vm as any).commandRefusal).toBe('Nothing was sent. The emergency stop was pressed.')
    expect(push).not.toHaveBeenCalled()
    expect(asked()).toBeNull()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('the way to the System page does not load: says so, keeps the line, asks for and sends nothing', async () => {
    vi.doMock('@/services/system/lead', () => { throw new Error('Failed to fetch dynamically imported module') })
    try {
      const wrapper = show(Console)
      const push = routed(wrapper)
      const vm = wrapper.vm as Console
      await wrapper.setData({ command: 'RESTART' })
      await vm.send()
      expect(vm.command).toBe('RESTART')
      expect(wrapper.find('[role="alert"]').text()).toContain("Muon3D Print couldn't open the System page. Try again.")
      expect(push).not.toHaveBeenCalled()
      expect(asked()).toBeNull()
      expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
      wrapper.destroy()
    } finally {
      vi.doUnmock('@/services/system/lead')
    }
  })

  it.each(['M112', 'M112\nRESTART'])('%j stops without waiting for the way to the System page, which could not load', async command => {
    vi.doMock('@/services/system/lead', () => { throw new Error('Failed to fetch dynamically imported module') })
    try {
      const stop = stopEnds({ phase: 'stopped' })
      const w = show(Console)
      const push = routed(w)
      await w.setData({ command })
      await (w.vm as Console).send()
      expect(stop).toHaveBeenCalledTimes(1)
      expect(push).not.toHaveBeenCalled()
      expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
      w.destroy()
    } finally {
      vi.doUnmock('@/services/system/lead')
    }
  })

  it('through: it counts as taken', async () => {
    const wrapper = show(Console)
    routed(wrapper)
    expect(await (wrapper.vm as any).sendTypedGcode('RESTART')).toBe(true)
    expect(asked()).toBe('klipper')
    wrapper.destroy()
  })
})

describe('KAN-15328: the Overview console box takes the Console page\'s way', () => {
  /** The box on the Overview, in `state`, with the line it holds kept in the store as the box keeps it. */
  function box (state: Record<string, unknown> = {}) {
    const w = show(ConsoleBox as unknown as typeof Console)
    for (const [key, value] of Object.entries(state)) Vue.set(w.vm.$store.getters, key, value)
    const store = w.vm.$store as any
    store.state.console.consoleCommand = ''
    store.commit = vi.fn((name: string, value: string) => { if (name === 'console/setConsoleCommand') store.state.console.consoleCommand = value })
    const push = routed(w)
    const type = async (line: string) => {
      store.state.console.consoleCommand = line
      await (w.vm as any).sendCommand(line)
      await Vue.nextTick()
    }
    return { w, push, store, type }
  }

  it.each([['RESTART', 'klipper'], ['FIRMWARE_RESTART', 'boards']] as const)('%s during a print leads to the System page\'s question: nothing is sent here', async (line, row) => {
    const { w, push, store, type } = box({ 'printer/getPrinterState': 'printing' })
    await type(line)
    expect(push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(asked()).toBe(row)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(store.state.console.consoleCommand).toBe('')
    w.destroy()
  })

  it('SAVE_CONFIG during a print is refused under the box, the line stays, and nothing is asked or sent', async () => {
    const { w, push, store, type } = box({ 'printer/getPrinterState': 'printing' })
    await type('SAVE_CONFIG')
    expect(w.find('[data-tid="console-widget-refusal"]').text()).toBe('Not sent. Wait until the printer has finished and is no longer paused or busy.')
    expect(store.state.console.consoleCommand).toBe('SAVE_CONFIG')
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })

  it('a restart mixed with another command is refused whole, as on the Console page', async () => {
    const { w, store, type } = box({ 'printer/getPrinterState': 'printing' })
    await type('RESTART\nG28')
    expect(w.find('[data-tid="console-widget-refusal"]').text()).toBe('Not sent. Send the restart on its own.')
    expect(store.state.console.consoleCommand).toBe('RESTART\nG28')
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })

  it('the way to the System page does not load: said under the box, the line stays, nothing asked for or sent', async () => {
    vi.doMock('@/services/system/lead', () => { throw new Error('Failed to fetch dynamically imported module') })
    try {
      const { w, push, store, type } = box({ 'printer/getPrinterState': 'printing' })
      await type('RESTART')
      expect(w.find('[data-tid="console-widget-refusal"]').text()).toBe("Muon3D Print couldn't open the System page. Try again.")
      expect(store.state.console.consoleCommand).toBe('RESTART')
      expect(push).not.toHaveBeenCalled()
      expect(asked()).toBeNull()
      expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
      w.destroy()
    } finally {
      vi.doUnmock('@/services/system/lead')
    }
  })

  it('an ordinary line is sent as before, and the box is emptied', async () => {
    const { w, push, store, type } = box()
    await type('M105')
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
    expect(store.state.console.consoleCommand).toBe('')
    expect(w.find('[data-tid="console-widget-refusal"]').exists()).toBe(false)
    w.destroy()
  })

  // h-cos's ruling: the box keeps the Console page's rules, but while Klipper runs nothing that switches off, pauses or
  // cancels is held back by the sensor or any other rule. Only missing rights may.
  const OFF_LINES = ['TURN_OFF_HEATERS', 'M104 S0', 'M140 S0', 'M107', 'M84', 'PAUSE', 'CANCEL_PRINT']
  it.each(['ready', 'printing', 'paused', 'busy'])('while Klipper runs (%s), every line that switches off, pauses or cancels is sent from the box', async state => {
    for (const line of OFF_LINES) {
      const { w, push, store, type } = box({ 'printer/getPrinterState': state })
      await type(line)
      expect(w.find('[data-tid="console-widget-refusal"]').exists()).toBe(false)
      expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
      expect(vi.mocked(SocketActions.printerGcodeScript).mock.calls[0][0]).toBe(line)
      expect(push).not.toHaveBeenCalled()
      expect(store.state.console.consoleCommand).toBe('')
      w.destroy()
      vi.mocked(SocketActions.printerGcodeScript).mockClear()
    }
  })

  it('without the rights to send, those lines are refused under the box with the reason, and the line stays', async () => {
    for (const line of OFF_LINES) {
      const { w, store, type } = box({ 'printer/getPrinterState': 'printing', 'auth/getAuthenticated': false })
      await type(line)
      expect(w.find('[data-tid="console-widget-refusal"]').text()).toBe(`Not sent. ${(w.vm as any).noControlReason}`)
      expect(store.state.console.consoleCommand).toBe(line)
      expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
      w.destroy()
    }
  })

  it('M112 and a line with it stop at once, never a question', async () => {
    for (const line of ['M112', 'M112\nRESTART']) {
      const stop = stopEnds({ phase: 'stopped' })
      const { w, push, type } = box({ 'printer/getPrinterState': 'printing' })
      await type(line)
      expect(stop).toHaveBeenCalledTimes(1)
      expect(push).not.toHaveBeenCalled()
      expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
      w.destroy()
      vi.restoreAllMocks()
      estop.stopState.phase = 'idle'
    }
  })
})
