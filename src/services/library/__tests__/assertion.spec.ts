/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import { consoleAssertion, createAssertionCache, INSUFFICIENT_SCOPE, REFRESH_BEFORE_MS, REFUSED_COOLDOWN_MS, type AssertionAnswer } from '../assertion'
import { LibraryError } from '../api'
import { fakeService } from './fakeService'

const cloud = vi.hoisted(() => {
  class CloudError extends Error {
    constructor (message: string, readonly status: number, readonly code?: string, readonly body: Record<string, unknown> = {}) { super(message) }
  }
  return { CloudError, assertion: vi.fn() }
})
vi.mock('@/services/muon-cloud/api', () => ({ cloudApi: { assertion: cloud.assertion }, CloudError: cloud.CloudError, storedToken: () => null, sessionStamp: () => null }))
vi.mock('consola', () => ({ default: { warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }))

function cache (session: () => string | null = () => 'console-session') {
  let clock = 1_000_000_000
  let n = 0
  const fetch = vi.fn(async (): Promise<AssertionAnswer> => ({ assertion: `a${++n}`, expires_at: (clock + 300_000) / 1000 }))
  const assertions = createAssertionCache({ fetch, session, now: () => clock })
  return { assertions, fetch, advance: (ms: number) => { clock += ms } }
}

describe('the assertion cache', () => {
  it('asks the console once and keeps the assertion', async () => {
    const { assertions, fetch } = cache()
    expect(await assertions.get()).toBe('a1')
    expect(await assertions.get()).toBe('a1')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('asks once for requests made together', async () => {
    const { assertions, fetch } = cache()
    expect(await Promise.all([assertions.get(), assertions.get(), assertions.get()])).toEqual(['a1', 'a1', 'a1'])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('replaces it a minute before it expires, not before', async () => {
    const { assertions, fetch, advance } = cache()
    await assertions.get()
    advance(300_000 - REFRESH_BEFORE_MS - 1)
    expect(await assertions.get()).toBe('a1')
    advance(1)
    expect(await assertions.get()).toBe('a2')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('asks again after drop (the service refused it)', async () => {
    const { assertions } = cache()
    await assertions.get()
    assertions.drop()
    expect(await assertions.get()).toBe('a2')
  })

  it('asks again for a new console session', async () => {
    let session = 'one'
    const { assertions } = cache(() => session)
    expect(await assertions.get()).toBe('a1')
    session = 'two'
    expect(await assertions.get()).toBe('a2')
  })

  it('is not-signed-in with no console session, and asks the console nothing', async () => {
    const { assertions, fetch } = cache(() => null)
    await expect(assertions.get()).rejects.toMatchObject({ code: 'not-signed-in' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('a 401 from the model service', () => {
  it('drops the assertion and asks once more with a new one', async () => {
    let current = 'stale'
    const service = fakeService({ assertion: () => 'fresh' })
    const drop = vi.fn(() => { current = 'fresh' })
    const client = service.client({ get: async () => current, drop })
    const info = await client.info()
    expect(info.enabled).toBe(true)
    expect(drop).toHaveBeenCalledTimes(1)
    expect(service.calls.map(c => c.auth)).toEqual(['Bearer stale', 'Bearer fresh'])
  })

  it('is not-signed-in when the new one is refused too, after exactly two tries', async () => {
    const service = fakeService({ assertion: () => 'never' })
    const client = service.client({ get: async () => 'wrong', drop: () => {} })
    const error = await client.info().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(LibraryError)
    expect(error).toMatchObject({ code: 'not-signed-in', status: 401 })
    expect(service.calls).toHaveLength(2)
  })
})

describe('the assertion cache keyed by account', () => {
  function keyed () {
    let account: string | null = 'acct-a'
    const clock = 1_000_000_000
    let n = 0
    const fetch = vi.fn(async (): Promise<AssertionAnswer> => ({ assertion: `${account}-${++n}`, expires_at: (clock + 300_000) / 1000 }))
    const assertions = createAssertionCache({ fetch, session: () => 'console-session', account: () => account, now: () => clock })
    return { assertions, fetch, as: (next: string | null) => { account = next } }
  }

  it('hands the bridge the assertion with its expiry in milliseconds', async () => {
    const { assertions } = keyed()
    expect(await assertions.getWithExpiry()).toEqual({ assertion: 'acct-a-1', expiresAt: 1_000_300_000 })
    expect(await assertions.get()).toBe('acct-a-1')
  })

  it('never answers account B with account A\'s assertion, even before anything clears it', async () => {
    const { assertions, fetch, as } = keyed()
    expect((await assertions.getWithExpiry()).assertion).toBe('acct-a-1')
    as('acct-b')
    expect((await assertions.getWithExpiry()).assertion).toBe('acct-b-2')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('is not-signed-in with a console session but no account, and asks nothing', async () => {
    const { assertions, fetch, as } = keyed()
    as(null)
    await expect(assertions.getWithExpiry()).rejects.toMatchObject({ code: 'not-signed-in' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('clear forgets the kept assertion, and an ask that began before it never keeps its answer', async () => {
    const { assertions, fetch } = keyed()
    await assertions.getWithExpiry()
    assertions.clear()
    const late = assertions.getWithExpiry()
    assertions.clear()
    expect((await late).assertion).toBe('acct-a-2')
    expect((await assertions.getWithExpiry()).assertion).toBe('acct-a-3')
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})

describe('a console that refuses the assertion for good (KAN-9450)', () => {
  const scope = () => new LibraryError('console', 'insufficient_scope', 403, INSUFFICIENT_SCOPE)
  function refusing (fail: () => Error = scope) {
    let clock = 1_000_000_000
    let account = 'acct-a'
    let session = 's1'
    let failing = true
    const fetch = vi.fn(async (): Promise<AssertionAnswer> => {
      if (failing) throw fail()
      return { assertion: 'ok', expires_at: (clock + 300_000) / 1000 }
    })
    const onRefused = vi.fn()
    const assertions = createAssertionCache({
      fetch,
      session: () => session,
      account: () => account,
      now: () => clock,
      refused: e => e instanceof LibraryError && e.reason === INSUFFICIENT_SCOPE,
      onRefused
    })
    return {
      assertions,
      fetch,
      onRefused,
      advance: (ms: number) => { clock += ms },
      as: (a: string) => { account = a },
      token: (t: string) => { session = t },
      recover: () => { failing = false }
    }
  }

  it('asks once, then not at all for the cooldown, and rejects with the same error', async () => {
    const { assertions, fetch, onRefused } = refusing()
    await expect(assertions.get()).rejects.toMatchObject({ code: 'console', status: 403 })
    for (let i = 0; i < 5; i++) await expect(assertions.get()).rejects.toMatchObject({ code: 'console', status: 403, message: 'insufficient_scope' })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(onRefused).toHaveBeenCalledTimes(1)
  })

  it('asks again after the cooldown, and logs only once for the session', async () => {
    const { assertions, fetch, onRefused, advance, recover } = refusing()
    await expect(assertions.get()).rejects.toBeTruthy()
    advance(REFUSED_COOLDOWN_MS - 1)
    await expect(assertions.get()).rejects.toBeTruthy()
    expect(fetch).toHaveBeenCalledTimes(1)
    advance(1)
    await expect(assertions.get()).rejects.toBeTruthy()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(onRefused).toHaveBeenCalledTimes(1)
    advance(REFUSED_COOLDOWN_MS)
    recover()
    expect(await assertions.get()).toBe('ok')
  })

  it('makes one request for callers that come together', async () => {
    const { assertions, fetch } = refusing()
    const results = await Promise.allSettled([assertions.get(), assertions.get(), assertions.get()])
    expect(results.map(r => r.status)).toEqual(['rejected', 'rejected', 'rejected'])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('asks again for a refreshed token, another account, or after clear', async () => {
    const { assertions, fetch, as, token, onRefused } = refusing()
    await expect(assertions.get()).rejects.toBeTruthy()
    token('s2')
    await expect(assertions.get()).rejects.toBeTruthy()
    expect(fetch).toHaveBeenCalledTimes(2)
    as('acct-b')
    await expect(assertions.get()).rejects.toBeTruthy()
    expect(fetch).toHaveBeenCalledTimes(3)
    assertions.clear()
    await expect(assertions.get()).rejects.toBeTruthy()
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(onRefused).toHaveBeenCalledTimes(4)
  })

  it('does not remember staff_suspended: its message is reported each time', async () => {
    const { assertions, fetch } = refusing(() => new LibraryError('console', 'Your staff access is suspended.', 403, 'staff_suspended'))
    await expect(assertions.get()).rejects.toMatchObject({ message: 'Your staff access is suspended.', status: 403 })
    await expect(assertions.get()).rejects.toMatchObject({ message: 'Your staff access is suspended.' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('consoleAssertion carries the 403 reason code and keeps the message', async () => {
    cloud.assertion.mockRejectedValueOnce(new cloud.CloudError('insufficient_scope', 403, undefined, { error: 'insufficient_scope' }))
    await expect(consoleAssertion()).rejects.toMatchObject({ code: 'console', status: 403, reason: INSUFFICIENT_SCOPE, message: 'insufficient_scope' })
    cloud.assertion.mockRejectedValueOnce(new cloud.CloudError('nope', 403, undefined, { error: { code: 'staff_suspended' } }))
    await expect(consoleAssertion()).rejects.toMatchObject({ reason: 'staff_suspended', message: 'nope' })
    cloud.assertion.mockRejectedValueOnce(new cloud.CloudError('boom', 500))
    await expect(consoleAssertion()).rejects.toMatchObject({ code: 'console', status: 500, reason: undefined })
  })
})
