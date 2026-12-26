import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))

// eslint-disable-next-line import/first
import ProbeAccuracyMixin from '../probe-accuracy'
// eslint-disable-next-line import/first
import { Waits } from '@/globals'

const ACCURACY_LINE = 'probe accuracy results: maximum 2.003750, minimum 1.995000, range 0.008750, average 2.000000, median 2.000000, standard deviation 0.002500'

function setup (over: { commands?: Record<string, unknown>, console_?: unknown[], waits?: string[], printerState?: string } = {}) {
  const printer = Vue.observable<any>({
    toolhead: { position: [100, 100, 10, 0], axis_minimum: [0, 0, 0], axis_maximum: [200, 200, 200], homed_axes: 'xyz' },
    gcode_move: { gcode_position: [100, 100, 10, 0], speed_factor: 1, extrude_factor: 1 },
    print_stats: { state: 'standby' },
    idle_timeout: { state: 'Ready' },
    gcode: { commands: over.commands ?? { PROBE_ACCURACY: {} } },
    configfile: { settings: { bed_mesh: { mesh_min: [20, 40], mesh_max: [180, 160] }, printer: { kinematics: 'cartesian' } }, config: {} },
    extruder: { temperature: 215, target: 215 },
    heater_bed: { temperature: 60, target: 60 }
  })
  const extruder = Vue.observable<any>({ temperature: 215, target: 215, can_extrude: true, min_extrude_temp: 170, config: {} })
  const waits = new Set(over.waits ?? [])
  const getters = Vue.observable<Record<string, any>>({
    'auth/getAuthenticated': true,
    'socket/getConnectionState': true,
    'socket/getApiConnected': true,
    'printer/getKlippyReady': true,
    'printer/getKlippyConnected': true,
    'printer/getKlippyState': 'ready',
    'printer/getPrinterState': over.printerState ?? 'ready',
    'server/isMuonPrinter': false,
    'printer/getActiveExtruder': extruder,
    'printer/getHeaters': [{ name: 'extruder', temperature: 215, target: 215, maxTemp: 300 }, { name: 'heater_bed', temperature: 60, target: 60, maxTemp: 120 }],
    'config/getTempPresets': [],
    'macros/getMacros': [],
    'spoolman/getActiveSpool': null,
    'printer/getHomedAxes': () => true,
    'printer/getIsManualProbeActive': false,
    'printer/getAvailableCommands': {},
    'wait/hasWait': (w: string | string[]) => [w].flat().some(x => waits.has(x))
  })
  const state = Vue.observable<any>({
    printer: { printer },
    config: { apiUrl: 'http://mock.local', uiSettings: { general: { defaultToolheadXYSpeed: 130, defaultToolheadZSpeed: 10 } } },
    console: { console: over.console_ ?? [], commandHistory: [] },
    history: { jobs: [] }
  })
  const store = { state, getters, dispatch: vi.fn(), commit: vi.fn(), subscribe: vi.fn(() => vi.fn()) }
  const confirm = vi.fn().mockResolvedValue(true)
  const w = mount({ mixins: [ProbeAccuracyMixin], render: h => h('div') }, { mocks: { $store: store, $waits: Waits, $confirm: confirm, $route: { params: { printer: 'mock' } } } })
  return { w, vm: w.vm as any, confirm }
}

afterEach(() => { socket.printerGcodeScript.mockClear() })

describe('ProbeAccuracyMixin.latest', () => {
  it('finds the newest accuracy result in the console and parses it', () => {
    const { vm, w } = setup({ console_: [{ message: 'noise', time: 100 }, { message: ACCURACY_LINE, time: 200 }] })
    expect(vm.latest.time).toBe(200)
    expect(vm.accuracy).toMatchObject({ range: 0.00875, stddev: 0.0025 })
    expect(vm.verdict.tone).toBe('ok')
    expect(vm.accuracyWhen).toContain('·')
    w.destroy()
  })

  it('is null with no result yet, and the verdict defaults to the good one', () => {
    const { vm, w } = setup()
    expect(vm.latest).toBeNull()
    expect(vm.accuracy).toBeNull()
    expect(vm.accuracyWhen).toBe('')
    expect(vm.verdict.tone).toBe('ok')
    w.destroy()
  })

  it('formats heights in microns', () => {
    const { vm, w } = setup()
    expect(vm.micron(0.0025)).toBe('3 µm')
    expect(vm.micron(0)).toBe('0 µm')
    w.destroy()
  })
})

describe('ProbeAccuracyMixin.canCheck and middle', () => {
  it('can check only with the command, unblocked and not already checking', () => {
    const ready = setup()
    expect(ready.vm.canCheck).toBe(true)
    expect(ready.vm.checking).toBe(false)
    ready.w.destroy()
    const noCommand = setup({ commands: {} })
    expect(noCommand.vm.canCheck).toBe(false)
    noCommand.w.destroy()
    const checking = setup({ waits: [Waits.onProbeAccuracy] })
    expect(checking.vm.checking).toBe(true)
    expect(checking.vm.canCheck).toBe(false)
    checking.w.destroy()
  })

  it('middle is the centre of the mesh area', () => {
    const { vm, w } = setup()
    expect(vm.middle).toEqual([100, 100])
    w.destroy()
  })
})

describe('ProbeAccuracyMixin.checkAccuracy', () => {
  it('sends the probe script to the middle after confirmation', async () => {
    const { vm, w } = setup()
    await vm.checkAccuracy()
    expect(socket.printerGcodeScript).toHaveBeenCalledWith(expect.stringContaining('PROBE_ACCURACY'), Waits.onProbeAccuracy)
    expect(socket.printerGcodeScript.mock.calls[0][0]).toContain('G1 X100 Y100')
    w.destroy()
  })

  it('sends nothing when declined', async () => {
    const { vm, w, confirm } = setup()
    confirm.mockResolvedValueOnce(false)
    await vm.checkAccuracy()
    expect(socket.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })

  it('does not ask when the printer cannot run it', async () => {
    const { vm, w, confirm } = setup({ commands: {} })
    await vm.checkAccuracy()
    expect(confirm).not.toHaveBeenCalled()
    w.destroy()
  })
})
