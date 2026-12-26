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
vi.mock('../choice', () => ({ workerDraws: () => false, softChoice: () => null }))

const { createLookViewer } = await import('../look-viewer')
const { LiveSync } = await import('../../live-sync')
const { FITTED } = await import('../clips/examples')
const { NOTHING_KNOWN } = await import('../clips/state')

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
