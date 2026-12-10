import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearAssetReloadGuard, clearAssetReloadGuardAfterStable, recoverStaleAsset } from '../asset-recovery'

afterEach(() => { delete (window as any).muonAssetRecovery; delete (window as any).muonClearAssetGuard; vi.useRealTimers(); vi.unstubAllEnvs() })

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

  it('clears the guard after a quiet spell following mount', () => {
    vi.useFakeTimers()
    const clear = vi.fn()
    ;(window as any).muonClearAssetGuard = clear
    clearAssetReloadGuardAfterStable(30_000)
    expect(clear).not.toHaveBeenCalled()
    vi.advanceTimersByTime(30_000)
    expect(clear).toHaveBeenCalledTimes(1)
    clearAssetReloadGuard()
    expect(clear).toHaveBeenCalledTimes(2)
  })
})
