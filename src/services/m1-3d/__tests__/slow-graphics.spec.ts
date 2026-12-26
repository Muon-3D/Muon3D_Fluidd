import { afterEach, describe, expect, it, vi } from 'vitest'
import { detailNote, isSoftwareRenderer, probeSoftware, stopUnderWay } from '../slow-graphics'

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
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

  it('says so under the Detail setting, and nothing where there is a chip', () => {
    expect(detailNote(true)).toContain('no graphics chip')
    expect(detailNote(false)).toBe('')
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
})
