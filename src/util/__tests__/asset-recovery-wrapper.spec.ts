import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleStaleChunk, onPreloadError, recoverStaleAsset } from '../asset-recovery'
import { loadDecoration } from '../decoration'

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

describe('a file that only decorates the page', () => {
  const failed = (message: string) => Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: new Error(message) })
  const chrome = (file: string) => failed(`Failed to fetch dynamically imported module: https://control.example.com/assets/${file}-a1B2.js`)
  const safari = () => failed('Importing a module script failed.')

  /** What Vite does: it reports the failure while the file is still being asked for, then the import is rejected. */
  async function fetching (event: Event) {
    vi.stubEnv('DEV', false)
    const reload = vi.fn(() => Promise.resolve(true))
    ;(window as any).muonAssetRecovery = reload
    const caught = await loadDecoration('print-cards-stage', async () => {
      onPreloadError(event, () => true)
      throw new Error('gone')
    }).catch((e: Error) => e.message)
    expect(caught).toBe('gone')
    return reload
  }

  it.each([['Chrome', () => chrome('print-cards-stage')], ['Safari, which names no file', safari]])('fails alone, the page is not loaded afresh: %s', async (_, event) => {
    const e = event()
    expect(await fetching(e)).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(false)
  })

  it('another file that fails meanwhile is recovered as before', async () => {
    expect(await fetching(chrome('Dashboard'))).toHaveBeenCalledTimes(1)
  })

  it('once it is no longer asked for, every failure is recovered again', async () => {
    await fetching(safari())
    const reload = vi.fn(() => Promise.resolve(true))
    ;(window as any).muonAssetRecovery = reload
    onPreloadError(safari(), () => true)
    onPreloadError(chrome('print-cards-stage'), () => true)
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
