import Vue from 'vue'
import Vuex from 'vuex'
import { isDeepStrictEqual } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readers } from '../../../../tests/unit/preview-worker'
import { gcodePreview } from '..'
import { defaultState } from '../state'
import parseGcode from '@/workers/parseGcode'
import { motionPathFrom } from '@/services/m1-3d/motion'
import { toolpathFrom } from '@/services/m1-3d/toolpath'
import { peakFlow } from '@/services/control/speed'

vi.mock('@/workers/parseGcode.worker.ts?worker', async () => ({
  default: (await import('../../../../tests/unit/preview-worker')).PreviewWorker
}))

Vue.use(Vuex)
afterEach(() => readers.splice(0).forEach(r => r.terminate()))

function preview () {
  const state = defaultState()
  const store = new Vuex.Store<any>({
    strict: true,
    state: {
      config: { apiUrl: '', uiSettings: { gcodePreview: { minLayerHeight: 0.1 } } },
      printer: { printer: { configfile: { settings: { extruder: { filament_diameter: 2.85 } } } } }
    },
    mutations: {
      switchPrinter (state) { state.config.apiUrl = 'other' }
    },
    modules: { gcodePreview: { ...gcodePreview, state } }
  })
  const open = (gcode: ArrayBuffer, filename = 'part.gcode') =>
    store.dispatch('gcodePreview/loadGcode', { file: { filename, size: gcode.byteLength }, gcode })
  const finished = () => new Promise<void>(resolve => {
    if (!state.parserWorker) return resolve()
    const unwatch = store.watch(() => state.parserWorker, worker => {
      if (!worker) { unwatch(); resolve() }
    })
  })
  return { state, store, open, finished }
}

const encode = (text: string) => new TextEncoder().encode(text).buffer

describe('preview worker and page', () => {
  it('yields between move batches, transfers the original bytes and reuses the exact paths and flow', async () => {
    const { state, open, finished } = preview()
    const text = 'G92 X5 Y1\nG91\n' + 'G1 X1.25 Y.2 E.05 F1234\nG1 X-1.25 Y-.2 E.05\n'.repeat(12_000)
    const bytes = encode(text)
    await open(bytes)
    await finished()
    const worker = readers[0]
    expect(worker.batches).toBe(Math.ceil(24000 / 1024))
    expect(worker.pressedBetween).toBe(true)
    expect(bytes.byteLength).toBe(0)
    expect(worker.ended).toBe(true)
    expect(state.moves.length).toBe(24000)
    expect(Reflect.set(state.moves, 0, state.moves[1])).toBe(false)
    expect(Reflect.deleteProperty(state.moves, 0)).toBe(false)
    expect(Reflect.defineProperty(state.moves, 'length', { value: 0 })).toBe(false)
    expect(() => state.moves.push(state.moves[1])).toThrow()
    expect(state.moves).not.toHaveProperty('__ob__')
    expect(state.moves.every(Object.isFrozen)).toBe(true)
    const { moves } = parseGcode(text, () => {})
    expect(moves.every((m, i) => isDeepStrictEqual(m, state.moves[i]))).toBe(true)
    const expected = { motion: motionPathFrom(moves), print: toolpathFrom(moves) }
    for (const kind of ['motion', 'print'] as const) {
      const path = state.paths![kind]!
      for (const [key, value] of Object.entries(expected[kind])) {
        const actual = (path as any)[key]
        if (typeof value === 'number') expect(actual).toBe(value)
        else expect(Buffer.compare(Buffer.from(actual.buffer), Buffer.from(value.buffer)), key).toBe(0)
      }
    }
    expect(state.peakFlow).toBe(peakFlow(moves, 2.85))
  })

  it('does not freeze or walk an entire collection on the last turn', async () => {
    const { state, open, finished } = preview()
    const freeze = Object.freeze
    const large: number[] = []
    const spy = vi.spyOn(Object, 'freeze').mockImplementation(((value: object) => {
      if (Array.isArray(value) && value.length > 1024) large.push(value.length)
      return freeze(value)
    }) as typeof Object.freeze)
    try {
      await open(encode('G1 X1 E1\n'.repeat(20000)))
      await finished()
    } finally {
      spy.mockRestore()
    }
    expect(state.moves).toHaveLength(20000)
    expect(large).toEqual([])
  })

  it('transfers a 60 MiB manual preview with the final move and the slicer settings at the end', async () => {
    const { state, store, open, finished } = preview()
    const bytes = new Uint8Array(60 * 1024 * 1024).fill(59)
    const tail = new TextEncoder().encode('\nG1 X42 F600\n; max_volumetric_speed = 7')
    bytes.set(tail, bytes.length - tail.length)
    const expected = bytes.length - tail.length + 1
    const start = performance.now()
    await open(bytes.buffer)
    const handoff = performance.now() - start
    expect(bytes.byteLength).toBe(0)
    await finished()
    const longest = Math.max(handoff, readers[0].longest)
    console.info('60 MiB manual preview, longest page work (ms)', longest)
    expect(longest).toBeLessThanOrEqual(50)
    expect(state.moves).toEqual([{ x: 42, f: 600, filePosition: expected }])
    expect(state.maxFlow).toBe(7)
    expect(store.getters['gcodePreview/getLayers']).toEqual([{ z: 0, move: 0, filePosition: expected }])
  })

  it('preserves arcs, extrusion, layers, parts, progress and flow at batch boundaries', async () => {
    const { state, open, finished } = preview()
    const text = '; µ\r\nM82\nG1 X1 Z0.125 F1200\n' + 'G1 E1\n'.repeat(2046) +
      'SET_PRINT_STATS_INFO CURRENT_LAYER=1\nG2 X5 Y4 I2 J0 E2\nG3 R1 K0 X8 E3\nG10\nG11\n' +
      'EXCLUDE_OBJECT_DEFINE POLYGON=[[0,2],[1,3]]\n; filament_max_volumetric_speed = 12'
    const bytes = encode(text)
    const size = bytes.byteLength
    await open(bytes)
    await finished()
    const original = parseGcode(text, () => {})
    expect(state.moves).toStrictEqual(original.moves)
    expect(state.layers).toEqual(original.layers)
    expect(state.parts).toEqual(original.parts)
    expect(state.maxFlow).toBe(12)
    expect(state.parserProgress).toBe(size)
  })

  it('limits each outline reply by points and keeps every polygon including empty ones', async () => {
    const { state, open, finished } = preview()
    const points = Array.from({ length: 4097 }, (_, i) => [i, -i])
    const text = 'G1 X1\n' + [points, [], [[7, 8]]].map(p => 'EXCLUDE_OBJECT_DEFINE POLYGON=' + JSON.stringify(p)).join('\n')
    const sizes: number[] = []
    await open(encode(text))
    readers[0].addEventListener('message', event => {
      const { data } = event as MessageEvent
      if (data.action === 'outline') sizes.push(data.points.length)
    })
    await finished()
    expect(sizes).toEqual([1024, 1024, 1024, 1024, 1, 0, 1])
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1024)
    expect(state.parts).toStrictEqual(parseGcode(text, () => {}).parts)
  })

  it('rejects a pending reply after switching printers', async () => {
    const { state, open, store, finished } = preview()
    await open(encode('G1 X5 E2'))
    store.commit('switchPrinter')
    await finished()
    expect(state.moves).toHaveLength(0)
    expect(state.file).toBeUndefined()
    expect(readers[0].ended).toBe(true)
  })

  it('ends an old reader immediately, even with a late reply, and ends the next on reset', async () => {
    const { state, store, open } = preview()
    await open(encode('G1 X1'))
    const first = readers[0]
    await open(encode('G1 X2'), 'next.gcode')
    expect(first.ended).toBe(true)
    first.dispatchEvent(new MessageEvent('message', { data: { action: 'progress', filePosition: 99 } }))
    first.dispatchEvent(new ErrorEvent('error'))
    expect(state.parserProgress).toBe(0)
    expect(state.file?.filename).toBe('next.gcode')
    expect(state.parserWorker).toBe(readers[1])
    await store.dispatch('gcodePreview/reset')
    expect(readers[1].ended).toBe(true)
    expect(state.file).toBeUndefined()
    expect(state.parserWorker).toBeNull()
  })

  it('cancels during delivery without publishing partial moves', async () => {
    const { state, store, open, finished } = preview()
    await open(encode('G1 X1\n'.repeat(5000)))
    readers[0].addEventListener('message', e => {
      if ((e as MessageEvent).data.action === 'moves') store.dispatch('gcodePreview/terminateParserWorker')
    })
    await finished()
    expect(readers[0].batches).toBe(1)
    expect(readers[0].ended).toBe(true)
    expect(state.moves).toHaveLength(0)
    expect(state.file).toBeUndefined()
    expect(state.paths).toBeNull()
  })

  it.each(['error', 'messageerror'])('clears a failed worker and explains memory pressure on %s', async event => {
    const { state, open } = preview()
    await open(encode('G1 X1'))
    readers[0].dispatchEvent(new Event(event))
    expect(readers[0].ended).toBe(true)
    expect(state.parserWorker).toBeNull()
    expect(state.parserError).toMatch(/memory/i)
    expect(state.file).toBeUndefined()
    expect(state.moves).toHaveLength(0)
  })
})

describe('reader inactivity', () => {
  afterEach(() => { vi.useRealTimers() })

  it('renews the deadline on progress and batches, then clears a silent reader', async () => {
    const { state, open } = preview()
    vi.useFakeTimers()
    await open(encode('G1 X1'))
    const worker = readers[0]
    for (const data of [{ action: 'progress', filePosition: 1 }, { action: 'layers', layers: [] }]) {
      vi.advanceTimersByTime(29_999)
      expect(worker.ended).toBe(false)
      worker.dispatchEvent(new MessageEvent('message', { data }))
    }
    vi.advanceTimersByTime(29_999)
    expect(worker.ended).toBe(false)
    vi.advanceTimersByTime(1)
    expect(worker.ended).toBe(true)
    expect(state.parserWorker).toBeNull()
    expect(state.file).toBeUndefined()
    expect(state.parserError).toMatch(/stopped responding/i)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels the deadline on reset and ignores all later events', async () => {
    const { state, open, store } = preview()
    vi.useFakeTimers()
    await open(encode('G1 X1'))
    expect(vi.getTimerCount()).toBe(1)
    await store.dispatch('gcodePreview/reset')
    readers[0].dispatchEvent(new Event('error'))
    expect(vi.getTimerCount()).toBe(0)
    expect(state.parserError).toBe('')
  })
})
