import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))

// eslint-disable-next-line import/first
import MacroRunMixin from '../macro-run'

function setup (over: { settings?: Record<string, unknown>, printerState?: string } = {}) {
  const printer = Vue.observable<any>({
    toolhead: { position: [0, 0, 10, 0], homed_axes: 'xyz', axis_minimum: [0, 0, 0], axis_maximum: [200, 200, 200] },
    gcode_move: { gcode_position: [0, 0, 10, 0] },
    print_stats: { state: 'standby' },
    configfile: { settings: over.settings ?? {}, config: {} },
    extruder: { temperature: 215, target: 0, config: {} },
    heater_bed: { temperature: 20, target: 0 }
  })
  const getters = Vue.observable<Record<string, any>>({
    'auth/getAuthenticated': true,
    'socket/getConnectionState': true,
    'socket/getApiConnected': true,
    'printer/getKlippyReady': true,
    'printer/getKlippyConnected': true,
    'printer/getKlippyState': 'ready',
    'printer/getPrinterState': over.printerState ?? 'ready',
    'printer/getActiveExtruder': Vue.observable<any>({ temperature: 215, can_extrude: true, min_extrude_temp: 170, config: {} }),
    'printer/getHeaters': [{ name: 'extruder', temperature: 215, target: 0, maxTemp: 300 }],
    'config/getTempPresets': [],
    'macros/getMacros': [],
    'wait/hasWait': () => false,
    'printer/getHomedAxes': () => true,
    'spoolman/getActiveSpool': null
  })
  const state = Vue.observable<any>({
    printer: { printer },
    config: { apiUrl: 'http://mock.local', uiSettings: { general: {} } },
    console: { console: [], commandHistory: [] }
  })
  const store = { state, getters, dispatch: vi.fn(), commit: vi.fn(), subscribe: vi.fn(() => vi.fn()) }
  const w = mount({ mixins: [MacroRunMixin], render: h => h('div') }, { mocks: { $store: store, $route: { params: { printer: 'mock' } } } })
  const vm = w.vm as any
  vm.sendTypedGcode = vi.fn().mockResolvedValue(true)
  return { w, vm, store, printer }
}

const withParams = { 'gcode_macro WIPE': { gcode: 'G1 X{params.X|10} Y{params.Y}' } }

afterEach(() => { socket.printerGcodeScript.mockClear() })

describe('MacroRunMixin.gcodeOf', () => {
  it('reads the macro body case-insensitively, and empty when absent', () => {
    const { vm, w } = setup({ settings: { 'GCODE_MACRO Wipe': { gcode: 'G1 X1' } } })
    expect(vm.gcodeOf('WIPE')).toBe('G1 X1')
    expect(vm.gcodeOf('missing')).toBe('')
    w.destroy()
  })
})

describe('MacroRunMixin.run', () => {
  it('sends a macro needing no values at once', () => {
    const { vm, w } = setup()
    vm.run({ name: 'PARK', params: [], disabledWhilePrinting: false })
    expect(vm.sendTypedGcode).toHaveBeenCalledWith('PARK')
    expect(vm.selected).toBeNull()
    w.destroy()
  })

  it('opens the values form for a macro that asks for values', () => {
    const { vm, w } = setup({ settings: withParams })
    vm.run({ name: 'WIPE', params: ['X', 'Y'], disabledWhilePrinting: false })
    expect(vm.selected.name).toBe('WIPE')
    expect(vm.values).toEqual({ X: '', Y: '' })
    expect(vm.fields.map((f: any) => f.name)).toEqual(['X', 'Y'])
    w.destroy()
  })

  it('tooltipOf joins name, description and internal markers', () => {
    const { vm, w } = setup()
    expect(vm.tooltipOf({ name: 'PARK', description: 'Park the head', internal: true })).toBe('PARK · Park the head · true')
    expect(vm.tooltipOf({ name: 'PARK' })).toBe('PARK')
    w.destroy()
  })
})

describe('MacroRunMixin.submitMacro', () => {
  it('sends the filled command and closes the form', async () => {
    const { vm, w } = setup({ settings: withParams })
    vm.run({ name: 'WIPE', params: ['X', 'Y'], disabledWhilePrinting: false })
    vm.values.X = '5'; vm.values.Y = '20'
    await vm.submitMacro()
    expect(vm.sendTypedGcode).toHaveBeenCalledWith('WIPE X=5 Y=20')
    expect(vm.selected).toBeNull()
    w.destroy()
  })

  it('refuses without a required value, keeping the form open', async () => {
    const { vm, w } = setup({ settings: withParams })
    vm.run({ name: 'WIPE', params: ['X', 'Y'], disabledWhilePrinting: false })
    await vm.submitMacro()
    expect(vm.formError).toContain('Enter each required value')
    expect(vm.selected).not.toBeNull()
    w.destroy()
  })

  it('refuses when the command changed underneath the open form', async () => {
    const { vm, w, printer } = setup({ settings: withParams })
    vm.run({ name: 'WIPE', params: ['X', 'Y'], disabledWhilePrinting: false })
    printer.configfile.settings['gcode_macro WIPE'].gcode = 'G1 X99'
    vm.values.X = '5'; vm.values.Y = '20'
    await vm.submitMacro()
    expect(vm.formError).toContain('changed')
    expect(vm.sendTypedGcode).not.toHaveBeenCalled()
    w.destroy()
  })
})
