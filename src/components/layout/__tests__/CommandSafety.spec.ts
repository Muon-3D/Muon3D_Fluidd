import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { takeAsked } from '@/services/system/restart'
import CommandBar from '../CommandBar.vue'
import { SocketActions } from '@/api/socketActions'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { useStopRoutes } from '@/services/control/emergency-stop'
import { setPageWaitsSource } from '@/router/printerSlugSource'

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: vi.fn(), printerPrintPause: vi.fn(), printerPrintResume: vi.fn(), printerPrintCancel: vi.fn(), printerPrintStart: vi.fn(), printerEmergencyStop: vi.fn(), printerRestart: vi.fn(), printerFirmwareRestart: vi.fn(), machineReboot: vi.fn(), machineShutdown: vi.fn() } }))
const open = vi.hoisted(() => ({ slug: 'hazel-1234' as string | null }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => open.slug, isForeignSlug: () => false, knownPrinters: () => [], printerHomePath: () => '/hazel-1234' }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null, printers: [], account: null } }))
// Discovery reaches application startup (and installs router/Vuetify globally).
vi.mock('@/services/muon-cloud/directory', () => ({ savedName: () => 'Hazel' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ slicerPresence: { state: 'absent' } }))

function show () {
  return shallowMount(CommandBar, {
    computed: { isMobileViewport: () => false, sectionContext: () => ({ foreign: false, camera: null }) },
    mocks: {
      $store: {
        state: { printer: { printer: { configfile: { settings: { 'filament_switch_sensor loader': { insert_gcode: 'LOAD' } } } } }, config: { apiUrl: 'http://hazel.local', uiSettings: { general: { enableKeyboardShortcuts: true, confirmOnEstop: false }, spoolman: { autoSpoolSelectionDialog: false } } }, history: { jobs: [] } },
        getters: { 'socket/getConnectionState': true, 'socket/getApiConnected': true, 'auth/getAuthenticated': true, 'printer/getKlippyReady': true, 'printer/getKlippyConnected': true, 'printer/getKlippyState': 'Ready', 'printer/getPrinterState': 'ready', 'config/getDisplayName': 'Hazel', 'config/getTempPresets': [{ id: 'pla', name: 'PLA', extruder: 210, heater_bed: 60 }], 'files/getRootFiles': () => [{ path: 'part.gcode', modified: 1 }], 'macros/getVisibleMacros': [{ id: 'main', name: null, macros: [{ name: 'PURGE', config: {} }] }], 'spoolman/getAvailable': false },
        dispatch: vi.fn(),
        commit: vi.fn()
      },
      $route: { params: { printer: 'hazel-1234' }, fullPath: '/hazel-1234', meta: {} },
      $vuetify: { breakpoint: { mdAndDown: false } },
      $confirm: vi.fn().mockResolvedValue(true)
    },
    stubs: { 'v-dialog': { props: ['value'], template: '<div v-if="value"><slot /></div>' } }
  })
}

/** The palette's router, with a push that arrives. */
function routed (wrapper: ReturnType<typeof show>) {
  const currentRoute = { path: '/hazel-1234', params: {} }
  const push = vi.fn(async (path: string) => { currentRoute.path = path })
  Object.defineProperty(wrapper.vm, '$router', { value: { push, currentRoute } })
  return push
}

afterEach(() => {
  vi.clearAllMocks()
  open.slug = 'hazel-1234'
  cloudState.account = null
  cloudState.activePrinterId = null
  cloudState.printers = []
  printerTransportBinding.remote = false
})

describe('palette command safety', () => {
  const paletteActions = [
    ['pause', 'printing'],
    ['resume', 'paused'],
    ['cancel', 'printing'],
    ['home', 'ready'],
    ['preheat-pla', 'ready'],
    ['cool-down', 'ready'],
    ['estop', 'ready'],
    ['job-part.gcode', 'ready'],
    ['macro-PURGE', 'ready']
  ] as const

  function command (wrapper: ReturnType<typeof show>, id: string, state: string) {
    wrapper.vm.$store.getters['printer/getPrinterState'] = state
    return (wrapper.vm as CommandBar).commands.find(item => item.id === id)
  }

  it.each(paletteActions.filter(([id]) => id !== 'estop'))('does not offer %s to a cloud viewer', (id, state) => {
    const wrapper = show()
    wrapper.vm.$store.state.config.apiUrl = 'https://muon-cloud.invalid'
    cloudState.activePrinterId = 'hazel'
    cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role: 'viewer' }]
    printerTransportBinding.remote = true
    expect(command(wrapper, id, state)).toBeUndefined()
    wrapper.destroy()
  })

  it.each(paletteActions.filter(([id]) => id !== 'estop'))('does not offer %s while disconnected', (id, state) => {
    const wrapper = show()
    wrapper.vm.$store.getters['socket/getConnectionState'] = false
    expect(command(wrapper, id, state)).toBeUndefined()
    wrapper.destroy()
  })

  it.each(paletteActions)('refuses stale %s after the printer target changes', async (id, state) => {
    const wrapper = show()
    const stale = command(wrapper, id, state)!
    wrapper.vm.$store.state.config.apiUrl = 'http://oak.local'
    await stale.run()
    expect(Object.values(SocketActions).every(mock => !(mock as ReturnType<typeof vi.fn>).mock.calls.length)).toBe(true)
    wrapper.destroy()
  })

  it.each(['viewer', 'operator', 'owner', 'support'] as const)('offers and sends Emergency stop to a cloud %s (KAN-12440)', async role => {
    const wrapper = show()
    wrapper.vm.$store.state.config.apiUrl = 'https://muon-cloud.invalid'
    cloudState.activePrinterId = 'hazel'
    cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role } as never]
    printerTransportBinding.remote = true
    wrapper.vm.$store.state.config.uiSettings.general.confirmOnEstop = true
    useStopRoutes({ connected: () => ({ id: 'hazel' }), pagePrinter: () => undefined, whoIsAt: async () => ({ who: 'this' }), ways: () => [] })
    const stop = command(wrapper, 'estop', 'ready')!
    expect(stop).toBeDefined()
    await stop.run()
    await flushPromises()
    // A value an older Control saved is ignored: no question.
    expect(wrapper.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerEmergencyStop).toHaveBeenCalledOnce()
    useStopRoutes(null)
    wrapper.destroy()
  })

  it('offers and sends Emergency stop while disconnected, by whatever way there is (KAN-12607)', async () => {
    const wrapper = show()
    wrapper.vm.$store.getters['socket/getConnectionState'] = false
    const way = vi.fn().mockResolvedValue('stopped')
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, whoIsAt: async () => ({ who: 'this' }), ways: () => [{ send: way }] })
    await command(wrapper, 'estop', 'ready')!.run()
    await flushPromises()
    expect(way).toHaveBeenCalledOnce()
    useStopRoutes(null)
    wrapper.destroy()
  })

  describe("while the page's printer is not open yet (KAN-13413)", () => {
    afterEach(() => {
      setPageWaitsSource(() => null)
      useStopRoutes(null)
    })
    let shown: ReturnType<typeof show>
    const typed = async (line: string) => {
      setPageWaitsSource(() => 'Oak')
      const wrapper = shown = show()
      await wrapper.setData({ open: true, query: `>${line}` })
      const rows = (wrapper.vm as CommandBar).results
      expect(rows.map(row => [row.id, row.hint])).toEqual([['send-gcode', 'Oak']])
      await rows[0].run()
      await flushPromises()
      return wrapper
    }
    const nothingSent = () => expect(Object.values(SocketActions).every(mock => !(mock as ReturnType<typeof vi.fn>).mock.calls.length)).toBe(true)

    it.each(['G28', 'M104 S200', 'SDCARD_PRINT_FILE FILENAME=part.gcode', 'FIRMWARE_RESTART'])('%s is not sent, and the palette says why', async line => {
      const wrapper = await typed(line)
      nothingSent()
      expect(wrapper.find('[data-tid="command-bar-refusal"]').text()).toBe("Not sent. Oak isn't open yet.")
      wrapper.destroy()
    })

    it.each(['M112', 'M 112'])('%s is the real stop, to the printer of the page', async line => {
      const way = vi.fn().mockResolvedValue('stopped')
      const aimed = vi.fn(() => [{ send: way }])
      useStopRoutes({ connected: () => ({ id: 'hazel' }), pagePrinter: () => ({ id: 'oak', apiUrl: '', name: 'Oak', store: shown.vm.$store }), whoIsAt: async () => ({ who: 'this' }), ways: aimed } as never)
      const wrapper = await typed(line)
      expect(way).toHaveBeenCalledOnce()
      expect(aimed.mock.calls.every(([target]: unknown[]) => (target as { id: string }).id === 'oak')).toBe(true)
      nothingSent()
      wrapper.destroy()
    })

    it('offers nothing of the open printer, and says so at once', async () => {
      setPageWaitsSource(() => 'Oak')
      const wrapper = show()
      await wrapper.setData({ open: true })
      const ids = (wrapper.vm as CommandBar).commands.map(item => item.id)
      for (const [id] of paletteActions) if (id !== 'estop') expect(ids).not.toContain(id)
      expect(wrapper.find('[data-tid="command-bar-refusal"]').text()).toBe("Oak isn't open yet.")
      wrapper.destroy()
    })
  })

  it('refuses cool down when the printer changes during confirmation', async () => {
    const wrapper = show()
    const coolDown = command(wrapper, 'cool-down', 'printing')!
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      wrapper.vm.$store.state.config.apiUrl = 'http://oak.local'
      return true
    })
    await coolDown.run()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it.each([
    ['cool-down', 'printing'],
    ['cancel', 'printing'],
    ['job-part.gcode', 'ready']
  ] as const)('refuses confirmed %s when the signed-in account changes', async (id, state) => {
    const wrapper = show()
    cloudState.account = { id: 'account-a' } as any
    const confirmed = command(wrapper, id, state)!
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      cloudState.account = { id: 'account-b' } as any
      return true
    })
    await confirmed.run()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(Object.values(SocketActions).every(mock => !(mock as ReturnType<typeof vi.fn>).mock.calls.length)).toBe(true)
    wrapper.destroy()
  })

  it.each([
    ['pause', 'printing'],
    ['resume', 'paused'],
    ['cancel', 'printing'],
    ['home', 'ready'],
    ['preheat-pla', 'ready'],
    ['cool-down', 'ready'],
    ['job-part.gcode', 'ready'],
    ['macro-PURGE', 'ready']
  ] as const)('refuses stale %s after Klipper is no longer ready', async (id, state) => {
    const wrapper = show()
    const stale = command(wrapper, id, state)!
    wrapper.vm.$store.getters['printer/getKlippyReady'] = false
    wrapper.vm.$store.getters['printer/getKlippyConnected'] = false
    await stale.run()
    expect(Object.values(SocketActions).every(mock => !(mock as ReturnType<typeof vi.fn>).mock.calls.length)).toBe(true)
    wrapper.destroy()
  })

  it('sends a still-valid palette command exactly once', async () => {
    const wrapper = show()
    await command(wrapper, 'macro-PURGE', 'ready')!.run()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith('PURGE', undefined)
    wrapper.destroy()
  })

  it('sends typed G-code with Pro off exactly once', async () => {
    const wrapper = show()
    await wrapper.setData({ open: true, query: '> M105' })
    await (wrapper.vm as CommandBar).runAt(0)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith('M105', undefined)
    expect((wrapper.vm as CommandBar).open).toBe(false)
    wrapper.destroy()
  })

  it('keeps a refused batch open and editable with a visible explanation', async () => {
    const wrapper = show()
    const query = '> M105\nSET_FILAMENT_SENSOR SENSOR=loader ENABLE=0'
    await wrapper.setData({ open: true, query })
    await (wrapper.vm as CommandBar).runAt(0)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as CommandBar).open).toBe(true)
    expect((wrapper.vm as CommandBar).query).toBe(query)
    expect(wrapper.find('[role="alert"]').text()).toContain('Not sent.')
    wrapper.destroy()
  })

  it.each([['restart-klipper', 'klipper'], ['firmware-restart', 'boards']] as const)('offers %s in a Klipper error with Pro off, and leads to the System page', async (id, row) => {
    const wrapper = show()
    const push = routed(wrapper)
    wrapper.vm.$store.getters['printer/getKlippyReady'] = false
    wrapper.vm.$store.getters['printer/getKlippyConnected'] = false
    wrapper.vm.$store.getters['printer/getKlippyState'] = 'Error'
    wrapper.vm.$store.getters['printer/getPrinterState'] = 'loading'
    const command = (wrapper.vm as CommandBar).doCommands.find(c => c.id === id)
    expect(command).toBeDefined()
    await command!.run()
    expect(push.mock.calls[0][0]).toMatch(/\/system$/)
    expect(takeAsked(slug => slug === 'hazel-1234')).toBe(row)
    expect(wrapper.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerRestart).not.toHaveBeenCalled()
    expect(SocketActions.printerFirmwareRestart).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it.each(['ready', 'printing', 'paused', 'busy', 'loading'].flatMap(state => ([['restart-klipper', 'klipper'], ['firmware-restart', 'boards'], ['reboot', 'computer'], ['shutdown', 'shutdown']] as const).map(([id, row]) => [state, id, row] as const)))('KAN-15200: while %s, %s leads to the System page\'s question: nothing is asked or sent from here', async (state, id, row) => {
    const wrapper = show()
    const push = routed(wrapper)
    const stale = (wrapper.vm as CommandBar).doCommands.find(c => c.id === id)!
    wrapper.vm.$store.getters['printer/getPrinterState'] = state
    for (const command of [stale, (wrapper.vm as CommandBar).doCommands.find(c => c.id === id)!]) {
      expect(await command.run()).toBe(true)
      expect(push.mock.calls.at(-1)![0]).toMatch(/\/system$/)
      expect(takeAsked(slug => slug === 'hazel-1234')).toBe(row)
    }
    expect(wrapper.vm.$confirm).not.toHaveBeenCalled()
    for (const sent of [SocketActions.printerRestart, SocketActions.printerFirmwareRestart, SocketActions.machineReboot, SocketActions.machineShutdown]) expect(sent).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it.each([['restart-klipper', 'klipper'], ['firmware-restart', 'boards']] as const)('KAN-15200: hot, though not busy, %s leads to the System page\'s question as well', async (id, row) => {
    const wrapper = show()
    const push = routed(wrapper)
    wrapper.vm.$store.getters['printer/getHeaters'] = [{ name: 'extruder', temperature: 210, target: 0 }]
    expect(await (wrapper.vm as CommandBar).doCommands.find(c => c.id === id)!.run()).toBe(true)
    expect(push.mock.calls[0][0]).toMatch(/\/system$/)
    expect(takeAsked(() => true)).toBe(row)
    expect(wrapper.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerRestart).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it.each(['disconnect', 'viewer', 'printer-switch', 'route-switch'])('a restart row drawn earlier leads nowhere after a change: %s', async change => {
    const wrapper = show()
    const push = routed(wrapper)
    await wrapper.setData({ open: true })
    const stale = (wrapper.vm as CommandBar).doCommands.find(c => c.id === 'restart-klipper')!
    if (change === 'disconnect') wrapper.vm.$store.getters['socket/getConnectionState'] = false
    if (change === 'printer-switch') wrapper.vm.$store.state.config.apiUrl = 'http://oak.local'
    if (change === 'route-switch') wrapper.vm.$route.params.printer = 'foreign-printer'
    if (change === 'viewer') {
      wrapper.vm.$store.state.config.apiUrl = 'https://muon-cloud.invalid'
      cloudState.activePrinterId = 'hazel'
      cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role: 'viewer' }]
      printerTransportBinding.remote = true
    }
    await (wrapper.vm as CommandBar).runCommand(stale)
    expect(push).not.toHaveBeenCalled()
    expect(takeAsked(() => true)).toBeNull()
    expect((wrapper.vm as CommandBar).open).toBe(true)
    wrapper.destroy()
  })

  it.each([['RESTART', 'klipper'], ['FIRMWARE_RESTART', 'boards']] as const)('KAN-15204: the Send row with %s during a print leads to the System page\'s question', async (line, row) => {
    const wrapper = show()
    const push = routed(wrapper)
    wrapper.vm.$store.getters['printer/getPrinterState'] = 'printing'
    await wrapper.setData({ open: true, query: `> ${line}` })
    await (wrapper.vm as CommandBar).runAt(0)
    expect(push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(takeAsked(slug => slug === 'hazel-1234')).toBe(row)
    expect(wrapper.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as CommandBar).open).toBe(false)
    wrapper.destroy()
  })

  it('KAN-15204: a restart row run when the printer is not known for certain says so and goes nowhere', async () => {
    const wrapper = show()
    const go = vi.fn()
    // No name and no page address: there is no System page that could ask.
    Object.defineProperty(wrapper.vm, '$router', { value: { push: go, currentRoute: { params: {} } } })
    await wrapper.setData({ open: true })
    const row = (wrapper.vm as CommandBar).doCommands.find(c => c.id === 'restart-klipper')!
    open.slug = null
    await (wrapper.vm as CommandBar).runCommand(row)
    expect(wrapper.find('[role="alert"]').text()).toContain("Muon3D Print doesn't know which printer this is yet. Try again in a moment.")
    expect(go).not.toHaveBeenCalled()
    expect(takeAsked(() => true)).toBeNull()
    expect((wrapper.vm as CommandBar).open).toBe(true)
    wrapper.destroy()
  })

  it('KAN-15204: a restart row whose System page does not open says so and stays open', async () => {
    const wrapper = show()
    routed(wrapper).mockImplementation(async () => { throw new Error('Navigation aborted') })
    await wrapper.setData({ open: true })
    const row = (wrapper.vm as CommandBar).doCommands.find(c => c.id === 'restart-klipper')!
    await (wrapper.vm as CommandBar).runCommand(row)
    expect(wrapper.find('[role="alert"]').text()).toContain("Muon3D Print couldn't open the System page. Try again.")
    expect((wrapper.vm as CommandBar).open).toBe(true)
    expect(takeAsked(() => true)).toBeNull()
    wrapper.destroy()
  })

  it('offers no raw commands or restarts to a cloud viewer', async () => {
    const wrapper = show()
    wrapper.vm.$store.state.config.apiUrl = 'https://muon-cloud.invalid'
    cloudState.activePrinterId = 'hazel'
    cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role: 'viewer' }]
    printerTransportBinding.remote = true
    await wrapper.setData({ query: '> M105' })
    const vm = wrapper.vm as CommandBar
    expect(vm.gcodeCommands).toEqual([])
    expect(vm.doCommands.some(c => c.id === 'restart-klipper')).toBe(false)
    wrapper.destroy()
  })

  it.each([['reboot', 'computer'], ['shutdown', 'shutdown']] as const)('%s opens the System page, which asks: nothing is sent from here', async (id, row) => {
    const wrapper = show()
    const push = routed(wrapper)
    const command = (wrapper.vm as CommandBar).doCommands.find(c => c.id === id)!
    expect(await command.run()).toBe(true)
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][0]).toMatch(/\/system$/)
    expect(takeAsked(slug => slug === 'hazel-1234')).toBe(row)
    expect(takeAsked(() => true), 'asked for once').toBeNull()
    expect(wrapper.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.machineReboot).not.toHaveBeenCalled()
    expect(SocketActions.machineShutdown).not.toHaveBeenCalled()
    // The right to control it went since the list was drawn.
    wrapper.vm.$store.getters['auth/getAuthenticated'] = false
    expect(await command.run()).toBe(false)
    expect(takeAsked(() => true)).toBeNull()
    wrapper.destroy()
  })
})
