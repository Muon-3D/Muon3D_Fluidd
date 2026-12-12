import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))

// eslint-disable-next-line import/first
import MaintenanceMixin from '../maintenance'
// eslint-disable-next-line import/first
import { Waits } from '@/globals'
// eslint-disable-next-line import/first
import { running } from '@/services/maintenance/running'
// eslint-disable-next-line import/first
import { activeSlug } from '@/services/printer-pages'

function setup (over: { commands?: Record<string, unknown>, lastRun?: Record<string, number>, mesh?: number[][], profile?: string, settings?: Record<string, unknown>, printerState?: string, presets?: unknown[], waits?: string[], historySupport?: boolean } = {}) {
  const printer = Vue.observable<any>({
    toolhead: { position: [100, 100, 10, 0], axis_minimum: [0, 0, 0], axis_maximum: [200, 200, 200], homed_axes: 'xyz' },
    gcode_move: { gcode_position: [100, 100, 10, 0], speed_factor: 1, extrude_factor: 1 },
    print_stats: { state: 'standby' },
    idle_timeout: { state: 'Ready' },
    gcode: { commands: over.commands ?? { BED_MESH_CALIBRATE: {}, PROBE_CALIBRATE: {}, PID_CALIBRATE: {} } },
    configfile: { settings: over.settings ?? { bed_mesh: { probe_count: [3, 3], mesh_min: [0, 0], mesh_max: [200, 200] }, printer: { kinematics: 'cartesian' } }, config: {} },
    bed_mesh: over.mesh === undefined && !over.profile ? undefined : { probed_matrix: over.mesh ?? [], profile_name: over.profile },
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
    'server/componentSupport': (c: string) => c === 'history' ? (over.historySupport ?? true) : false,
    'printer/getActiveExtruder': extruder,
    'printer/getHeaters': [
      { name: 'extruder', temperature: 215, target: 215, maxTemp: 300 },
      { name: 'heater_bed', temperature: 60, target: 60, maxTemp: 120 }
    ],
    'config/getTempPresets': over.presets ?? [],
    'macros/getMacros': [],
    'spoolman/getActiveSpool': null,
    'printer/getHomedAxes': () => true,
    'printer/getIsManualProbeActive': false,
    'printer/getAvailableCommands': {},
    'printer/getSaveConfigPendingItems': {},
    'printer/getSaveConfigPending': false,
    'history/getRollUp': { total_print_time: 7200, total_jobs: 7 },
    'wait/hasWait': (w: string | string[]) => [w].flat().some(x => waits.has(x))
  })
  const state = Vue.observable<any>({
    printer: { printer },
    config: { apiUrl: 'http://mock.local', uiSettings: { general: { defaultToolheadXYSpeed: 130, defaultToolheadZSpeed: 10 }, maintenance: { lastRun: over.lastRun ?? {} } } },
    console: { console: [], commandHistory: [] },
    history: { jobs: [] }
  })
  const store = { state, getters, dispatch: vi.fn().mockResolvedValue(undefined), commit: vi.fn(), subscribe: vi.fn(() => vi.fn()) }
  const confirm = vi.fn().mockResolvedValue(true)
  const w = mount({ mixins: [MaintenanceMixin], render: h => h('div') }, { mocks: { $store: store, $waits: Waits, $confirm: confirm, $route: { params: { printer: 'mock' } } } })
  return { w, vm: w.vm as any, store, confirm, printer, getters, waits }
}

afterEach(() => { running.check = null; socket.printerGcodeScript.mockClear() })

describe('MaintenanceMixin.tuneTemperature', () => {
  it('falls back to 215 with no material or PLA preset', () => {
    const { vm, w } = setup()
    expect(vm.tuneTemperature).toBe(215)
    w.destroy()
  })

  it('uses the PLA preset nozzle when no material is in use', () => {
    const presets = [{ id: 1, name: 'PLA', values: { extruder: { type: 'heater', active: true, value: 200 }, heater_bed: { type: 'heater', active: true, value: 60 } } }]
    const { vm, w } = setup({ presets })
    expect(vm.tuneTemperature).toBe(200)
    w.destroy()
  })
})

describe('MaintenanceMixin.checks', () => {
  it('lists the checks the printer can run, with their G-code when homed', () => {
    const { vm, w } = setup()
    const ids = vm.checks.map((c: any) => c.id)
    expect(ids).toEqual(expect.arrayContaining(['bedMesh', 'firstLayer', 'pid']))
    expect(ids).not.toContain('shaper')
    expect(vm.checks.find((c: any) => c.id === 'pid').gcode).toContain('PID_CALIBRATE')
    w.destroy()
  })

  it('keeps the resonance test when input_shaper settings exist even without its command', () => {
    const { vm, w } = setup({ settings: { input_shaper: {}, bed_mesh: { probe_count: [3, 3] } } })
    expect(vm.checks.map((c: any) => c.id)).toContain('shaper')
    w.destroy()
  })

  it('marks a bed mesh not run for 31 days due, and counts it', () => {
    const { vm, w } = setup({ lastRun: { bedMesh: Date.now() - 31 * 86400000 } })
    expect(vm.checks.find((c: any) => c.id === 'bedMesh').status.due).toBe(true)
    expect(vm.dueCount).toBeGreaterThanOrEqual(1)
    w.destroy()
  })

  it('reports a check run today as good and not due', () => {
    const { vm, w } = setup({ lastRun: { bedMesh: Date.now() } })
    expect(vm.checks.find((c: any) => c.id === 'bedMesh').status).toMatchObject({ tone: 'ok', due: false })
    w.destroy()
  })
})

describe('MaintenanceMixin.checksBlocked', () => {
  it('says why checks cannot start while printing or disconnected', () => {
    const printing = setup({ printerState: 'printing' })
    expect(printing.vm.checksBlocked).toBe('Wait until the printer is idle.')
    printing.w.destroy()
    const down = setup()
    down.getters['printer/getKlippyReady'] = false
    expect(down.vm.checksBlocked).toBeTruthy()
    down.w.destroy()
  })

  it('is empty when a check can start', () => {
    const { vm, w } = setup()
    expect(vm.checksBlocked).toBe('')
    w.destroy()
  })
})

describe('MaintenanceMixin mesh answers', () => {
  it('summarises a measured mesh and the size from its settings', () => {
    const { vm, w } = setup({ mesh: [[0, 0.1], [0.2, 0.05]], profile: 'default' })
    expect(vm.meshMeasured).toBe(true)
    expect(vm.meshInUse).toBe(true)
    expect(vm.meshSummary.range).toBeCloseTo(0.2)
    expect(vm.meshSize).toEqual([3, 3])
    w.destroy()
  })

  it('treats a cleared mesh as not measured', () => {
    const { vm, w } = setup({ mesh: [[]] })
    expect(vm.meshMeasured).toBe(false)
    expect(vm.meshSummary).toBeNull()
    w.destroy()
  })
})

describe('MaintenanceMixin history answers', () => {
  it('gives lifetime hours and count from the roll-up', () => {
    const { vm, w } = setup()
    expect(vm.printHours).toBe(2)
    expect(vm.printCount).toBe(7)
    w.destroy()
  })

  it('gives neither without history support', () => {
    const { vm, w } = setup({ historySupport: false })
    expect(vm.printHours).toBeNull()
    expect(vm.printCount).toBeNull()
    w.destroy()
  })
})

describe('MaintenanceMixin.runCheck', () => {
  it('sends the check G-code after confirmation and remembers the run', async () => {
    const { vm, w } = setup()
    const row = vm.checks.find((c: any) => c.id === 'bedMesh')
    await vm.runCheck(row)
    expect(socket.printerGcodeScript).toHaveBeenCalledWith('BED_MESH_CALIBRATE', Waits.onMeshCalibrate)
    expect(running.check).toMatchObject({ id: 'bedMesh' })
    w.destroy()
  })

  it('sends nothing when the confirmation is declined', async () => {
    const { vm, w, confirm } = setup()
    confirm.mockResolvedValueOnce(false)
    await vm.runCheck(vm.checks.find((c: any) => c.id === 'bedMesh'))
    expect(socket.printerGcodeScript).not.toHaveBeenCalled()
    expect(running.check).toBeNull()
    w.destroy()
  })

  it('does not even ask while checks are blocked', async () => {
    const { vm, w, confirm } = setup({ printerState: 'printing' })
    await vm.runCheck(vm.checks.find((c: any) => c.id === 'bedMesh'))
    expect(confirm).not.toHaveBeenCalled()
    w.destroy()
  })
})

describe('MaintenanceMixin.recordIfDone', () => {
  it('records the run once the mesh evidence changes', () => {
    const { vm, w, store, printer } = setup({ mesh: [[0, 0]] })
    running.check = { id: 'bedMesh', printer: activeSlug(), target: vm.maintenanceTarget, startedAt: Date.now() - 1000, before: vm.evidence, homeFirst: false } as never
    printer.bed_mesh = { probed_matrix: [[0.1, 0.2], [0.15, 0.05]], profile_name: 'default' }
    vm.recordIfDone()
    expect(store.dispatch).toHaveBeenCalledWith('config/saveByPath', expect.objectContaining({ path: 'uiSettings.maintenance.lastRun', value: expect.objectContaining({ bedMesh: expect.any(Number) }) }))
    expect(running.check).toBeNull()
    w.destroy()
  })

  it('records nothing while the evidence is unchanged', () => {
    const { vm, w, store } = setup({ mesh: [[0, 0]] })
    running.check = { id: 'bedMesh', printer: activeSlug(), target: vm.maintenanceTarget, startedAt: Date.now() - 1000, before: vm.evidence, homeFirst: false } as never
    vm.recordIfDone()
    expect(store.dispatch).not.toHaveBeenCalled()
    expect(running.check).not.toBeNull()
    w.destroy()
  })
})

describe('MaintenanceMixin live mesh state', () => {
  it('has no mesh run and no touches while idle and not measuring', () => {
    const { vm, w } = setup()
    expect(vm.measuring).toBe(false)
    expect(vm.probeTouches).toEqual([])
    expect(vm.meshRun).toBeNull()
    w.destroy()
  })

  it('reports measuring from its wait', () => {
    const { vm, w } = setup({ waits: [Waits.onMeshCalibrate] })
    expect(vm.measuring).toBe(true)
    w.destroy()
  })

  it('saveBlocked refuses while printing', () => {
    const { vm, w } = setup({ printerState: 'printing' })
    expect(vm.saveBlocked).toContain('Wait until the printer has finished')
    w.destroy()
  })
})
