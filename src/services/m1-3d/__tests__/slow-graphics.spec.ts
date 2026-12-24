import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildShaders, FrameBudget, HOLD_MS, SETTLE_MS, SHADER_GIVE_UP_MS, SHADER_POLL_MS, SKIP_FRAMES, VERY_SLOW_MS, isSoftwareRenderer, otherWork, overBudget, probeSoftware, stopUnderWay, untilClear, wantsSimple, type Frame } from '../slow-graphics'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.resetModules()
  sessionStorage.clear()
})

describe('software renderers', () => {
  it.each([
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'llvmpipe (LLVM 15.0.7, 256 bits)',
    'softpipe',
    'Apple Software Renderer',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)'
  ])('knows %s', name => {
    expect(isSoftwareRenderer(name)).toBe(true)
  })

  it.each([
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'Apple M2',
    'Mali-G78'
  ])('leaves %s alone', name => {
    expect(isSoftwareRenderer(name)).toBe(false)
  })

  const canvas = (getContext: (type: string, attributes?: { failIfMajorPerformanceCaveat?: boolean }) => unknown) =>
    () => ({ getContext } as unknown as HTMLCanvasElement)
  const context = (name: string) => ({
    RENDERER: 1,
    getExtension: (id: string) => id === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 2 } : null,
    getParameter: (p: number) => p === 2 ? name : 'WebKit WebGL'
  })

  it('asks for a context without a major performance caveat', () => {
    const get = vi.fn((_type: string, attributes?: { failIfMajorPerformanceCaveat?: boolean }) =>
      attributes?.failIfMajorPerformanceCaveat ? null : context('Apple M2'))
    expect(probeSoftware(canvas(get))).toBe(true)
    expect(get).toHaveBeenCalledWith('webgl2', { failIfMajorPerformanceCaveat: true })
  })

  it('does not call a browser with no WebGL at all software', () => {
    expect(probeSoftware(canvas(() => null))).toBe(false)
  })

  it('goes by the unmasked renderer name when the context is given', () => {
    expect(probeSoftware(canvas(() => context('llvmpipe (LLVM 15.0.7, 256 bits)')))).toBe(true)
    expect(probeSoftware(canvas(() => context('Apple M2')))).toBe(false)
  })

  const counted = (name: string, fail = false) => {
    const lose = vi.fn()
    const gl = {
      RENDERER: 1,
      getExtension: (id: string) => id === 'WEBGL_lose_context' ? { loseContext: lose } : null,
      getParameter: () => {
        if (fail) throw new Error('broken')
        return name
      }
    }
    return { gl, lose }
  }

  it.each([false, true])('gives its context back (an error on the way: %s)', fail => {
    const { gl, lose } = counted('Apple M2', fail)
    expect(probeSoftware(canvas(() => gl))).toBe(false)
    expect(lose).toHaveBeenCalledTimes(1)
  })

  it('gives back the second context too, when the first is refused', () => {
    const { gl, lose } = counted('llvmpipe')
    expect(probeSoftware(canvas((_type, attributes) => attributes ? null : gl))).toBe(true)
    expect(lose).toHaveBeenCalledTimes(1)
  })

  it('asks once a page', async () => {
    const { gl, lose } = counted('llvmpipe')
    const get = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => gl as never)
    const page = await import('../slow-graphics')
    vi.resetModules()
    const fresh = await import('../slow-graphics')
    expect(fresh).not.toBe(page)
    expect(fresh.softwareGraphics()).toBe(true)
    expect(fresh.softwareGraphics()).toBe(true)
    expect(get).toHaveBeenCalledTimes(1)
    expect(lose).toHaveBeenCalledTimes(1)
  })

  it('gives software graphics the simple model, unless one is asked for by hand', () => {
    expect(wantsSimple(null, true, false)).toBe(true)
    expect(wantsSimple(null, false, true)).toBe(true)
    expect(wantsSimple(null, false, false)).toBe(false)
    expect(wantsSimple('accurate', true, true)).toBe(false)
    expect(wantsSimple('simple', false, false)).toBe(true)
  })
})

describe('the frame budget', () => {
  it.each([
    [[16, 33, 16]],
    [[900]],
    [[101, 101]],
    [[101, 16, 16, 101, 16, 16, 101]],
    [[100, 100, 100, 100]]
  ])('keeps the model for %j', frames => {
    expect(overBudget(frames)).toBe(false)
  })

  it.each([
    [[101, 101, 101]],
    [[16, 250, 16, 140, 120, 16]],
    [[900, 16, 900]]
  ])('gives up for %j', frames => {
    expect(overBudget(frames)).toBe(true)
  })

  /** Draws `count` frames alike, past the skipped ones; whether any put the view over budget. */
  const draw = (budget: FrameBudget, frame: Partial<Frame>, count = 10) => {
    let over = false
    for (let i = 0; i < SKIP_FRAMES + count; i++) {
      over = budget.frame({ at: 10_000 + i, renderMs: 8, gap: 33, busy: false, hidden: false, ...frame }) || over
    }
    return over
  }

  it('keeps the detailed model when other work spreads fast frames apart', () => {
    expect(draw(new FrameBudget(), { gap: 900, busy: true })).toBe(false)
  })

  it('gives up on slow renders, however busy the page', () => {
    expect(draw(new FrameBudget(), { renderMs: 180, busy: true })).toBe(true)
  })

  it('gives up on frames far apart in a quiet page: the graphics chip is behind', () => {
    expect(draw(new FrameBudget(), { gap: 180 })).toBe(true)
  })

  it('gives no verdict on a hidden page, or just after it comes back', () => {
    const budget = new FrameBudget()
    expect(draw(budget, { renderMs: 900, hidden: true })).toBe(false)
    budget.shown(10_000)
    expect(draw(budget, { renderMs: 900 })).toBe(false)
    expect(draw(budget, { renderMs: 900, at: 10_000 + SETTLE_MS })).toBe(true)
  })

  const frame = (renderMs: number, at = 0): Frame => ({ at, renderMs, gap: 0, busy: false, hidden: false })

  it('does not count the first frames after a build', () => {
    const budget = new FrameBudget()
    for (let i = 0; i < SKIP_FRAMES; i++) expect(budget.frame(frame(900))).toBe(false)
    expect(budget.frame(frame(900))).toBe(false)
    expect(budget.frame(frame(900))).toBe(true)
  })

  it('counts very slow frames while the model warms up, but never its first', () => {
    const budget = new FrameBudget()
    expect(budget.frame(frame(VERY_SLOW_MS))).toBe(false)
    expect(budget.frame(frame(VERY_SLOW_MS))).toBe(false)
    expect(budget.frame(frame(VERY_SLOW_MS))).toBe(true)
  })

  it.each([0, 3])('gives up for two very slow frames %i frames apart, right after a view change too', apart => {
    const budget = new FrameBudget()
    // A view change tells the budget nothing: only a new model starts it over.
    expect(draw(budget, {})).toBe(false)
    expect(budget.frame(frame(VERY_SLOW_MS))).toBe(false)
    for (let i = 0; i < apart; i++) expect(budget.frame(frame(8))).toBe(false)
    expect(budget.frame(frame(VERY_SLOW_MS))).toBe(true)
  })

  it('stays detailed for one single very slow frame', () => {
    const budget = new FrameBudget()
    draw(budget, {})
    expect(budget.frame(frame(5000))).toBe(false)
    for (let i = 0; i < 10; i++) expect(budget.frame(frame(8))).toBe(false)
    expect(budget.frame(frame(5000))).toBe(false)
  })

  it('reaches a verdict on slow frames drawn a second apart, as while a print progresses', () => {
    const budget = new FrameBudget()
    const verdicts = [0, 1, 2, 3, 4, 5].map(i => budget.frame(frame(150, i * 1000)))
    expect(verdicts).toEqual([false, false, false, false, false, true])
  })

  it('tells other work from its own drawing', () => {
    expect(otherWork([], 0, 100)).toBe(false)
    expect(otherWork([{ startTime: 0, duration: 120 }], 0, 118)).toBe(false)
    expect(otherWork([{ startTime: 200, duration: 80 }], 0, 118)).toBe(true)
    expect(otherWork([{ startTime: 0, duration: 400 }], 0, 118)).toBe(true)
  })

  it('stays slow for the session, a reload included', async () => {
    const first = await import('../slow-graphics')
    expect(first.isSlow()).toBe(false)
    first.markSlow()
    expect(first.isSlow()).toBe(true)
    vi.resetModules()
    expect((await import('../slow-graphics')).isSlow()).toBe(true)
  })
})

describe('the hold while a stop is being sent', () => {
  it('holds while it is sent or still being retried', () => {
    expect(stopUnderWay({ phase: 'sending', trying: false })).toBe(true)
    expect(stopUnderWay({ phase: 'failed', trying: true })).toBe(true)
    expect(stopUnderWay({ phase: 'failed', trying: false })).toBe(false)
    expect(stopUnderWay({ phase: 'stopped', trying: false })).toBe(false)
    expect(stopUnderWay({ phase: 'idle', trying: false })).toBe(false)
  })

  it('goes on only once the stop is over', async () => {
    vi.useFakeTimers()
    const state = { phase: 'sending', trying: false }
    const done = vi.fn()
    untilClear(() => stopUnderWay(state)).then(done)
    await vi.advanceTimersByTimeAsync(HOLD_MS * 5)
    expect(done).not.toHaveBeenCalled()
    state.phase = 'stopped'
    await vi.advanceTimersByTimeAsync(HOLD_MS)
    expect(done).toHaveBeenCalled()
  })
})

describe('building a model\'s shaders (KAN-13573)', () => {
  const builder = (parallel: boolean, compileAsync: () => Promise<unknown> = async () => {}) => ({
    extensions: { has: (name: string) => parallel && name === 'KHR_parallel_shader_compile' },
    compile: vi.fn(),
    compileAsync: vi.fn(compileAsync)
  })
  const watch = (more: Partial<Parameters<typeof buildShaders>[5]> = {}) => ({
    pause: async () => true,
    allReady: () => false,
    lost: () => false,
    ...more
  })
  const never = () => new Promise(() => {})

  it('on a graphics chip that links in the background: only that, no mesh is built in the page\'s turn', async () => {
    const r = builder(true)
    await expect(buildShaders(r, ['a', 'b'], 'scene', 'camera', false, watch())).resolves.toBe('ready')
    expect(r.compile).not.toHaveBeenCalled()
    expect(r.compileAsync).toHaveBeenCalledTimes(1)
  })

  it('without that extension: one mesh at a time, with a pause before each', async () => {
    const r = builder(false)
    const pause = vi.fn(async () => true)
    await buildShaders(r, ['a', 'b'], 'scene', 'camera', false, watch({ pause }))
    expect(r.compile.mock.calls.map(call => call[0])).toEqual(['a', 'b'])
    expect(pause).toHaveBeenCalledTimes(3)
  })

  it('drawn in software, even where the extension says yes: one mesh at a time', async () => {
    const r = builder(true)
    await buildShaders(r, ['a', 'b'], 'scene', 'camera', true, watch())
    expect(r.compile).toHaveBeenCalledTimes(2)
  })

  it('a model given up on the way builds nothing more', async () => {
    const r = builder(false)
    await expect(buildShaders(r, ['a', 'b'], 'scene', 'camera', false, watch({ pause: async () => false }))).resolves.toBe('gone')
    expect(r.compile).not.toHaveBeenCalled()
    expect(r.compileAsync).not.toHaveBeenCalled()
  })

  it('a slow build is not drawn: it waits, looking now and then, and is ready once, when every program is', async () => {
    vi.useFakeTimers()
    let ready = false
    const allReady = vi.fn(() => ready)
    const settled = vi.fn()
    buildShaders(builder(true, never), ['a'], 'scene', 'camera', false, watch({ allReady })).then(settled)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(settled).not.toHaveBeenCalled()
    expect(allReady.mock.calls.length).toBeGreaterThan(10)
    ready = true
    await vi.advanceTimersByTimeAsync(SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['ready']])
    await vi.advanceTimersByTimeAsync(10 * SHADER_POLL_MS)
    expect(settled).toHaveBeenCalledTimes(1)
  })

  it('never ready: after SHADER_GIVE_UP_MS the answer is slow (the simple model), not a draw', async () => {
    vi.useFakeTimers()
    const settled = vi.fn()
    buildShaders(builder(true, never), ['a'], 'scene', 'camera', false, watch()).then(settled)
    await vi.advanceTimersByTimeAsync(SHADER_GIVE_UP_MS - SHADER_POLL_MS)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2 * SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['slow']])
  })

  it('the graphics context lost while waiting: it ends, given up', async () => {
    vi.useFakeTimers()
    let lost = false
    const settled = vi.fn()
    buildShaders(builder(true, never), ['a'], 'scene', 'camera', false, watch({ lost: () => lost })).then(settled)
    await vi.advanceTimersByTimeAsync(1000)
    lost = true
    await vi.advanceTimersByTimeAsync(SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['gone']])
  })

  it('a lost context whose programs read as complete is given up, never drawn', async () => {
    const r = builder(true)
    await expect(buildShaders(r, ['a'], 'scene', 'camera', false, watch({ allReady: () => true, lost: () => true }))).resolves.toBe('gone')
  })

  it('closed during the wait: it ends at the next look and leaves no timer', async () => {
    vi.useFakeTimers()
    let wanted = true
    const settled = vi.fn()
    buildShaders(builder(true, never), ['a'], 'scene', 'camera', false, watch({ pause: async () => wanted })).then(settled)
    await vi.advanceTimersByTimeAsync(1000)
    wanted = false
    await vi.advanceTimersByTimeAsync(SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['gone']])
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    ['rejects', () => Promise.reject(new Error('refused'))],
    ['throws', () => { throw new Error('refused') }]
  ])('a build that %s ends the wait: the first frame builds the rest', async (_how, failing) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = builder(true, failing as () => Promise<unknown>)
    await expect(buildShaders(r, ['a'], 'scene', 'camera', false, watch())).resolves.toBe('ready')
  })

  it('a mesh whose build throws costs the others nothing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = builder(false)
    r.compile.mockImplementationOnce(() => { throw new Error('bad shader') })
    await expect(buildShaders(r, ['a', 'b'], 'scene', 'camera', false, watch())).resolves.toBe('ready')
    expect(r.compile).toHaveBeenCalledTimes(2)
    expect(r.compileAsync).toHaveBeenCalledTimes(1)
  })
})
