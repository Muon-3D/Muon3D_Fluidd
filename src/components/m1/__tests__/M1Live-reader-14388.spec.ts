import Vue from 'vue'
import Vuex from 'vuex'
import { shallowMount } from '@vue/test-utils'
import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readers } from '../../../../tests/unit/preview-worker'
import { gcodePreview } from '@/store/gcodePreview'
import { defaultState as previewState } from '@/store/gcodePreview/state'
import { defaultState as printerState } from '@/store/printer/state'
import { getters as printerGetters } from '@/store/printer/getters'
import { httpClientActions } from '@/api/httpClientActions'
import { takeParked } from '@/services/m1-3d/parked'
import type { Ask, Answer } from '@/services/m1-3d/look/serve'
import { fastPercent, peakFlow, speedChoices } from '@/services/control/speed'
import { toolpathFrom, toolpathFromGcode } from '@/services/m1-3d/toolpath'
import parseGcode from '@/workers/parseGcode'
import M1Live from '../M1Live.vue'

Vue.use(Vuex)
vi.mock('@/workers/parseGcode.worker.ts?worker', async () => ({
  default: (await import('../../../../tests/unit/preview-worker')).PreviewWorker
}))
vi.mock('@/services/m1-3d/look/model', () => ({ loadModel: async () => new ArrayBuffer(0) }))
// Keep the actual viewer and page renderer selection. Observe what would go to
// WebGL, or through the worker's message port, without claiming to paint pixels.
const engine = vi.hoisted(() => ({
  setPrint: vi.fn(),
  draw: vi.fn(),
  settle: vi.fn(),
  setLoose: vi.fn(),
  setScreen: vi.fn(),
  setNib: vi.fn(),
  * warm () { yield }
}))
vi.mock('@/services/m1-3d/look/engine', () => ({ createEngine: async () => engine }))
vi.mock('@/services/m1-3d/look/look.worker.ts?worker', () => ({
  default: class {
    onmessage!: (event: { data: Answer }) => void
    postMessage (a: Ask) {
      if (a.t === 'start') this.onmessage({ data: { t: 'ready', soft: false, renderer: 'GPU', ms: 1 } })
      if (a.t === 'print') engine.setPrint(a.positions)
      if (a.t === 'frame') {
        engine.draw(a.f)
        this.onmessage({ data: { t: 'drawn', how: 'all', whole: true, ms: 1 } })
      }
    }

    terminate () {}
  }
}))

const text = [
  '; filament_max_volumetric_speed = 12',
  'EXCLUDE_OBJECT_DEFINE NAME=part POLYGON=[[10,10],[30,10],[30,30]]',
  'G90', 'M83', 'G1 X10 Y10 F1200', 'G1 Z0.2', 'G1 X30 E1', 'G1 Y30 E1',
  'G1 Z0.4', 'G1 X10 E1', 'G1 Y10 E1', ''
].join('\n')
const modes = [
  { mode: 'as this browser draws it', worker: true, gpu: true, forceSoft: false },
  { mode: 'the page itself draws with a graphics chip', worker: false, gpu: true, forceSoft: false },
  { mode: 'a graphics chip but no worker canvas', worker: false, gpu: true, forceSoft: false, noCanvas: true },
  { mode: 'the page itself detects software graphics', worker: false, gpu: false, forceSoft: false },
  { mode: 'the page itself, without a graphics chip', worker: false, gpu: true, forceSoft: true }
]

function printing (size: number) {
  const printer = printerState()
  const file = { filename: 'part.gcode', path: '', size, estimated_time: 1200, layer_count: 2, filament_total: 4 }
  Object.assign(printer.printer, {
    current_file: { ...file },
    motion_report: {},
    print_stats: { state: 'printing', filename: file.filename, print_duration: 600, info: { current_layer: 1 } },
    virtual_sdcard: { file_position: text.indexOf('G1 Z0.4'), progress: 0.5 },
    idle_timeout: { state: 'Printing' }
  })
  const store = new Vuex.Store<any>({
    state: {
      socket: { open: true, acceptingNotifications: true },
      config: {
        apiUrl: '',
        uiSettings: {
          general: { printProgressCalculation: ['file'], printEtaCalculation: ['file', 'slicer'] },
          gcodePreview: { minLayerHeight: 0.1 }
        }
      },
      console: { console: [] },
      version: {}
    },
    getters: {
      'socket/getConnectionState': () => true,
      'wait/hasWait': () => () => false,
      'server/getInfo': () => ({ klippy_state: 'ready', klippy_connected: true })
    },
    modules: {
      printer: { namespaced: true, state: printer, getters: printerGetters },
      gcodePreview: { ...gcodePreview, state: previewState() }
    }
  })
  const wrapper = shallowMount(M1Live, {
    store,
    propsData: { state: 'printing' },
    mocks: { $t: (key: string) => key, $vuetify: { theme: { dark: true }, breakpoint: {} }, $waits: {} },
    computed: { dark: () => true }
  })
  return { store, wrapper, file }
}

afterEach(() => {
  takeParked()?.viewer.dispose()
  readers.splice(0).forEach(r => r.terminate())
  localStorage.removeItem('m1worker')
  localStorage.removeItem('m1soft')
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe.each(modes)('KAN-14388 · $mode', ({ worker, gpu, forceSoft, noCanvas }) => {
  // The reported size selects the real code path. Use a short two-layer body.
  it.each([15, 60])('reads a job reported as %i MiB once and keeps the expected data', async mb => {
    vi.spyOn(navigator, 'vendor', 'get').mockReturnValue('')
    if (!worker && !noCanvas) localStorage.setItem('m1worker', '0')
    if (forceSoft) localStorage.setItem('m1soft', '1')
    const gl = { getParameter: () => gpu ? 'GPU' : 'SwiftShader', getExtension: () => null, isContextLost: () => false }
    vi.stubGlobal('OffscreenCanvas', noCanvas ? undefined : class { getContext () { return gl } })
    const transfer = vi.fn(() => new OffscreenCanvas(1, 1))
    const canvas = HTMLCanvasElement.prototype
    const original = Object.getOwnPropertyDescriptor(canvas, 'transferControlToOffscreen')
    Object.defineProperty(canvas, 'transferControlToOffscreen', { configurable: true, value: noCanvas ? undefined : transfer })
    vi.spyOn(canvas, 'getContext').mockReturnValue(gl as unknown as WebGL2RenderingContext)
    vi.spyOn(canvas, 'clientWidth', 'get').mockReturnValue(600)
    vi.spyOn(canvas, 'clientHeight', 'get').mockReturnValue(500)
    vi.stubGlobal('ResizeObserver', function (cb: () => void) {
      return { observe: cb, disconnect () {} }
    })
    vi.stubGlobal('IntersectionObserver', class { observe () {} disconnect () {} })
    // The real HTTP client awaits an interceptor before reaching its adapter.
    // Counting only calls to serverFilesGet would miss cancellation in that gap.
    const adapter = vi.fn(async config => ({ config, status: 200, statusText: 'OK', headers: {}, data: new TextEncoder().encode(text).buffer }))
    const client = axios.create({ adapter })
    client.interceptors.request.use(async config => config)
    vi.spyOn(httpClientActions, 'serverFilesGet').mockImplementation((path, options) => client.get(path, options))

    const { store, wrapper, file } = printing(mb * 1024 * 1024)
    const vm = wrapper.vm as any
    try {
      vm.armed = true
      await vm.start()
      await new Promise<void>(resolve => setImmediate(resolve))
      expect(adapter).toHaveBeenCalledOnce()
      expect(adapter.mock.calls[0][0].url).toBe('gcodes/part.gcode')
      await vi.waitFor(() => expect(vm.printPath?.count).toBe(4))
      expect(transfer).toHaveBeenCalledTimes(worker ? 1 : 0)
      const { moves } = parseGcode(text, () => {})
      const expected = mb === 15 ? toolpathFrom(moves) : toolpathFromGcode(new TextEncoder().encode(text))
      expect(vm.printPath.count).toBe(expected.count)
      expect([...vm.printPath.positions]).toEqual([...expected.positions])
      expect([...vm.printPath.ends]).toEqual([...expected.ends])
      if (gpu && !forceSoft) {
        await vi.waitFor(() => expect(engine.draw.mock.calls.some(([f]) => f.done === 2)).toBe(true))
        const sent = engine.setPrint.mock.calls.find(([positions]) => positions?.length)
        expect([...sent![0]]).toEqual([...expected.positions])
        expect(vm.shown).toBe(true)
      } else {
        expect(vm.givenUp).toBe(true)
        expect(vm.live).toBe(false)
        expect(engine.draw).not.toHaveBeenCalled()
      }
      expect(store.state.printer.printer.current_file).toEqual(file)
      expect(store.getters['printer/getPrintLayers']).toBe(2)
      expect(store.getters['printer/getPrintLayer']).toBe(1)
      expect(store.getters['printer/getTimeEstimates']).toMatchObject({ progress: 50, slicerLeft: 600, fileLeft: 600 })
      if (mb === 15) {
        expect(store.getters['gcodePreview/getFile']).toEqual(file)
        expect(store.getters['gcodePreview/getMoves']).toEqual(moves)
        expect(store.getters['gcodePreview/getLayers']).toMatchObject([{ z: 0.2 }, { z: 0.4 }])
        expect(store.getters['gcodePreview/getLayerPaths'](1).extrusions).toContain('L')
        expect(store.getters['gcodePreview/getPartPaths']).toEqual(['M10,10,L30,10,L30,30,z'])
        expect(vm.speedChoices).toEqual(speedChoices(fastPercent(peakFlow(moves), 12), true))
      } else {
        expect(store.getters['gcodePreview/getFile']).toBeUndefined()
        expect(store.getters['gcodePreview/getMoves']).toHaveLength(0)
        expect(vm.motionPath).toBeNull()
      }
      expect(adapter).toHaveBeenCalledOnce()
    } finally {
      wrapper.destroy()
      if (original) Object.defineProperty(canvas, 'transferControlToOffscreen', original)
      else Reflect.deleteProperty(canvas, 'transferControlToOffscreen')
    }
  })
})

it('still reads late metadata after permanent graphics loss and cancels on leaving', async () => {
  const request = vi.spyOn(httpClientActions, 'serverFilesGet').mockImplementation(() => new Promise(() => {}))
  const { store, wrapper } = printing(0)
  const vm = wrapper.vm as any
  try {
    vm.live = true
    vm.onPrintFile()
    expect(request).not.toHaveBeenCalled()
    vm.lost(true)
    store.state.printer.printer.current_file.size = text.length
    await Vue.nextTick()
    expect(request).toHaveBeenCalledOnce()
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(false)
  } finally {
    wrapper.destroy()
  }
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true)
})

it('keeps an active preview parser across graphics loss until the view is closed', async () => {
  const { store, wrapper } = printing(text.length)
  const vm = wrapper.vm as any
  vi.spyOn(httpClientActions, 'serverFilesGet').mockResolvedValue({ data: new TextEncoder().encode(text).buffer } as never)
  try {
    vm.live = true
    await vm.loadJob()
    expect(readers).toHaveLength(1)
    vm.lost(true)
    expect(readers[0].ended).toBe(false)
    expect(store.state.gcodePreview.parserWorker).toBe(readers[0])
  } finally {
    wrapper.destroy()
  }
  expect(readers[0].ended).toBe(true)
})

it('does not start a read on late metadata when the fallback has gone offline', async () => {
  const request = vi.spyOn(httpClientActions, 'serverFilesGet').mockImplementation(() => new Promise(() => {}))
  const { store, wrapper } = printing(0)
  const vm = wrapper.vm as any
  try {
    vm.live = true
    vm.lost(true)
    await wrapper.setProps({ state: 'offline' })
    store.state.printer.printer.current_file.size = text.length
    await Vue.nextTick()
    expect(request).not.toHaveBeenCalled()
  } finally {
    wrapper.destroy()
  }
})
