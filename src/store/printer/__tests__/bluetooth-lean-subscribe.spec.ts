import Vue from 'vue'
import Vuex from 'vuex'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RootState } from '@/store/types'

const carrying = vi.hoisted(() => ({ value: false }))
vi.mock('@/services/muon-ble/link', () => ({ bluetoothCarrying: () => carrying.value, overTheRadio: () => carrying.value }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: 'printer-a' } }))
const get = vi.hoisted(() => vi.fn())
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { get } }))

const { actions } = await import('../actions')
const { mutations } = await import('../mutations')
const { defaultState } = await import('../state')
const { SocketActions } = await import('@/api/socketActions')
const { bluetoothSettings } = await import('@/services/muon-ble/lean-subscribe')
const { askFirstState, FIRST_STATE_QUERY } = await import('@/services/muon-ble/first-state')
const { headStatus } = await import('@/services/control/safe-move')

Vue.use(Vuex)

function fixture () {
  const onGcodeHelp = vi.fn()
  const initTempStore = vi.fn()
  const store = new Vuex.Store<RootState>({
    modules: {
      printer: { namespaced: true, state: defaultState(), actions, mutations },
      socket: {
        namespaced: true,
        state: { acceptingNotifications: false } as RootState['socket'],
        mutations: { setAcceptNotifications (state, val: boolean) { state.acceptingNotifications = val } }
      },
      server: { namespaced: true, state: { config: {} } as RootState['server'] },
      config: { namespaced: true, state: { uiSettings: { general: { enableDiagnostics: false } } } as RootState['config'] },
      charts: { namespaced: true, state: { chart: [] } as unknown as RootState['charts'], mutations: { setChartEntry: vi.fn() }, actions: { initTempStore } },
      console: { namespaced: true, actions: { onGcodeHelp } }
    }
  })
  return { store, onGcodeHelp, initTempStore }
}

const OBJECTS = ['webhooks', 'configfile', 'gcode', 'toolhead', 'system_stats', 'print_stats', 'gcode_macro LED_MODE']

function answer (path: string) {
  if (path.startsWith('/printer/objects/query?toolhead')) return { result: { status: { toolhead: { position: [], print_time: 1, homed_axes: '' } } } }
  if (path.startsWith('/printer/objects/query?configfile')) return { result: { status: { configfile: { settings: { printer: { kinematics: 'corexy' } }, config: {} } } } }
  if (path.startsWith('/printer/objects/query?gcode')) return { result: { status: { gcode: { commands: { SET_PRINT_MODE: {} } } } } }
  if (path === '/printer/gcode/help') return { result: { G28: 'Home' } }
  if (path.startsWith('/server/temperature_store')) return { result: { heater_bed: { temperatures: [] } } }
  throw new Error(`unexpected ${path}`)
}

describe('the printer store over Bluetooth (KAN-9668)', () => {
  afterEach(() => {
    carrying.value = false
    vi.restoreAllMocks()
    get.mockReset()
    bluetoothSettings.pending = false
  })

  it('subscribes to everything when Bluetooth is not carrying the printer', async () => {
    const subscribe = vi.spyOn(SocketActions, 'printerObjectsSubscribe').mockResolvedValue(undefined)
    const { store } = fixture()
    await store.dispatch('printer/onPrinterObjectsList', { objects: OBJECTS })
    expect(subscribe).toHaveBeenCalledWith(Object.fromEntries(OBJECTS.map(o => [o, null])))
    expect(get).not.toHaveBeenCalled()
  })

  it('subscribes lean over Bluetooth and fetches the large answers over HTTP, not the socket', async () => {
    carrying.value = true
    get.mockImplementation(async (path: string) => ({ data: answer(path) }))
    const subscribe = vi.spyOn(SocketActions, 'printerObjectsSubscribe').mockResolvedValue(undefined)
    const help = vi.spyOn(SocketActions, 'printerGcodeHelp').mockResolvedValue(undefined)
    const temperatures = vi.spyOn(SocketActions, 'serverTemperatureStore').mockResolvedValue(undefined)
    vi.spyOn(SocketActions, 'serverGcodeStore').mockResolvedValue(undefined)
    const { store, onGcodeHelp, initTempStore } = fixture()

    await store.dispatch('printer/onPrinterObjectsList', { objects: OBJECTS })
    const subscription = subscribe.mock.calls[0][0]
    expect(subscription).not.toHaveProperty('system_stats')
    expect(subscription).not.toHaveProperty('gcode')
    expect(subscription.configfile).toEqual(['save_config_pending', 'save_config_pending_items', 'warnings'])
    expect(subscription.toolhead).toEqual(['position', 'homed_axes'])
    expect(subscription.print_stats).toBeNull()

    await store.dispatch('printer/onPrinterObjectsSubscribe', { status: { configfile: { save_config_pending: false } } })
    expect(help).not.toHaveBeenCalled()
    expect(temperatures).not.toHaveBeenCalled()
    expect(store.state.printer.printer.configfile.settings).toEqual({ printer: { kinematics: 'corexy' } })
    expect(onGcodeHelp).toHaveBeenCalledWith(expect.anything(), { G28: 'Home' })
    // No temperature history over Bluetooth: the charts start empty and fill live.
    expect(initTempStore).toHaveBeenCalledWith(expect.anything(), {})
    expect(get).not.toHaveBeenCalledWith(expect.stringContaining('/server/temperature_store'), expect.anything())
  })

  describe('the first state, ahead of the full one (KAN-13765)', () => {
    const STATE = { print_stats: { state: 'printing', filename: 'part.gcode' }, idle_timeout: { state: 'Printing' }, extruder: { temperature: 215, target: 215 } }
    const ask = (id: string, state: object | null = STATE) => askFirstState(id, async () => new Response(JSON.stringify({ result: { status: state } }), { status: state ? 200 : 503 }))

    it('is on the page at once, and nothing counts as live or as known of the head because of it', async () => {
      vi.spyOn(SocketActions, 'serverFilesMetadata').mockResolvedValue(undefined)
      headStatus.fresh = false
      const { store } = fixture()
      ask('printer-a')
      await store.dispatch('printer/onFirstState')
      expect(store.state.printer.printer.print_stats).toMatchObject(STATE.print_stats)
      expect(store.state.printer.printer.extruder).toMatchObject({ temperature: 215, target: 215 })
      expect(store.state.socket.acceptingNotifications).toBe(false)
      expect(headStatus.fresh).toBe(false)
      expect(FIRST_STATE_QUERY).not.toMatch(/toolhead|gcode_move|[^_]position/)
    })

    it.each([
      ['of another printer', 'printer-b', false],
      ['that comes after the full state', 'printer-a', true]
    ])('one %s is not shown', async (_what, id, live) => {
      const { store } = fixture()
      if (live) store.commit('socket/setAcceptNotifications', true)
      ask(id)
      await store.dispatch('printer/onFirstState')
      expect(store.state.printer.printer.print_stats.filename).not.toBe('part.gcode')
    })

    it('no answer is no harm', async () => {
      const { store } = fixture()
      ask('printer-a', null)
      await expect(store.dispatch('printer/onFirstState')).resolves.toBeUndefined()
    })
  })

  it('holds the no-go guard closed until the printer settings land over HTTP', async () => {
    carrying.value = true
    let releaseHeavy: () => void = () => {}
    get.mockImplementation(async (path: string) => {
      if (path.startsWith('/printer/objects/query?configfile')) await new Promise<void>(resolve => { releaseHeavy = resolve })
      return { data: answer(path) }
    })
    vi.spyOn(SocketActions, 'printerObjectsSubscribe').mockResolvedValue(undefined)
    vi.spyOn(SocketActions, 'serverGcodeStore').mockResolvedValue(undefined)
    const { store } = fixture()

    await store.dispatch('printer/onPrinterObjectsList', { objects: OBJECTS })
    expect(bluetoothSettings.pending).toBe(true)
    const subscribed = store.dispatch('printer/onPrinterObjectsSubscribe', { status: {} })
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith(expect.stringContaining('configfile=config,settings'), expect.anything()))
    expect(bluetoothSettings.pending).toBe(true)
    releaseHeavy()
    await subscribed
    expect(bluetoothSettings.pending).toBe(false)
  })

  it('keeps the guard closed when the settings never arrive', async () => {
    carrying.value = true
    get.mockImplementation(async (path: string) => {
      if (path.startsWith('/printer/objects/query?configfile')) throw new Error('stalled')
      return { data: answer(path) }
    })
    vi.spyOn(SocketActions, 'printerObjectsSubscribe').mockResolvedValue(undefined)
    vi.spyOn(SocketActions, 'serverGcodeStore').mockResolvedValue(undefined)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { store } = fixture()
      await store.dispatch('printer/onPrinterObjectsList', { objects: OBJECTS })
      const subscribed = store.dispatch('printer/onPrinterObjectsSubscribe', { status: {} })
      await vi.runAllTimersAsync()
      await subscribed
    } finally {
      vi.useRealTimers()
    }
    expect(bluetoothSettings.pending).toBe(true)
  })

  it('drops a lean subscribe whose socket a newer one replaced, so the newer route keeps its own', async () => {
    carrying.value = true
    let releaseShape: () => void = () => {}
    get.mockImplementation(async (path: string) => {
      if (path.startsWith('/printer/objects/query?toolhead')) await new Promise<void>(resolve => { releaseShape = resolve })
      return { data: answer(path) }
    })
    const subscribe = vi.spyOn(SocketActions, 'printerObjectsSubscribe').mockResolvedValue(undefined)
    const { store } = fixture()

    const overBluetooth = store.dispatch('printer/onPrinterObjectsList', { objects: OBJECTS })
    await vi.waitFor(() => expect(get).toHaveBeenCalled())
    // The route moves to the LAN while the shape query is out: that socket subscribes in full.
    carrying.value = false
    await store.dispatch('printer/onPrinterObjectsList', { objects: OBJECTS })
    releaseShape()
    await overBluetooth

    expect(subscribe).toHaveBeenCalledTimes(1)
    expect(subscribe).toHaveBeenCalledWith(Object.fromEntries(OBJECTS.map(o => [o, null])))
    // The guard stays closed until the LAN's full answer, settings and all, has landed.
    expect(bluetoothSettings.pending).toBe(true)
    vi.spyOn(SocketActions, 'serverGcodeStore').mockResolvedValue(undefined)
    vi.spyOn(SocketActions, 'printerGcodeHelp').mockResolvedValue(undefined)
    vi.spyOn(SocketActions, 'serverTemperatureStore').mockResolvedValue(undefined)
    await store.dispatch('printer/onPrinterObjectsSubscribe', { status: { configfile: { settings: { printer: { kinematics: 'corexy' } } } } })
    expect(bluetoothSettings.pending).toBe(false)
  })
})
