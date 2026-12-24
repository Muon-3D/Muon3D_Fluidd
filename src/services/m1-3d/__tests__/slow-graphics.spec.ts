import { afterEach, describe, expect, it, vi } from 'vitest'
import { HOLD_MS, isSoftwareRenderer, overBudget, probeSoftware, stopUnderWay, untilClear, wantsSimple } from '../slow-graphics'

afterEach(() => {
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
    [[101, 16, 101, 16]],
    [[100, 100, 100]],
    [[500]]
  ])('keeps the model for %j', frames => {
    expect(overBudget(frames)).toBe(false)
  })

  it.each([
    [[101, 101]],
    [[16, 250, 140, 16]],
    [[501]],
    [[16, 900]]
  ])('gives up for %j', frames => {
    expect(overBudget(frames)).toBe(true)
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
