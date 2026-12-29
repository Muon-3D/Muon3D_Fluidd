import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchStageFrames } from '../../../../../e2e/control/stage-frames'
import { screenFrom } from '../../live-state'
import { nozzleGlow } from '../warmth'
import { FITTED } from '../clips/examples'
import { heat } from '../clips/heat'
import { ClipPlayer } from '../clips/play'
import { plainLook } from '../clips/look'
import type { Answer, Ask } from '../serve'

/** Whoever draws without a graphics chip: in a worker, over a picture that is kept. What it asks of the engine, and how often. */
const engine = vi.hoisted(() => ({
  drawOver: vi.fn(),
  drawQuick: vi.fn(),
  drawStrips: vi.fn(),
  settle: vi.fn(),
  setScreen: vi.fn(() => true),
  setPrint: vi.fn(),
  setNib: vi.fn(),
  setLoose: vi.fn(),
  * warm () { yield },
  keep: vi.fn(function * () { yield 1; return true })
}))
vi.mock('../engine', () => ({ createEngine: vi.fn(async () => engine) }))

const gl = { RENDERER: 1, getExtension: () => null, getParameter: () => 'SwiftShader', isContextLost: () => false }
class Canvas {
  width = 0
  height = 0
  getContext = () => gl
  addEventListener = () => {}
}
const strip = (light: number) => [[light, light, light]]
const frame = (light: number, more: Record<string, unknown> = {}) => ({
  w: 10,
  h: 10,
  ratio: 1,
  day: false,
  done: 0,
  fresh: 0,
  nib: null,
  head: 1,
  shot: { at: [0, 0, 0], yaw: 0, pitch: 0, dist: 1, scale: 1, x: 0, y: 0 },
  pose: { head: [0, 0], plate: 0, off: 0, fold: 0, unplugged: 0, lever: 0, turn: 0, push: 0 },
  look: { ...plainLook(), ledLeft: strip(light), ledRight: strip(light), ...more }
}) as unknown as Extract<Ask, { t: 'frame' }>['f']

describe('without a graphics chip', () => {
  let said: Answer[]
  let take: (a: Ask) => void
  const show = async (f: Extract<Ask, { t: 'frame' }>['f']) => {
    take({ t: 'frame', f, still: true })
    await vi.advanceTimersByTimeAsync(300)
  }
  const how = () => said.flatMap(a => a.t === 'drawn' ? [a.how] : []).at(-1)
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    vi.clearAllMocks()
    vi.resetModules()
    vi.stubGlobal('document', undefined)
    vi.stubGlobal('OffscreenCanvas', Canvas)
    const { serve } = await import('../serve')
    said = []
    take = serve(a => said.push(a))
    take({ t: 'start', canvas: new Canvas() as unknown as OffscreenCanvas, model: new ArrayBuffer(0), soft: null, low: false, glass: 'auto' })
    await vi.advanceTimersByTimeAsync(50)
    for (let i = 0; i < 12; i++) await show(frame(0.4))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('starts watching at the first fine frame and catches even one quick frame before recovery', async () => {
    vi.stubGlobal('Worker', class extends EventTarget {})
    vi.stubGlobal('stageFrames', undefined)
    watchStageFrames()
    const worker = new Worker('look')
    const replay = () => {
      for (const data of said.splice(0)) worker.dispatchEvent(new MessageEvent('message', { data }))
    }
    // Shader warm-up asks for another frame before there is a kept picture.
    expect(said.find(a => a.t === 'drawn' && a.how === 'over')).toMatchObject({ whole: false })
    replay()
    expect(window.stageFrames).toEqual({ over: 1, quickAfterOver: 0 })

    // A real change of view invalidates the picture. Don't lose the quick frame when the fine one returns.
    const turned = frame(0.4)
    turned.shot.yaw = 1
    await show(turned)
    await show(turned)
    replay()
    expect(window.stageFrames).toEqual({ over: 2, quickAfterOver: 1 })
  })

  it('keeps drawing over the fine picture through heating and the delayed screen refresh', async () => {
    engine.drawQuick.mockClear()
    engine.drawOver.mockClear()
    engine.keep.mockClear()
    said.length = 0
    const bed = { temperature: 23, target: 0 }
    const clips = new ClipPlayer([heat])
    clips.set(FITTED, 0)
    for (let i = 0; i < 24; i++) {
      const nozzle = { temperature: 100 + i, target: 160 }
      const screen = screenFrom({ nozzle, bed, connected: true, printState: 'standby', progress: 0, updating: false, homing: false, probing: false, filename: '' })
      take({ t: 'screen', screen })
      const f = frame(0.4, { nozzle: nozzleGlow(nozzle.temperature) })
      clips.set({ ...FITTED, nozzle: { now: nozzle.temperature, target: nozzle.target } }, performance.now())
      clips.frame(performance.now(), f.look)
      take({ t: 'frame', f, still: false })
      await vi.advanceTimersByTimeAsync(250)
    }
    expect(said).toContainEqual({ t: 'drawn', ms: 0, how: 'over', whole: false })
    // Once without the stationary head's shadow, then for the new temperature on the screen.
    expect(engine.keep).toHaveBeenCalledTimes(2)
    expect(engine.drawOver).toHaveBeenCalledTimes(24)
    expect(engine.drawQuick).not.toHaveBeenCalled()
  })

  it('keeps the fine picture while the strips breathe, and draws only their light', async () => {
    expect(said[0]).toMatchObject({ t: 'ready', soft: true })
    expect(engine.keep).toHaveBeenCalledTimes(1)
    engine.drawOver.mockClear()
    engine.drawQuick.mockClear()
    engine.drawStrips.mockClear()
    for (const light of [0.45, 0.5, 0.55, 0.6]) await show(frame(light))
    expect(engine.drawStrips).toHaveBeenCalledTimes(4)
    expect([engine.drawOver, engine.drawQuick].map(f => f.mock.calls.length)).toEqual([0, 0])
    expect(engine.keep).toHaveBeenCalledTimes(1)
    // The picture put aside holds from one to the next.
    expect(engine.drawStrips.mock.calls.at(-1)![3]).toBe(true)
  })

  it('breathing strips draw no coarse picture again and again while the fine one is being made: that one comes first', async () => {
    vi.resetModules()
    vi.clearAllMocks()
    // A slow computer: the fine picture takes forty pieces.
    engine.keep.mockImplementationOnce(function * () { for (let i = 0; i < 40; i++) yield i / 40; return true } as never)
    const { serve } = await import('../serve')
    said = []
    take = serve(a => said.push(a))
    take({ t: 'start', canvas: new Canvas() as unknown as OffscreenCanvas, model: new ArrayBuffer(0), soft: null, low: false, glass: 'auto' })
    await vi.advanceTimersByTimeAsync(50)
    const tell = async (f: ReturnType<typeof frame>) => {
      take({ t: 'frame', f, still: true })
      await vi.advanceTimersByTimeAsync(4)
    }
    while (!engine.keep.mock.calls.length) await tell(frame(0.4))
    const [coarse, answers] = [engine.drawQuick.mock.calls.length, said.filter(a => a.t === 'drawn').length]
    for (let i = 0; i < 6; i++) await tell(frame(0.4 + i / 50))
    expect(engine.drawQuick).toHaveBeenCalledTimes(coarse)
    // Every frame that is asked for is answered all the same.
    expect(said.filter(a => a.t === 'drawn').length).toBe(answers + 6)
    // Anything else that is new is shown at once, coarse.
    await tell({ ...frame(0.5), pose: { ...frame(0.5).pose, plate: 40 } } as ReturnType<typeof frame>)
    expect(engine.drawQuick).toHaveBeenCalledTimes(coarse + 1)
    // And then the fine one is there, with the light as it is now.
    for (let i = 0; i < 40; i++) { take({ t: 'frame', f: { ...frame(0.6), pose: { ...frame(0.6).pose, plate: 40 } } as ReturnType<typeof frame>, still: true }); await vi.advanceTimersByTimeAsync(40) }
    expect(['over', 'strips']).toContain(how())
  })

  it('shows the last strip report when the fine picture finishes even if no more frames arrive', async () => {
    engine.keep.mockClear()
    engine.drawOver.mockClear()
    engine.drawQuick.mockClear()
    engine.keep.mockImplementationOnce(function * () { for (let i = 0; i < 10; i++) yield i; return true })
    // Change the camera once to start building a new fine picture.
    const report = async (light: number) => {
      const f = frame(0.4, { ledRight: strip(light) })
      f.shot.yaw = 1
      take({ t: 'frame', f, still: true })
      await vi.advanceTimersByTimeAsync(5)
    }
    await report(0.4)
    expect(engine.keep).toHaveBeenCalledOnce()
    await report(0.6)
    await report(0.8)
    expect(engine.drawOver).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(100)
    expect(engine.drawQuick).toHaveBeenCalledOnce()
    expect(engine.keep).toHaveBeenCalledOnce()
    expect(engine.drawOver.mock.calls.at(-1)?.[0].look).toMatchObject({ ledLeft: strip(0.4), ledRight: strip(0.8) })
  })

  it('draws the rest again as soon as anything else is new, and puts it aside anew', async () => {
    await show(frame(0.5))
    expect(how()).toBe('strips')
    const moved = { ...frame(0.6), pose: { ...frame(0.6).pose, head: [3, 0] } } as typeof frame extends (...a: any[]) => infer F ? F : never
    engine.drawStrips.mockClear()
    take({ t: 'frame', f: moved, still: false })
    await vi.advanceTimersByTimeAsync(5)
    expect(how()).toBe('over')
    // Its belts still run in that frame; the next ones stand.
    for (let i = 0; i < 6; i++) await show({ ...moved })
    expect(how()).toBe('strips')
    expect(engine.drawStrips.mock.calls[0][3]).toBe(false)
  })

  it('builds nothing while it is held, says that it is at work, and goes on afterwards', async () => {
    vi.resetModules()
    vi.clearAllMocks()
    const { serve } = await import('../serve')
    said = []
    take = serve(a => said.push(a))
    take({ t: 'start', canvas: new Canvas() as unknown as OffscreenCanvas, model: new ArrayBuffer(0), soft: null, low: false, glass: 'auto' })
    take({ t: 'hold', on: true })
    await vi.advanceTimersByTimeAsync(50)
    await show(frame(0.4))
    await vi.advanceTimersByTimeAsync(3000)
    expect([engine.drawQuick, engine.drawOver, engine.keep].map(f => f.mock.calls.length)).toEqual([0, 0, 0])
    expect(said.filter(a => a.t === 'busy').length).toBeGreaterThan(10)
    take({ t: 'hold', on: false })
    for (let i = 0; i < 6; i++) await show(frame(0.4))
    expect(engine.keep).toHaveBeenCalledTimes(1)
  })

  it('doesn’t take an old picture for the new print', async () => {
    await show(frame(0.5))
    expect(how()).toBe('strips')
    engine.drawStrips.mockClear()
    take({ t: 'loose', positions: new Float32Array(0) } as unknown as Ask)
    take({ t: 'frame', f: frame(0.5), still: true })
    await vi.advanceTimersByTimeAsync(5)
    expect(how()).toBe('over')
    expect(engine.drawStrips).not.toHaveBeenCalled()
  })
})
