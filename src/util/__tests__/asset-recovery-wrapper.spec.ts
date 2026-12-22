import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleStaleChunk, recoverStaleAsset } from '../asset-recovery'

afterEach(() => { delete (window as any).muonAssetRecovery; vi.unstubAllEnvs() })

describe('asset-recovery wrapper', () => {
  it('does nothing in dev, even when the bootstrap exists', () => {
    const fn = vi.fn(() => Promise.resolve(true))
    ;(window as any).muonAssetRecovery = fn
    vi.stubEnv('DEV', true)
    expect(recoverStaleAsset()).toBe(false)
    expect(fn).not.toHaveBeenCalled()
  })

  it('reports true only when the bootstrap will reload, false without one', () => {
    vi.stubEnv('DEV', false)
    expect(recoverStaleAsset()).toBe(false)
    ;(window as any).muonAssetRecovery = () => Promise.resolve(true)
    expect(recoverStaleAsset()).toBe(true)
    ;(window as any).muonAssetRecovery = () => false
    expect(recoverStaleAsset()).toBe(false)
  })

  it('two handlers for one failure reload at most once, and the next failure shows the error', () => {
    vi.stubEnv('DEV', false)
    let stamped = false
    const reloads = vi.fn()
    ;(window as any).muonAssetRecovery = () => {
      if (stamped) return false
      stamped = true
      reloads()
      return Promise.resolve(true)
    }
    const fallback = vi.fn(() => true)
    // vite:preloadError and router.onError both report the same failure.
    const first = handleStaleChunk(fallback)
    const second = handleStaleChunk(fallback)
    expect(first).toBe(true)
    expect(second).toBe(false)
    expect(reloads).toHaveBeenCalledTimes(1)
    // the next failure inside the window: no reload, error screen as today.
    expect(handleStaleChunk(fallback)).toBe(false)
    expect(reloads).toHaveBeenCalledTimes(1)
    expect(fallback).not.toHaveBeenCalled()
  })

  it('uses the per-build fallback only where there is no bootstrap, and in dev', () => {
    vi.stubEnv('DEV', false)
    const fallback = vi.fn(() => true)
    expect(handleStaleChunk(fallback)).toBe(true)
    expect(fallback).toHaveBeenCalledTimes(1)
  })
})
