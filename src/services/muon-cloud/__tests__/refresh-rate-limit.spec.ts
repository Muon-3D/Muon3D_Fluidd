/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudApi, REFRESH_BACKOFF_BASE_MS, REFRESH_RETRY_AFTER_CAP_MS, refreshSession, resetRefreshBackoff, setSessionRecovery, storedRefreshToken, storedToken, storeRefreshToken, storeToken } from '../api'

vi.mock('../iroh', () => ({ browserEndpoint: vi.fn(), forgetBrowserKey: vi.fn(), IrohPrinter: class {} }))

const withLocks = () => vi.stubGlobal('navigator', { locks: { request: (_n: string, work: () => Promise<unknown>) => work() } })

function answer (status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null }
  } as unknown as Response
}

const NEW_PAIR = { access_token: 'access-1', refresh_token: 'refresh-1', token_type: 'Bearer', expires_in: 900 }

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-04T12:00:00Z'))
  localStorage.clear()
  storeToken('access-0')
  storeRefreshToken('refresh-0')
  resetRefreshBackoff()
  withLocks()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
  setSessionRecovery(null)
  resetRefreshBackoff()
})

describe('a refresh the console rate-limits or fails (KAN-1472)', () => {
  it('keeps the session on a 429 and does not try the silent recovery', async () => {
    const recover = vi.fn(async () => false)
    setSessionRecovery(recover)
    vi.stubGlobal('fetch', vi.fn(async () => answer(429, { error: 'slow_down' })))
    expect(await refreshSession()).toBe(false)
    expect(storedToken()).toBe('access-0')
    expect(storedRefreshToken()).toBe('refresh-0')
    expect(recover).not.toHaveBeenCalled()
  })

  it('keeps the session on a 503', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(503, { error: 'temporarily_unavailable' })))
    expect(await refreshSession()).toBe(false)
    expect(storedToken()).toBe('access-0')
    expect(storedRefreshToken()).toBe('refresh-0')
  })

  it('waits out Retry-After, then refreshes', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(answer(429, { error: 'slow_down' }, { 'retry-after': '30' }))
      .mockResolvedValueOnce(answer(200, NEW_PAIR))
    vi.stubGlobal('fetch', fetch)
    expect(await refreshSession()).toBe(false)
    // Inside the wait: no request goes out.
    await vi.advanceTimersByTimeAsync(29_000)
    expect(await refreshSession()).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(await refreshSession()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(storedToken()).toBe('access-1')
    expect(storedRefreshToken()).toBe('refresh-1')
  })

  it('waits at least the base step on Retry-After: 0', async () => {
    const fetch = vi.fn(async () => answer(429, {}, { 'retry-after': '0' }))
    vi.stubGlobal('fetch', fetch)
    await refreshSession()
    await refreshSession()
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(REFRESH_BACKOFF_BASE_MS + 100)
    await refreshSession()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('a new session does not inherit the old one\'s wait', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(answer(429, {}, { 'retry-after': '600' }))
      .mockResolvedValueOnce(answer(200, NEW_PAIR))
    vi.stubGlobal('fetch', fetch)
    expect(await refreshSession()).toBe(false)
    // Sign out and in again: a different refresh token.
    storeRefreshToken(null)
    storeToken('access-9')
    storeRefreshToken('refresh-9')
    expect(await refreshSession()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('caps an absurd Retry-After', async () => {
    const fetch = vi.fn(async () => answer(429, {}, { 'retry-after': '86400' }))
    vi.stubGlobal('fetch', fetch)
    await refreshSession()
    await vi.advanceTimersByTimeAsync(REFRESH_RETRY_AFTER_CAP_MS + 1000)
    await refreshSession()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('without Retry-After backs off exponentially', async () => {
    const fetch = vi.fn(async () => answer(429, {}))
    vi.stubGlobal('fetch', fetch)
    await refreshSession()
    await vi.advanceTimersByTimeAsync(REFRESH_BACKOFF_BASE_MS + 100)
    await refreshSession()
    expect(fetch).toHaveBeenCalledTimes(2)
    // The second wait is twice the first.
    await vi.advanceTimersByTimeAsync(REFRESH_BACKOFF_BASE_MS + 100)
    await refreshSession()
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(REFRESH_BACKOFF_BASE_MS)
    await refreshSession()
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('still signs out on a real refusal (invalid_grant)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(400, { error: 'invalid_grant' })))
    expect(await refreshSession()).toBe(false)
    expect(storedToken()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
  })

  it('still signs out on a 401 from /token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(401, { error: 'invalid_client' })))
    expect(await refreshSession()).toBe(false)
    expect(storedToken()).toBeNull()
  })
})

describe('the emergency stop\'s own renewal (KAN-14048)', () => {
  /** The grant says 401 until the pair is new; the token address answers as `token` says. */
  const network = (token: () => Response | Promise<Response>) => {
    const calls = { renew: 0 }
    vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
      if (String(url).endsWith('/token')) {
        calls.renew += 1
        return token()
      }
      const bearer = (init?.headers as Record<string, string> | undefined)?.authorization
      return bearer === 'Bearer access-1' ? answer(200, { relay_url: 'https://relay.test' }) : answer(401, { error: 'expired' })
    }))
    return calls
  }
  const forStop = () => cloudApi.access('p1', { renewNow: true }).then(() => 'granted', error => error.body?.renewal_failed ? 'renewal failed' : error.status)
  /** An ordinary renewal that the console puts off for 600 s. */
  const putOff = async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(429, {}, { 'retry-after': '600' })))
    expect(await refreshSession()).toBe(false)
  }

  it('is made at once, though an ordinary one is waiting', async () => {
    await putOff()
    const calls = network(() => answer(200, NEW_PAIR))
    await expect(cloudApi.access('p1')).rejects.toMatchObject({ status: 0 })
    expect(calls.renew).toBe(0)
    await expect(forStop()).resolves.toBe('granted')
    expect(calls.renew).toBe(1)
  })

  it('that fails leaves the ordinary wait as it was', async () => {
    await putOff()
    await vi.advanceTimersByTimeAsync(100_000)
    const calls = network(() => answer(503, {}))
    await expect(forStop()).resolves.toBe('renewal failed')
    expect(calls.renew).toBe(1)
    await vi.advanceTimersByTimeAsync(499_000)
    await refreshSession()
    expect(calls.renew).toBe(1)
    await vi.advanceTimersByTimeAsync(1_500)
    await refreshSession()
    expect(calls.renew).toBe(2)
  })

  it('that is told to wait moves the ordinary wait to what the console says', async () => {
    await putOff()
    const calls = network(() => answer(429, {}, { 'retry-after': '900' }))
    await expect(forStop()).resolves.toBe('renewal failed')
    await vi.advanceTimersByTimeAsync(899_000)
    await refreshSession()
    expect(calls.renew).toBe(1)
    await vi.advanceTimersByTimeAsync(1_500)
    await refreshSession()
    expect(calls.renew).toBe(2)
  })

  it('that fails with no wait named starts the ordinary one where none is running', async () => {
    const calls = network(() => answer(503, {}))
    await expect(forStop()).resolves.toBe('renewal failed')
    await refreshSession()
    expect(calls.renew).toBe(1)
    await vi.advanceTimersByTimeAsync(REFRESH_BACKOFF_BASE_MS + 100)
    await refreshSession()
    expect(calls.renew).toBe(2)
  })

  it('is shared by two quick presses', async () => {
    await putOff()
    let release!: (response: Response) => void
    const calls = network(() => new Promise<Response>(resolve => { release = resolve }))
    const both = [forStop(), forStop()]
    await vi.advanceTimersByTimeAsync(10)
    expect(calls.renew).toBe(1)
    release(answer(200, NEW_PAIR))
    await expect(Promise.all(both)).resolves.toEqual(['granted', 'granted'])
    expect(calls.renew).toBe(1)
  })
})
