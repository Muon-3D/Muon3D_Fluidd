import { beginDownload } from '@/services/gcode-preview/download'
import Vue from 'vue'
import { readers } from '../../../../tests/unit/preview-worker'
import { toolpathFrom, toolpathFromGcode } from '@/services/m1-3d/toolpath'
import { motionPathFrom } from '@/services/m1-3d/motion'
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/workers/parseGcode.worker.ts?worker', async () => ({
  default: (await import('../../../../tests/unit/preview-worker')).PreviewWorker
}))
vi.mock('@/services/m1-3d/parked', () => ({
  built: vi.fn(async () => {}),
  canDrawWebgl: vi.fn(() => true),
  loadViewer: vi.fn(async () => ({})),
  newCanvas: vi.fn(() => document.createElement('canvas')),
  park: vi.fn(),
  prebuild: vi.fn(async () => {}),
  takeParked: vi.fn(() => null),
  viewerKey: vi.fn(() => 'auto/auto')
}))
vi.mock('@/services/startup/idle', () => ({ afterFirstPaint: vi.fn() }))
vi.mock('@/services/m1-3d/live-sync', () => {
  const sync = {
    clips: { reducedMotion: false, words: '' },
    setUsed: vi.fn(),
    setHoming: vi.fn(),
    homing: { now: 'none' },
    setMachine: vi.fn(),
    unseen: vi.fn(),
    newPrint: vi.fn(),
    setPose: vi.fn(),
    observe: vi.fn(),
    setPath: vi.fn(),
    setFileDone: vi.fn(),
    follow: vi.fn(),
    trace: { clear: vi.fn() }
  }
  return { liveSyncFor: vi.fn(() => sync) }
})
const cloud = vi.hoisted(() => ({ cloudState: { activePrinterId: null as string | null } }))
vi.mock('@/services/muon-cloud/state', () => cloud)
const http = vi.hoisted(() => ({ serverFilesGet: vi.fn() }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: http }))

const { default: M1Live } = await import('../M1Live.vue')

/** A part `layers` high, one extruding line a layer, then `padding` bytes of slicer comments. */
function gcode (layers: number, padding = 0): string {
  const lines = ['G90', 'M82', 'G92 E0', 'G1 X100 Y100 F9000']
  for (let n = 1; n <= layers; n++) lines.push(`G1 Z${(0.2 * n).toFixed(1)}`, `G1 X${n % 2 ? 80 : 120} Y100 E${n}`)
  return lines.join('\n') + '\n' + ';'.repeat(padding)
}

function mount (file: { size: number }, text: string) {
  const dispatch = vi.fn()
  const printer = {
    toolhead: { position: [0, 0, 0, 0], homed_axes: 'xyz' },
    print_stats: Vue.observable({ state: 'printing', filename: 'parts/tray_v2_PETG.gcode' }),
    virtual_sdcard: { file_position: Math.floor(text.length / 2) },
    current_file: { filename: 'tray_v2_PETG.gcode', path: 'parts', size: file.size },
    idle_timeout: {},
    configfile: {},
    save_variables: {}
  }
  const $store = {
    state: {
      printer: { printer },
      gcodePreview: Vue.observable({ parserWorker: null as object | null }),
      console: { console: [] },
      config: Vue.observable({ apiUrl: '', uiSettings: { general: {} } }),
      socket: { open: true },
      version: {}
    },
    getters: new Proxy({ 'printer/getPrintProgress': 0.5, 'printer/getPins': [], 'printer/getAllLeds': [], 'gcodePreview/getFile': undefined } as Record<string, unknown>, {
      get: (t, key) => t[key as string] ?? (() => undefined)
    }),
    dispatch,
    subscribeAction: vi.fn(() => () => {})
  }
  const wrapper = shallowMount(M1Live, {
    mocks: { $t: (key: string) => key, $store, $vuetify: { theme: { dark: true }, breakpoint: {} }, $waits: {} },
    computed: { dark: () => true }
  })
  ;(wrapper.vm as any).live = true
  return { wrapper, dispatch }
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class { observe () {} disconnect () {} })
  http.serverFilesGet.mockReset()
  cloud.cloudState.activePrinterId = null
})

afterEach(() => {
  readers.splice(0).forEach(r => r.terminate())
  vi.unstubAllGlobals()
})

describe('the live M1 opened part-way through a print', () => {
  it('hands off 60 MiB in at most 50 ms and draws the same last segment', async () => {
    const text = 'M83\n' + 'G1 X42 Y12 E.5\nG1 X17 Y23 E.2\n'.repeat(150_000)
    const bytes = new Uint8Array(60 * 1024 * 1024).fill(59)
    bytes.set(new TextEncoder().encode(text))
    const tail = new TextEncoder().encode('\nG1 X42 Y25 E41')
    bytes.set(tail, bytes.length - tail.length)
    const expected = toolpathFromGcode(bytes)
    http.serverFilesGet.mockResolvedValue({ data: bytes.buffer })
    const { wrapper } = mount({ size: bytes.length }, text)
    const vm = wrapper.vm as any
    const start = performance.now()
    const loading = vm.loadJob()
    await new Promise<void>(resolve => setImmediate(resolve))
    const handoff = performance.now() - start
    await loading
    const longest = Math.max(handoff, ...readers.map(r => r.longest))
    console.info('60 MiB, longest page work (ms)', longest)
    expect(longest).toBeLessThanOrEqual(50)
    expect(bytes.byteLength).toBe(0)
    expect(vm.printPath.count).toBe(expected.count)
    for (const key of ['positions', 'ends'] as const) {
      expect(Buffer.compare(Buffer.from(vm.printPath[key].buffer), Buffer.from(expected[key].buffer))).toBe(0)
    }
    wrapper.destroy()
  })

  it('takes over both paths of 300,000 moves in at most 50 ms', () => {
    const moves = Object.freeze(Array.from({ length: 300_000 }, (_, i) => Object.freeze({
      filePosition: i * 25, x: i % 100, y: i % 50, z: Math.floor(i / 500), e: 1, f: 1200
    })))
    const paths = Object.freeze({ print: toolpathFrom(moves), motion: motionPathFrom(moves) })
    const { wrapper } = mount({ size: 7_500_000 }, '')
    const vm = wrapper.vm as any
    vm.$store.getters['gcodePreview/getMoves'] = moves
    vm.$store.state.gcodePreview.paths = paths
    Object.defineProperty(vm, 'previewPath', { value: vm.jobPath })
    const start = performance.now()
    vm.onPrintFile()
    const longest = performance.now() - start
    console.info('300,000 moves, path adoption (ms)', longest)
    expect(longest).toBeLessThanOrEqual(50)
    expect(vm.printPath === paths.print).toBe(true)
    expect(vm.motionPath === paths.motion).toBe(true)
    wrapper.destroy()
  })

  it('cancels a download on leaving and ignores a late response', async () => {
    const text = gcode(4)
    http.serverFilesGet.mockResolvedValue({ data: new TextEncoder().encode(text).buffer })
    const { wrapper, dispatch } = mount({ size: text.length }, text)
    const loading = (wrapper.vm as any).loadJob()
    wrapper.destroy()
    await loading
    expect(http.serverFilesGet.mock.calls[0][1].signal.aborted).toBe(true)
    expect(dispatch).not.toHaveBeenCalledWith('gcodePreview/loadGcode', expect.anything())
  })

  it('draws everything printed so far from a job too big for the preview', async () => {
    // 14 Oct: the part started from the layer printing when the page opened;
    // a job over 16 MB was never read, so only what was laid after showed.
    const text = gcode(40, 17 * 1024 * 1024)
    http.serverFilesGet.mockResolvedValue({ data: new TextEncoder().encode(text).buffer })
    const { wrapper, dispatch } = mount({ size: text.length }, text)

    await (wrapper.vm as any).loadJob()

    expect(http.serverFilesGet).toHaveBeenCalledWith('gcodes/parts/tray_v2_PETG.gcode', { responseType: 'arraybuffer', signal: expect.any(AbortSignal) })
    expect(dispatch).not.toHaveBeenCalledWith('gcodePreview/loadGcode', expect.anything())
    const path = (wrapper.vm as any).printPath
    expect(path.count).toBe(40)
    expect(path.positions[2]).toBeCloseTo(0.2)
    wrapper.destroy()
  })

  it('tells the view while a file is read for this page, and not while it is only on its way', async () => {
    const text = gcode(40, 1024 * 1024)
    let answer: (v: unknown) => void = () => {}
    http.serverFilesGet.mockReturnValue(new Promise(resolve => { answer = resolve }))
    const { wrapper, dispatch } = mount({ size: text.length }, text)
    const vm = wrapper.vm as any
    const preview = vm.$store.state.gcodePreview
    const told: boolean[] = []
    vm.viewer = new Proxy({}, { get: (_, key) => key === 'setArriving' ? (on: boolean) => told.push(on) : () => {} })
    const loading = vm.loadJob()
    await vm.$nextTick()
    expect(told).toEqual([])
    dispatch.mockImplementation((name: string) => { if (name === 'gcodePreview/loadGcode') preview.parserWorker = {} })
    answer({ data: new TextEncoder().encode(text).buffer })
    await loading
    await vm.$nextTick()
    expect(told).toEqual([true])
    preview.parserWorker = null
    await vm.$nextTick()
    expect(told).toEqual([true, false])
    vm.viewer = null
    wrapper.destroy()
  })

  it('holds drawing only while the part worker runs and ends it on leaving, at the 96 MiB boundary', async () => {
    const text = gcode(20)
    http.serverFilesGet.mockResolvedValue({ data: new TextEncoder().encode(text).buffer })
    const { wrapper } = mount({ size: 96 * 1024 * 1024 }, text)
    const vm = wrapper.vm as any
    const loading = vm.loadJob()
    await new Promise<void>(resolve => setImmediate(resolve))
    expect(vm.linesArriving).toBe(true)
    wrapper.destroy()
    expect(readers[0].ended).toBe(true)
    await loading
    expect(vm.printPath).toBeNull()
  })

  it('reads the job over the cloud too, as it does on this network', async () => {
    // Through Muon3D the stage never read the file, and laid the part only
    // from the reports after the page opened.
    cloud.cloudState.activePrinterId = 'boxwood'
    const text = gcode(40)
    const data = new TextEncoder().encode(text).buffer
    http.serverFilesGet.mockResolvedValue({ data })
    const { wrapper, dispatch } = mount({ size: text.length }, text)

    await (wrapper.vm as any).loadJob()

    expect(http.serverFilesGet).toHaveBeenCalledWith('gcodes/parts/tray_v2_PETG.gcode', expect.objectContaining({ responseType: 'arraybuffer', signal: expect.any(AbortSignal) }))
    expect(dispatch).toHaveBeenCalledWith('gcodePreview/loadGcode', expect.objectContaining({ gcode: data }))
    wrapper.destroy()
  })

  it('ends just the worker it started on leaving', async () => {
    const text = gcode(20)
    http.serverFilesGet.mockResolvedValue({ data: new TextEncoder().encode(text).buffer })
    const { wrapper, dispatch } = mount({ size: text.length }, text)
    const vm = wrapper.vm as any
    const own = {}
    dispatch.mockImplementation((name: string) => {
      if (name === 'gcodePreview/loadGcode') vm.$store.state.gcodePreview.parserWorker = own
    })
    await vm.loadJob()
    wrapper.destroy()
    expect(dispatch).toHaveBeenCalledWith('gcodePreview/terminateParserWorker', own)
  })
  it('never races an open preview or another file picker', async () => {
    const { wrapper } = mount({ size: 60 * 1024 * 1024 }, '')
    const vm = wrapper.vm as any
    const state = vm.$store.state.gcodePreview
    state.parserWorker = {}
    await vm.loadJob()
    expect(http.serverFilesGet).not.toHaveBeenCalled()
    state.parserWorker = null
    const picker = beginDownload(state, {})
    await vm.loadJob()
    expect(http.serverFilesGet).not.toHaveBeenCalled()
    expect(picker.request.signal.aborted).toBe(false)
    picker.finish()
    wrapper.destroy()
  })

  it('drops an old job on a path change, including when only the folder changed', async () => {
    const { wrapper, dispatch } = mount({ size: 32 }, '')
    const vm = wrapper.vm as any
    http.serverFilesGet.mockResolvedValue({ data: new ArrayBuffer(32) })
    const loading = vm.loadJob()
    vm.$store.state.printer.printer.print_stats.filename = 'next/tray_v2_PETG.gcode'
    await loading
    await Vue.nextTick()
    expect(http.serverFilesGet.mock.calls[0][1].signal.aborted).toBe(true)
    expect(http.serverFilesGet).toHaveBeenCalledOnce()
    expect(dispatch).not.toHaveBeenCalledWith('gcodePreview/loadGcode', expect.anything())
    wrapper.destroy()
  })
})
