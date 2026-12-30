import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Answer, Ask } from '../serve'

/** Whoever draws, in the test's hands: what it was asked, and what it says. */
const drawer = vi.hoisted(() => ({ asked: [] as Array<{ t: string }>, say: (() => {}) as (a: unknown) => void }))
vi.mock('../serve', () => ({
  serve: (hear: (a: Answer) => void) => {
    drawer.say = hear as (a: unknown) => void
    return (a: Ask) => { drawer.asked.push(a) }
  }
}))
/** The workers that thin a big print, in the test's hands too. */
const thinners = vi.hoisted(() => [] as Array<{ asked: Float32Array[], ended: boolean, onmessage: ((e: unknown) => void) | null }>)
vi.mock('../thin.worker.ts?worker', () => ({
  default: function () {
    const own = { asked: [] as Float32Array[], ended: false, onmessage: null as ((e: unknown) => void) | null, onerror: null, postMessage: (p: Float32Array) => { own.asked.push(p) }, terminate: () => { own.ended = true } }
    thinners.push(own)
    return own
  }
}))
vi.mock('../choice', () => ({ workerDraws: () => false, softChoice: () => null, cutChoice: () => undefined, keyChoice: () => undefined }))

const { createLookViewer } = await import('../look-viewer')
const { LiveSync } = await import('../../live-sync')
const { FITTED } = await import('../clips/examples')
const { NOTHING_KNOWN } = await import('../clips/state')
const { modelSettings } = await import('../../device-settings')

describe('the live view, while whoever draws is silent', () => {
  let view: ReturnType<typeof createLookViewer>
  let sync: InstanceType<typeof LiveSync>
  const heard = { frame: vi.fn(), stall: vi.fn(), gone: vi.fn() }
  const frames = () => drawer.asked.filter(a => a.t === 'frame').length
  const lastFrame = () => drawer.asked.filter(a => a.t === 'frame').at(-1) as Extract<Ask, { t: 'frame' }>
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  const drawn = () => drawer.say({ t: 'drawn', ms: 5, how: 'all', whole: true })
  const change = (plate: 'on' | 'off') => {
    sync.setMachine({ ...FITTED, plate }, performance.now())
    view.wake()
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] })
    drawer.asked = []
    Object.values(heard).forEach(f => f.mockReset())
    vi.stubGlobal('IntersectionObserver', class { observe () {} disconnect () {} })
    vi.stubGlobal('ResizeObserver', function (cb: () => void) {
      return { observe: cb, disconnect () {} }
    })
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener () {}, removeEventListener () {} }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const canvas = document.createElement('canvas')
    Object.defineProperties(canvas, { clientWidth: { value: 600 }, clientHeight: { value: 500 } })
    view = createLookViewer(canvas, Promise.resolve(new ArrayBuffer(0)))
    view.onFrame = heard.frame
    view.onStall = heard.stall
    view.onGone = heard.gone
    view.setActive(true)
    sync = new LiveSync()
    sync.setMachine({ ...FITTED }, 0)
    view.follow(sync)
    await pass(20)
  })
  afterEach(() => {
    modelSettings.animations = null
    view.dispose()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  const begin = async () => {
    drawer.say({ t: 'ready', soft: false, renderer: 'test', ms: 1 })
    await pass(100)
    expect(frames()).toBe(1)
    drawn()
    await pass(100)
    expect(heard.frame).toHaveBeenCalled()
  }

  describe('takes over from the still picture', () => {
    const HIGH = { x: 100, y: 90, z: 20, led: false, progress: 0 }
    /** The plate's height in each picture, from the first on; the still shows it at -13.6. */
    const heights = () => drawer.asked.filter(a => a.t === 'frame').map(a => (a as Extract<Ask, { t: 'frame' }>).f.pose.plate)
    const STILL = -13.59
    const takeOver = async (soft = false) => {
      sync.setPose(HIGH)
      drawer.say({ t: 'ready', soft, renderer: 'test', ms: 1 })
      for (let i = 0; i < 80; i++) {
        await pass(20)
        drawer.say({ t: 'drawn', ms: 5, how: soft ? 'over' : 'all', whole: true })
      }
    }
    const reported = async () => {
      change('on')
      await pass(200)
      return heights().at(-1)!
    }

    it.each(['idle', 'printing'] as const)('%s: from the same place, in the same view, and is where the printer says in under a second', async activity => {
      modelSettings.animations = true
      sync.setMachine({ ...FITTED, activity }, 0)
      await takeOver()
      const [seen, there] = [heights(), await reported()]
      expect(seen[0]).toBeCloseTo(STILL, 1)
      expect(Math.abs(there - STILL)).toBeGreaterThan(20)
      // Without a jump, and never the other way.
      seen.slice(1).forEach((h, i) => expect(Math.abs(h - seen[i])).toBeLessThan(Math.abs(there - STILL) * 0.12))
      expect(seen.filter(h => Math.abs(h - there) > 0.01).length).toBeLessThan(1000 / 33)
      expect(seen.at(-1)).toBeCloseTo(there, 2)
      // The camera doesn't turn meanwhile.
      const turned = drawer.asked.filter(a => a.t === 'frame').map(a => (a as Extract<Ask, { t: 'frame' }>).f.shot).map(({ yaw, pitch }) => [yaw, pitch].join())
      expect(new Set(turned).size).toBe(1)
    })

    it.each([
      ['paused', { activity: 'paused' }],
      ['stopped', { activity: 'stopped' }],
      ['a fault', { activity: 'fault' }],
      ['nobody knows', { activity: 'unknown' }],
      ['not heard', { heard: false }]
    ] as const)('%s: everything is at its reported place at once', async (_, part) => {
      modelSettings.animations = true
      sync.setMachine({ ...FITTED, ...part }, 0)
      await takeOver()
      expect(new Set(heights().map(h => h.toFixed(2))).size).toBe(1)
      expect(Math.abs(heights()[0] - STILL)).toBeGreaterThan(20)
    })

    it('without a graphics chip: the same', async () => {
      modelSettings.animations = true
      await takeOver(true)
      expect(new Set(heights().map(h => h.toFixed(2))).size).toBe(1)
      expect(Math.abs(heights()[0] - STILL)).toBeGreaterThan(20)
    })

    it('with less motion: the same', async () => {
      modelSettings.animations = false
      await takeOver()
      expect(new Set(heights().map(h => h.toFixed(2))).size).toBe(1)
      expect(Math.abs(heights()[0] - STILL)).toBeGreaterThan(20)
    })

    it('the printer moves meanwhile: from the next picture on it is where the printer says', async () => {
      modelSettings.animations = true
      sync.setPose(HIGH)
      drawer.say({ t: 'ready', soft: false, renderer: 'test', ms: 1 })
      for (let i = 0; i < 15; i++) {
        await pass(20)
        drawn()
      }
      const before = heights().at(-1)!
      sync.setPose({ ...HIGH, z: 20.4 })
      view.wake()
      await pass(40)
      const at = heights().at(-1)!
      for (let i = 0; i < 40; i++) {
        drawn()
        await pass(20)
      }
      const there = heights().at(-1)!
      expect(Math.abs(before - there)).toBeGreaterThan(10)
      expect(Math.abs(at - there)).toBeLessThan(0.5)
    })
  })

  it('sends each loose line with its own size, keeping the live trace buffers', async () => {
    sync.trace.add([199, 0.9, 0.9])
    sync.trace.add([139, 0.9, 0.9], 1.44, 1.6, 0.9)
    sync.trace.add([139, 4.8, 0.9], 0.9, 1, 0.9)
    await begin()
    const sent = drawer.asked.find(a => a.t === 'loose') as Extract<Ask, { t: 'loose' }>
    expect(sent.sizes).toEqual(new Float32Array([1.6, 0.9, 1, 0.9]))
    expect(sent.sizes.buffer).not.toBe(sync.trace.sizes.buffer)
    expect(sent.positions.length).toBe(12)
  })

  it('without a graphics chip, holds its drawing while a print’s lines arrive, and draws as soon as they are here', async () => {
    const holds = () => drawer.asked.filter(a => a.t === 'hold').map(a => (a as Extract<Ask, { t: 'hold' }>).on)
    view.setArriving(true)
    expect(holds()).toEqual([true])
    drawer.say({ t: 'ready', soft: true, renderer: 'SwiftShader', ms: 1 })
    await pass(3000)
    expect(frames()).toBe(0)
    view.setArriving(false)
    await pass(100)
    expect(holds()).toEqual([true, false])
    expect(frames()).toBe(1)
    drawer.say({ t: 'drawn', ms: 5, how: 'over', whole: true })
    // One that is shown goes on, twice a second.
    view.setArriving(true)
    const had = frames()
    for (let i = 0; i < 40; i++) {
      change(i % 2 ? 'on' : 'off')
      await pass(50)
      drawer.say({ t: 'drawn', ms: 5, how: 'over', whole: true })
    }
    expect(frames() - had).toBeGreaterThanOrEqual(2)
    expect(frames() - had).toBeLessThanOrEqual(5)
    // It never waits for lines that don't come.
    await pass(15_000)
    expect(holds()).toEqual([true, false, true, false])
  })

  it('with a graphics chip, draws on while a print’s lines arrive', async () => {
    view.setArriving(true)
    await begin()
    change('off')
    await pass(100)
    expect(frames()).toBeGreaterThan(1)
  })

  it('hands on the strips light by light as the printer reports them, neither darker nor in another colour', async () => {
    await begin()
    view.setLeds([[0.4, 0.3, 0.2], [1, 0, 0]], [[0.3, 0.5, 0.12, 0]])
    await pass(100)
    const { look } = lastFrame().f
    expect([look.ledLeft, look.ledRight]).toEqual([[[0.4, 0.3, 0.2], [1, 0, 0]], [[0.3, 0.5, 0.12]]])
    drawn()
    // A strip with a white light of its own: that is in all three.
    view.setLeds([[0, 0, 0, 0.5]], [])
    await pass(100)
    expect(lastFrame().f.look.ledLeft[0].every(v => v > 0.3 && v <= 0.5)).toBe(true)
  })

  it('says that what it shows is no longer now, and after a while that it is gone', async () => {
    await begin()
    change('off')
    await pass(100)
    expect(frames()).toBe(2)
    await pass(2000)
    expect(heard.stall).not.toHaveBeenCalled()
    await pass(1500)
    expect(heard.stall).toHaveBeenCalledTimes(1)
    expect(heard.gone).not.toHaveBeenCalled()
    await pass(10_000)
    expect(heard.gone).toHaveBeenCalledTimes(1)
  })

  it('goes on when the answer comes late', async () => {
    await begin()
    change('off')
    await pass(5000)
    expect(heard.stall).toHaveBeenCalledTimes(1)
    heard.frame.mockReset()
    drawn()
    expect(heard.frame).toHaveBeenCalledTimes(1)
    change('on')
    await pass(100)
    drawn()
    await pass(30_000)
    expect(heard.gone).not.toHaveBeenCalled()
  })

  it('waits as long as it hears that somebody is at work, and never where nothing was asked', async () => {
    await begin()
    await pass(120_000)
    expect(heard.stall).not.toHaveBeenCalled()
    change('off')
    for (let i = 0; i < 30; i++) {
      await pass(2000)
      drawer.say({ t: 'busy' })
    }
    expect(heard.stall).not.toHaveBeenCalled()
  })

  it('is gone when it never gets ready', async () => {
    await pass(40_000)
    expect(heard.gone).not.toHaveBeenCalled()
    await pass(10_000)
    expect(heard.gone).toHaveBeenCalledTimes(1)
  })

  it('takes the picture away at once when the graphics are lost, and brings it back', async () => {
    await begin()
    drawer.say({ t: 'lost' })
    expect(heard.stall).toHaveBeenCalledTimes(1)
    heard.frame.mockReset()
    drawer.say({ t: 'ready', soft: false, renderer: 'test', ms: 1 })
    await pass(100)
    drawn()
    expect(heard.frame).toHaveBeenCalled()
    await pass(20_000)
    expect(heard.gone).not.toHaveBeenCalled()
  })

  const print = (count: number) => ({ positions: new Float32Array(count * 6), ends: new Float64Array(count), count })
  const prints = () => (drawer.asked.filter(a => a.t === 'print') as Array<Extract<Ask, { t: 'print' }>>).map(a => a.positions ? a.positions.length / 6 : 0)

  it('has a big print thinned by a worker of its own, never here, and shows the newest', async () => {
    thinners.length = 0
    await begin()
    view.setPrint(print(1000), 0xff0000)
    await pass(20)
    expect(prints().at(-1)).toBe(1000)
    expect(thinners).toHaveLength(0)

    const big = print(300_000)
    view.setPrint(big, 0xff0000)
    await vi.waitFor(() => expect(thinners).toHaveLength(1))
    // Nothing old stands there meanwhile, and it is asked for once, whatever colour it is given.
    expect(prints().at(-1)).toBe(0)
    view.setPrint(big, 0x00ff00)
    await pass(20)
    expect(thinners).toHaveLength(1)

    view.setPrint(print(260_000), 0x00ff00)
    await vi.waitFor(() => expect(thinners).toHaveLength(2))
    expect(thinners[0].ended).toBe(true)
    thinners[0].onmessage?.({ data: { positions: new Float32Array(6 * 11), before: new Uint32Array(300_001) } })
    expect(prints().at(-1)).toBe(0)
    thinners[1].onmessage?.({ data: { positions: new Float32Array(6 * 22), before: new Uint32Array(260_001) } })
    expect(prints().at(-1)).toBe(22)
    expect(thinners[1].ended).toBe(true)
  })

  it('is gone when its own sums go wrong, instead of leaving the old picture there', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await begin()
    vi.spyOn(sync, 'frame').mockImplementation(() => { throw new Error('no sum') })
    view.wake()
    await pass(100)
    expect(heard.gone).toHaveBeenCalledTimes(1)
  })

  it('gives graphics that are on their way back the time they need', async () => {
    await begin()
    drawer.say({ t: 'lost' })
    await pass(3000)
    drawer.say({ t: 'busy' })
    await pass(20_000)
    expect(heard.gone).not.toHaveBeenCalled()
    await pass(30_000)
    expect(heard.gone).toHaveBeenCalledTimes(1)
  })

  it('shows the knob going in when it is pressed, however few pictures a second there are', async () => {
    modelSettings.animations = true
    await begin()
    let peak = 0
    view.onDraw = state => { peak = Math.max(peak, state.knob!.peak) }
    view.pressKnob()
    // One picture takes longer than the whole press.
    for (let i = 0; i < 8; i++) {
      await pass(400)
      drawn()
    }
    expect(peak).toBeGreaterThan(1.5)
  })

  it('says when another would fare no better', () => {
    drawer.say({ t: 'failed', why: 'no graphics chip', forGood: true })
    expect(heard.gone).toHaveBeenCalledWith(true)
  })

  it('keeps the nozzle’s glow and the glass’s warmth while nothing is heard, and lets them go out once it is cold', async () => {
    await begin()
    const hot = { ...FITTED, nozzle: { now: 220, target: 220 }, bed: { now: 90, target: 90 } }
    const settle = async () => {
      for (let i = 0; i < 80; i++) {
        view.wake()
        await pass(50)
        drawn()
      }
      return lastFrame().f.look
    }
    sync.setMachine(hot, performance.now())
    const warm = await settle()
    expect(warm.nozzle).toBeGreaterThan(0.8)
    sync.setMachine({ ...NOTHING_KNOWN, activity: 'offline' }, performance.now())
    const old = await settle()
    expect(old.nozzle).toBeCloseTo(warm.nozzle, 2)
    expect(old.edge[0]).toBeCloseTo(warm.edge[0], 2)
    expect(old.pale).toBeGreaterThan(0.3)
    sync.setMachine({ ...FITTED }, performance.now())
    expect((await settle()).nozzle).toBeLessThan(0.01)
  })
})
