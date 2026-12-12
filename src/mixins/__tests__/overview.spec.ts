import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn(), printerPrintStart: vi.fn(), machineTimelapseSetSettings: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))

// eslint-disable-next-line import/first
import OverviewMixin from '../overview'
// eslint-disable-next-line import/first
import { Waits } from '@/globals'

function setup (over: { printerState?: string, eta?: number, jobs?: unknown[], recent?: unknown[], timelapse?: boolean, spoolman?: boolean } = {}) {
  const eta = over.eta ?? (Date.now() + 600000)
  const printer = Vue.observable<any>({
    toolhead: { position: [10, 20, 5.2, 0], axis_minimum: [0, 0, 0], axis_maximum: [200, 200, 200], homed_axes: 'xyz' },
    gcode_move: { gcode_position: [10, 20, 5.2, 0], speed_factor: 1, extrude_factor: 1 },
    print_stats: { state: over.printerState === 'printing' ? 'printing' : 'standby', filename: 'subdir/bracket.gcode', total_duration: 3600, print_duration: 1800, filament_used: 1040 },
    current_file: { estimated_time: 7200, filament_total: 2510, filament_weight_total: null, thumbnails: [] },
    idle_timeout: { state: over.printerState === 'printing' ? 'Printing' : 'Ready' },
    configfile: { settings: {}, config: {} },
    extruder: { temperature: 215, target: 215 },
    heater_bed: { temperature: 60, target: 60 }
  })
  const extruder = Vue.observable<any>({ temperature: 215, target: 215, can_extrude: true, min_extrude_temp: 170, config: {} })
  const getters = Vue.observable<Record<string, any>>({
    'auth/getAuthenticated': true,
    'socket/getConnectionState': true,
    'socket/getApiConnected': true,
    'printer/getKlippyReady': true,
    'printer/getKlippyConnected': true,
    'printer/getKlippyState': 'ready',
    'printer/getPrinterState': over.printerState ?? 'ready',
    'server/isMuonPrinter': false,
    'server/componentSupport': (c: string) => c === 'timelapse' ? (over.timelapse ?? false) : false,
    'timelapse/getSettings': { enabled: true, mode: 'layer' },
    'printer/getActiveExtruder': extruder,
    'printer/getHeaters': [{ name: 'extruder', temperature: 215, target: 215, maxTemp: 300 }, { name: 'heater_bed', temperature: 60, target: 60, maxTemp: 120 }],
    'config/getTempPresets': [],
    'config/getDisplayName': 'Boxwood',
    'macros/getMacros': [],
    'spoolman/getActiveSpool': null,
    'spoolman/getAvailable': over.spoolman ?? false,
    'printer/getHomedAxes': () => true,
    'printer/getIsManualProbeActive': false,
    'printer/getPrintProgress': 0.42,
    'printer/getPrintLayer': 5,
    'printer/getPrintLayers': 10,
    'printer/getTimeEstimates': { eta },
    'jobQueue/getQueuedJobs': [{ job_id: 'q1' }],
    'history/getUniqueHistory': () => over.recent ?? [],
    'wait/hasWait': () => false
  })
  const state = Vue.observable<any>({
    printer: { printer },
    config: { apiUrl: 'http://mock.local', uiSettings: { general: { defaultToolheadXYSpeed: 130, defaultToolheadZSpeed: 10 }, spoolman: { autoSpoolSelectionDialog: false } } },
    console: { console: [], commandHistory: [] },
    history: { jobs: over.jobs ?? [] }
  })
  const store = { state, getters, dispatch: vi.fn(), commit: vi.fn(), subscribe: vi.fn(() => vi.fn()) }
  const confirm = vi.fn().mockResolvedValue(true)
  const router = { push: vi.fn().mockResolvedValue(undefined), currentRoute: { path: '/other' } }
  const w = mount({ mixins: [OverviewMixin], render: h => h('div') }, { mocks: { $store: store, $waits: Waits, $confirm: confirm, $route: { path: '/other', params: { printer: 'mock' } }, $router: router } })
  return { w, vm: w.vm as any, store, confirm, router }
}

afterEach(() => { socket.printerPrintStart.mockClear(); socket.printerGcodeScript.mockClear() })

describe('OverviewMixin current print facts', () => {
  it('names the job and its progress, layer and filament', () => {
    const { vm, w } = setup()
    expect(vm.jobFile).toBe('subdir/bracket.gcode')
    expect(vm.jobName).toBeTruthy()
    expect(vm.progress).toBeCloseTo(42)
    expect(vm.layerFact).toBe('5 of 10 · 5.2 mm')
    expect(vm.filamentFact).toBe('1.04 of 2.51 m')
    w.destroy()
  })

  it('finds the in-progress history item for the running file', () => {
    const jobs = [
      { filename: 'subdir/bracket.gcode', status: 'completed', end_time: 5, start_time: 0 },
      { filename: 'subdir/bracket.gcode', status: 'in_progress', end_time: null, start_time: 0 },
      { filename: 'other.gcode', status: 'in_progress', end_time: null, start_time: 0 }
    ]
    const { vm, w } = setup({ jobs })
    expect(vm.activePrintJob.start_time).toBe(0)
    expect(vm.activePrintJob.filename).toContain('bracket')
    w.destroy()
  })

  it('gives time left, done-at and started-at only with a print clock', () => {
    const printing = setup({ printerState: 'printing' })
    expect(printing.vm.secondsLeft).toBeGreaterThan(0)
    expect(printing.vm.leftText).toMatch(/left$/)
    expect(printing.vm.doneAt).toMatch(/^\d{2}:\d{2}$/)
    expect(printing.vm.startedAt).toMatch(/^\d{2}:\d{2}$/)
    expect(printing.vm.runningFor).toBeTruthy()
    expect(printing.vm.slicerSaid).toContain('total')
    printing.w.destroy()
    const idle = setup()
    expect(idle.vm.secondsLeft).toBeNull()
    expect(idle.vm.leftText).toBeNull()
    expect(idle.vm.doneAt).toBeNull()
    idle.w.destroy()
  })

  it('heater tiles follow their targets', () => {
    const { vm, w } = setup()
    expect(vm.nozzleTile.status).toBe('at temperature')
    expect(vm.bedTile.status).toBe('at temperature')
    w.destroy()
  })

  it('has no thumbnail without one in the file metadata', () => {
    const { vm, w } = setup()
    expect(vm.jobThumbnail).toBeNull()
    w.destroy()
  })
})

describe('OverviewMixin queue, recent jobs and film choice', () => {
  it('passes the queue through', () => {
    const { vm, w } = setup()
    expect(vm.queue).toEqual([{ job_id: 'q1' }])
    w.destroy()
  })

  it('describes recent jobs with their facts and when printed', () => {
    const now = Math.floor(Date.now() / 1000)
    const recent = [
      { filename: 'a.gcode', start_time: now - 3600, metadata: { estimated_time: 600, filament_weight_total: 12.4, filament_type: 'PLA' } },
      { filename: 'b.gcode', start_time: now - 90000, metadata: {} },
      { filename: 'c.gcode', start_time: now - 3 * 86400, metadata: null }
    ]
    const { vm, w } = setup({ recent })
    expect(vm.recentJobs[0].facts).toContain('10m')
    expect(vm.recentJobs[0].facts).toContain('printed today')
    expect(vm.recentJobs[1].facts).toContain('printed yesterday')
    expect(vm.recentJobs[2].facts).toContain('printed 3 days ago')
    expect(vm.whenPrinted(recent[2])).toBe('printed 3 days ago')
    w.destroy()
  })

  it('offers the film switch only when timelapse is supported and configured', () => {
    const off = setup()
    expect(off.vm.filmChoice).toBeUndefined()
    off.w.destroy()
    const on = setup({ timelapse: true })
    expect(on.vm.filmChoice).toMatchObject({ on: true, line: 'Each layer' })
    on.vm.filmChoice.set(false)
    expect(socket.machineTimelapseSetSettings).toHaveBeenCalledWith({ enabled: false })
    on.w.destroy()
  })

  it('pagePath scopes a page to the active printer', () => {
    const { vm, w } = setup()
    expect(typeof vm.pagePath('/control')).toBe('string')
    w.destroy()
  })
})

describe('OverviewMixin.printAgain', () => {
  it('sends nothing when the printer cannot be controlled', async () => {
    const { vm, w } = setup()
    ;(w.vm as any).$store.getters['auth/getAuthenticated'] = false
    await vm.printAgain('a.gcode')
    expect(socket.printerPrintStart).not.toHaveBeenCalled()
    w.destroy()
  })
})
