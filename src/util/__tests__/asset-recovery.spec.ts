import { afterEach, describe, expect, it, vi } from 'vitest'
import { assetRecoverySource } from '../../../vite.config.startup'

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

  it.each([
    'https://app.muon3d.com/account?return=%2Fash%2Ffiles%3Fdir%3Da%20b#top',
    'https://app.muon3d.com/account/privacy?export=exp_Ab-1_x%2By%3D',
    'https://app.muon3d.com/jobs?a=1+2&flag&b=%7E',
    'https://app.muon3d.com/jobs?my_r=5&x_r=6',
    'https://app.muon3d.com/jobs'
  ])('KAN-14243: the reload and the strip leave every other character of the address alone: %s', async href => {
    const { env, location } = makeEnv()
    location.href = href
    await api.muonAssetRecovery(env)
    const [path, hash = ''] = href.split('#')
    expect(location.href).toBe(`${path}${path.includes('?') ? '&' : '?'}_r=1000000${hash && `#${hash}`}`)
    expect(api.muonStripCacheBust(env)).toBe(true)
    expect(location.href).toBe(href)
  })

  it('KAN-14243: an old mark is replaced, wherever it stands', async () => {
    for (const [from, to] of [['?_r=1&x=a%20b', '?x=a%20b&_r=1000000'], ['?x=1&_r=2&y=3', '?x=1&y=3&_r=1000000'], ['?_r=9', '?_r=1000000']]) {
      const { env, location } = makeEnv()
      location.href = 'https://app.muon3d.com/jobs' + from
      await api.muonAssetRecovery(env)
      expect(location.href).toBe('https://app.muon3d.com/jobs' + to)
    }
  })
})
