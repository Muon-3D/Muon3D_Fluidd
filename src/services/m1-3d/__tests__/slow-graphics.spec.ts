import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildShaders, FrameBudget, linksInBackground, HOLD_MS, SETTLE_MS, SHADER_GIVE_UP_MS, SHADER_POLL_MS, SKIP_FRAMES, VERY_SLOW_MS, isSoftwareRenderer, otherWork, overBudget, probeSoftware, stopUnderWay, untilClear, wantsSimple, type Frame } from '../slow-graphics'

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
  const program = () => ({ isReady: vi.fn(() => true), getUniforms: vi.fn(), getAttributes: vi.fn() })
  /** A renderer whose jobs each add a program, as renderer.compile does. */
  const builder = (meshes: string[]) => {
    const programs: Array<ReturnType<typeof program>> = []
    const built: string[] = []
    return { programs, built, jobs: meshes.map(name => () => { built.push(name); programs.push(program()) }) }
  }
  const watch = (programs: unknown[], more: Partial<Parameters<typeof buildShaders>[2]> = {}) => ({
    pause: async () => true,
    programs: () => programs as never,
    lost: () => false,
    ...more
  })

  it('knows where a link holds the page', () => {
    const renderer = (parallel: boolean) => ({ extensions: { has: () => parallel } })
    expect(linksInBackground(renderer(true), false)).toBe(true)
    expect(linksInBackground(renderer(false), false)).toBe(false)
    expect(linksInBackground(renderer(true), true)).toBe(false)
  })

  it('in the background: every build is asked for, and no program is read before all are linked', async () => {
    vi.useFakeTimers()
    const b = builder(['a', 'b'])
    let linked = false
    const settled = vi.fn()
    const jobs = b.jobs.map((job, i) => () => { job(); b.programs[i].isReady.mockImplementation(() => linked) })
    buildShaders(jobs, true, watch(b.programs)).then(settled)
    await vi.advanceTimersByTimeAsync(10 * SHADER_POLL_MS)
    expect(b.built).toEqual(['a', 'b'])
    expect(b.programs.some(p => p.getUniforms.mock.calls.length)).toBe(false)
    expect(settled).not.toHaveBeenCalled()
    linked = true
    await vi.advanceTimersByTimeAsync(SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['ready']])
  })

  it('in the background: a program not linked is never read', async () => {
    vi.useFakeTimers()
    const b = builder(['a'])
    const jobs = [() => { b.jobs[0](); b.programs[0].isReady.mockReturnValue(false) }]
    buildShaders(jobs, true, watch(b.programs, { giveUpMs: 1000 }))
    await vi.advanceTimersByTimeAsync(500)
    expect(b.programs[0].getUniforms).not.toHaveBeenCalled()
    expect(b.programs[0].getAttributes).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
  })

  it('where a link holds the page: each program is waited for on its own, with a pause before each build and each wait', async () => {
    const b = builder(['a', 'b'])
    const order: string[] = []
    b.programs.push = function (p: ReturnType<typeof program>) {
      p.getUniforms.mockImplementation(() => { order.push(`read ${b.built.at(-1)}`) })
      return Array.prototype.push.call(this, p)
    }
    const pause = vi.fn(async () => { order.push('pause'); return true })
    await expect(buildShaders(b.jobs, false, watch(b.programs, { pause }))).resolves.toBe('ready')
    expect(order).toEqual(['pause', 'pause', 'read a', 'pause', 'pause', 'read b'])
    expect(b.programs.every(p => p.isReady.mock.calls.length === 0)).toBe(true)
  })

  it('a model given up on the way builds nothing more', async () => {
    const b = builder(['a', 'b'])
    await expect(buildShaders(b.jobs, false, watch(b.programs, { pause: async () => false }))).resolves.toBe('gone')
    expect(b.built).toEqual([])
  })

  it('never ready: after SHADER_GIVE_UP_MS the answer is slow (the simple model), not a draw', async () => {
    vi.useFakeTimers()
    const b = builder(['a'])
    const jobs = [() => { b.jobs[0](); b.programs[0].isReady.mockReturnValue(false) }]
    const settled = vi.fn()
    buildShaders(jobs, true, watch(b.programs)).then(settled)
    await vi.advanceTimersByTimeAsync(SHADER_GIVE_UP_MS - SHADER_POLL_MS)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2 * SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['slow']])
  })

  it('the graphics context lost while waiting: it ends, given up, and leaves no timer', async () => {
    vi.useFakeTimers()
    let lost = false
    const b = builder(['a'])
    const jobs = [() => { b.jobs[0](); b.programs[0].isReady.mockReturnValue(false) }]
    const settled = vi.fn()
    buildShaders(jobs, true, watch(b.programs, { lost: () => lost })).then(settled)
    await vi.advanceTimersByTimeAsync(1000)
    lost = true
    await vi.advanceTimersByTimeAsync(SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['gone']])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a lost context whose programs read as complete is given up, never drawn', async () => {
    const b = builder(['a'])
    await expect(buildShaders(b.jobs, true, watch(b.programs, { lost: () => b.built.length > 0 }))).resolves.toBe('gone')
    expect(b.programs[0].getUniforms).not.toHaveBeenCalled()
  })

  it('a context lost during the page\'s turn is seen before the programs are asked', async () => {
    const b = builder(['a'])
    let lost = false
    let turns = 0
    const pause = async () => { if (++turns === 2) lost = true; return true }
    await expect(buildShaders(b.jobs, true, watch(b.programs, { pause, lost: () => lost }))).resolves.toBe('gone')
    expect(b.programs[0].isReady).not.toHaveBeenCalled()
  })

  it('closed during the wait: it ends at the next look and leaves no timer', async () => {
    vi.useFakeTimers()
    let wanted = true
    const b = builder(['a'])
    const jobs = [() => { b.jobs[0](); b.programs[0].isReady.mockReturnValue(false) }]
    const settled = vi.fn()
    buildShaders(jobs, true, watch(b.programs, { pause: async () => wanted })).then(settled)
    await vi.advanceTimersByTimeAsync(1000)
    wanted = false
    await vi.advanceTimersByTimeAsync(SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['gone']])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a program that cannot be asked still ends the wait after the time given', async () => {
    vi.useFakeTimers()
    const b = builder(['a'])
    const jobs = [() => { b.jobs[0](); b.programs[0].isReady.mockImplementation(() => { throw new Error('gone') }) }]
    const settled = vi.fn()
    buildShaders(jobs, true, watch(b.programs, { giveUpMs: 1000 })).then(settled)
    await vi.advanceTimersByTimeAsync(1000 + 2 * SHADER_POLL_MS)
    expect(settled.mock.calls).toEqual([['slow']])
  })

  it('a mesh whose build throws costs the others nothing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const b = builder(['a', 'b'])
    await expect(buildShaders([() => { throw new Error('bad shader') }, b.jobs[1]], false, watch(b.programs))).resolves.toBe('ready')
    expect(b.built).toEqual(['b'])
  })
})
