import { afterEach, describe, expect, it, vi } from 'vitest'
import startup, { assetRecoverySource } from '../../../vite.config.startup'

// The very text the built page's bootstrap inlines.
// eslint-disable-next-line no-new-func
const api = new Function(`${assetRecoverySource}; return { muonAssetRecovery, muonStripCacheBust }`)() as {
  muonAssetRecovery: (env: unknown) => false | Promise<boolean>
  muonStripCacheBust: (env: unknown) => boolean
}

const KEY = 'muon.assetReload'

function makeEnv (over: Record<string, unknown> = {}, store: Record<string, string> = {}) {
  const storage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v },
    removeItem: (k: string) => { delete store[k] }
  }
  const location = { href: 'https://app.muon3d.com/boxwood/jobs?tab=a#frag', reload: vi.fn() }
  const history = {
    state: null,
    replaceState: vi.fn((_s: unknown, _t: string, url: string) => { location.href = new URL(url, location.href).href })
  }
  return { store, location, history, env: { dev: false, now: () => 1_000_000, getStorage: () => storage, serviceWorker: undefined, location, history, timeoutMs: 20, ...over } }
}

afterEach(() => { vi.useRealTimers() })

describe('asset recovery', () => {
  it('reloads once on the first failure, with a cache-busting param that keeps path, query and hash', async () => {
    const { env, location, store } = makeEnv()
    const result = api.muonAssetRecovery(env)
    expect(result).not.toBe(false)
    await expect(result).resolves.toBe(true)
    expect(location.reload).toHaveBeenCalledTimes(1)
    expect(location.href).toBe('https://app.muon3d.com/boxwood/jobs?tab=a&_r=1000000#frag')
    expect(store[KEY]).toBe('1000000')
  })

  it('does not reload a second time within 60 s and lets the error screen show', () => {
    const { env, location } = makeEnv({}, { [KEY]: String(1_000_000 - 59_000) })
    expect(api.muonAssetRecovery(env)).toBe(false)
    expect(location.reload).not.toHaveBeenCalled()
  })

  it('does not reload again 30 s after a reload', async () => {
    const first = makeEnv()
    await api.muonAssetRecovery(first.env)
    const later = makeEnv({ now: () => 1_030_000 }, first.store)
    expect(api.muonAssetRecovery(later.env)).toBe(false)
    expect(later.location.reload).not.toHaveBeenCalled()
  })

  it('may recover again once 60 s have passed', async () => {
    const { env, location } = makeEnv({}, { [KEY]: String(1_000_000 - 61_000) })
    await expect(api.muonAssetRecovery(env)).resolves.toBe(true)
    expect(location.reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload when sessionStorage throws', () => {
    const { env, location } = makeEnv({ getStorage: () => { throw new Error('SecurityError') } })
    expect(api.muonAssetRecovery(env)).toBe(false)
    const bad = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded') } }
    expect(api.muonAssetRecovery({ ...env, getStorage: () => bad })).toBe(false)
    expect(location.reload).not.toHaveBeenCalled()
  })

  it('does nothing in dev', () => {
    const { env, location, store } = makeEnv({ dev: true })
    expect(api.muonAssetRecovery(env)).toBe(false)
    expect(location.reload).not.toHaveBeenCalled()
    expect(store[KEY]).toBeUndefined()
  })

  it('updates every service worker registration, but a hang does not hold the reload', async () => {
    const update = vi.fn(() => new Promise(() => {}))
    const second = vi.fn(async () => {})
    const { env, location } = makeEnv({ serviceWorker: { getRegistrations: async () => [{ update }, { update: second }] } })
    await expect(api.muonAssetRecovery(env)).resolves.toBe(true)
    expect(update).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    expect(location.reload).toHaveBeenCalledTimes(1)
  })

  it('reloads even when the service worker lookup hangs or rejects', async () => {
    const hang = makeEnv({ serviceWorker: { getRegistrations: () => new Promise(() => {}) } })
    await expect(api.muonAssetRecovery(hang.env)).resolves.toBe(true)
    const bad = makeEnv({ serviceWorker: { getRegistrations: async () => { throw new Error('no') } } })
    await expect(api.muonAssetRecovery(bad.env)).resolves.toBe(true)
  })

  it('strips the cache-busting param after load, keeping the rest', () => {
    const { env, location, history } = makeEnv()
    location.href = 'https://app.muon3d.com/boxwood/jobs?tab=a&_r=1000000#frag'
    expect(api.muonStripCacheBust(env)).toBe(true)
    expect(history.replaceState).toHaveBeenCalledTimes(1)
    expect(location.href).toBe('https://app.muon3d.com/boxwood/jobs?tab=a#frag')
    expect(api.muonStripCacheBust(env)).toBe(false)
  })
})

describe('asset failure during an account redirect (KAN-14243)', () => {
  function startPage () {
    vi.useFakeTimers()
    const html = (startup() as any).transformIndexHtml.handler('<head></head><body></body>', {}) as string
    const script = html.match(/<script>([\s\S]*)<\/script>/)![1].replace('import(ENTRY)', 'new Promise(function () {})')
    const { env, location, history, store } = makeEnv()
    const page = Object.assign(new EventTarget(), { location, history, sessionStorage: env.getStorage() }) as EventTarget & {
      muonStartFailed: () => void
      muonAssetRecovery: (leave?: (go: () => void) => void) => false | Promise<boolean>
    }
    // eslint-disable-next-line no-new-func
    new Function('window', 'navigator', script)(page, {})
    function redirect () {
      // location.replace starts leaving. next(false) restores Control's root before the new document arrives.
      page.dispatchEvent(new Event('beforeunload'))
      location.href = new URL('/', location.href).href
    }
    return { page, redirect, location, history, store }
  }

  it('does not replace the pending navigation with a reload of Control home', async () => {
    const { page, redirect, location, history, store } = startPage()
    redirect()
    page.muonStartFailed()
    await vi.advanceTimersByTimeAsync(1000)
    expect(location.reload).not.toHaveBeenCalled()
    expect(history.replaceState).not.toHaveBeenCalled()
    expect(store[KEY]).toBeUndefined()
  })

  it('can recover again a few seconds after a departure that never happened', async () => {
    const { page, redirect, location } = startPage()
    redirect()
    expect(page.muonAssetRecovery()).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    await expect(page.muonAssetRecovery()).resolves.toBe(true)
    expect(location.reload).toHaveBeenCalledOnce()
  })

  it('checks again at the delayed reload and releases the unused attempt', async () => {
    const { page, redirect, location, history } = startPage()
    const recovery = page.muonAssetRecovery(go => {
      redirect()
      go()
    })
    await expect(recovery).resolves.toBe(false)
    expect(location.reload).not.toHaveBeenCalled()
    expect(history.replaceState).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5000)
    await expect(page.muonAssetRecovery()).resolves.toBe(true)
    expect(location.reload).toHaveBeenCalledOnce()
  })
})

it('keeps a hidden page from recovering until restored from the back-forward cache', async () => {
  vi.useFakeTimers()
  const page = new EventTarget()
  // eslint-disable-next-line no-new-func
  const recover = new Function('window', assetRecoverySource + '; return muonAssetRecovery')(page)
  const { env } = makeEnv()
  page.dispatchEvent(new Event('pagehide'))
  await vi.advanceTimersByTimeAsync(6000)
  expect(recover(env)).toBe(false)
  page.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  await expect(recover(env)).resolves.toBe(true)
})
