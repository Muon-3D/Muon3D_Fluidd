import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))

// eslint-disable-next-line import/first
import FilamentActionsMixin, { filamentSend, liveTarget, scriptRunning } from '../filament-actions'
// eslint-disable-next-line import/first
import { EventBus } from '@/eventBus'
// eslint-disable-next-line import/first
import { cloudState } from '@/services/muon-cloud/state'

function setup (over: { state?: string, macros?: unknown[], printer?: Record<string, unknown> } = {}) {
  const printer = Vue.observable<any>({
    toolhead: { position: [0, 0, 10, 0], homed_axes: 'xyz', axis_minimum: [0, 0, 0], axis_maximum: [200, 200, 200] },
    gcode_move: { gcode_position: [0, 0, 10, 0] },
    print_stats: { state: over.state ?? 'standby' },
    idle_timeout: { state: 'Ready' },
    configfile: { settings: {}, config: {} },
    extruder: { temperature: 215, target: 215 },
    heater_bed: { temperature: 60, target: 60 },
    ...over.printer
  })
  const extruder = Vue.observable<any>({ temperature: 215, can_extrude: true, min_extrude_temp: 170, target: 215, config: {} })
  const getters = Vue.observable<Record<string, any>>({
    'auth/getAuthenticated': true,
    'socket/getConnectionState': true,
    'socket/getApiConnected': true,
    'printer/getKlippyReady': true,
    'printer/getKlippyConnected': true,
    'printer/getKlippyState': 'ready',
    'printer/getPrinterState': over.state ?? 'ready',
    'printer/getActiveExtruder': extruder,
    'printer/getHeaters': [
      { name: 'extruder', temperature: 215, target: 215, maxTemp: 300 },
      { name: 'heater_bed', temperature: 60, target: 60, maxTemp: 120 }
    ],
    'config/getTempPresets': [],
    'macros/getMacros': over.macros ?? [
      { name: 'LOAD_FILAMENT', config: { gcode: 'LOAD TEMP={params.TEMP}' } },
      { name: 'UNLOAD_FILAMENT', config: { gcode: 'UNLOAD' } },
      { name: 'M600', config: { gcode: 'PAUSE' } }
    ],
    'printer/getHomedAxes': () => true,
    'wait/hasWait': () => false,
    'spoolman/getActiveSpool': null
  })
  const state = Vue.observable<any>({
    printer: { printer },
    config: { apiUrl: 'http://mock.local', uiSettings: { general: {} } },
    console: { console: [], commandHistory: [], promptDialog: { open: false } }
  })
  const store = { state, getters, dispatch: vi.fn(), commit: vi.fn(), subscribe: vi.fn(() => vi.fn()) }
  const confirm = vi.fn().mockResolvedValue(true)
  const w = mount({ mixins: [FilamentActionsMixin], render: h => h('div') }, { mocks: { $store: store, $confirm: confirm, $route: { params: { printer: 'mock' } } } })
  return { w, vm: w.vm as any, store, confirm, printer, getters }
}

beforeEach(() => { filamentSend.until = 0; filamentSend.now = Date.now(); socket.printerGcodeScript.mockClear(); cloudState.activePrinterId = null; (cloudState as any).account = null })
afterEach(() => { vi.restoreAllMocks() })

describe('scriptRunning', () => {
  it('is true only when idle_timeout works but no print runs', () => {
    expect(scriptRunning({ idle_timeout: { state: 'Printing' }, print_stats: { state: 'standby' } })).toBe(true)
    expect(scriptRunning({ idle_timeout: { state: 'Printing' }, print_stats: { state: 'printing' } })).toBe(false)
    expect(scriptRunning({ idle_timeout: { state: 'Printing' }, print_stats: { state: 'paused' } })).toBe(false)
    expect(scriptRunning({ idle_timeout: { state: 'Ready' }, print_stats: { state: 'standby' } })).toBe(false)
    expect(scriptRunning({})).toBe(false)
  })
})

describe('liveTarget', () => {
  it('names the apiUrl, cloud printer, route printer and account', () => {
    const fake = { $store: { state: { config: { apiUrl: 'http://p.local' } } }, $router: { currentRoute: { params: { printer: 'boxwood' } } } }
    expect(JSON.parse(liveTarget(fake as never))).toEqual(['http://p.local', null, 'boxwood', null])
    ;(fake as any).$router.currentRoute.params.printer = 'walnut'
    expect(JSON.parse(liveTarget(fake as never))[2]).toBe('walnut')
  })
})

describe('FilamentActionsMixin plans', () => {
  it('finds the change, load and unload macros by name, case-insensitively', () => {
    const { vm, w } = setup({ macros: [{ name: 'load_filament', config: { gcode: 'X' } }] })
    expect(vm.loadMacro.name).toBe('LOAD_FILAMENT')
    expect(vm.changeMacro).toBeNull()
    w.destroy()
  })

  it('idle: Change filament opens the panel and sends nothing; Load sends its macro at once', async () => {
    const { vm, w } = setup()
    expect(vm.changePlan).toEqual({ kind: 'panel' })
    expect(await vm.runFilamentPlan('change')).toBe(false)
    expect(socket.printerGcodeScript).not.toHaveBeenCalled()
    expect(await vm.runFilamentPlan('load')).toBe(true)
    expect(socket.printerGcodeScript.mock.calls[0][0]).toContain('LOAD_FILAMENT')
    w.destroy()
  })

  it('a second send inside the window is refused', async () => {
    const { vm, w } = setup()
    expect(await vm.runFilamentPlan('unload')).toBe(true)
    filamentSend.now = Date.now()
    expect(vm.unloadPlan.kind).toBe('none')
    expect(await vm.runFilamentPlan('unload')).toBe(false)
    expect(socket.printerGcodeScript).toHaveBeenCalledTimes(1)
    w.destroy()
  })

  it('mid-print Change filament asks first, then sends M600 once confirmed', async () => {
    const { vm, w, confirm } = setup({ state: 'printing', printer: { print_stats: { state: 'printing' }, idle_timeout: { state: 'Printing' } } })
    expect(vm.changePlan.kind).toBe('pause')
    expect(await vm.runFilamentPlan('change')).toBe(true)
    expect(confirm).toHaveBeenCalled()
    expect(socket.printerGcodeScript.mock.calls[0][0]).toContain('M600')
    w.destroy()
  })

  it('mid-print Change filament sends nothing when the confirm is declined', async () => {
    const { vm, w, confirm } = setup({ state: 'printing', printer: { print_stats: { state: 'printing' }, idle_timeout: { state: 'Printing' } } })
    confirm.mockResolvedValueOnce(false)
    expect(await vm.runFilamentPlan('change')).toBe(false)
    expect(socket.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })

  it('announces a load on the event bus', async () => {
    const emit = vi.spyOn(EventBus, '$emit')
    const { vm, w } = setup()
    await vm.runFilamentPlan('load')
    expect(emit).toHaveBeenCalledWith(expect.stringContaining('Loading'), { type: 'primary', timeout: 8000 })
    w.destroy()
  })
})
