/**
 * KAN-9666: Control's cookie session, the client half (api.ts, session.ts, centralLogin.ts). The console's contract is
 * muon-link-cloud docs/control-bff.md: `GET /bff/capabilities`, `POST /bff/session`, `POST /bff/logout`, and an
 * HttpOnly cookie that the browser sends by itself.
 *
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BFF_SEEN_KEY, CAPABILITIES_RETRY_MS, COOKIE_RENEW_BACKOFF_CAP_MS, COOKIE_RENEW_BACKOFF_MS, COOKIE_START_BOUND_MS, CloudError, REFRESH_KEY, TOKEN_KEY, bffLogout, bffSession, cloudApi, cookieModeEligible, ensureCookieMode, hasSession,
  resetCloudSessionStart, resetRefreshBackoff, sessionStamp, startCloudSession, storeRefreshToken, storeToken, storedRefreshToken, storedToken
} from '../api'
import { checkCentralSession } from '../centralLogin'
import { announceToOtherTabs, cookieMode, cookieSignedIn, markCookieSignedIn, markCookieSignedOut, resetCookieSession, sessionGeneration, setCookieMode } from '../session'
import { confirmToken, confirmedAccountId, announceAccount, identityOf, SIGNED_OUT } from '../account-events'
import { createAssertionCache } from '@/services/library/assertion'
import { challengeFor } from '@/services/oauth/pkce'

const ORIGIN = 'https://control.muon3d.com'
const ACCOUNT = { id: 'a1', email: 'jack@example.test', name: 'Jack', created_at: 1 }
const ME = { account: ACCOUNT, endpoint_id: null }
const SESSION = { account: ACCOUNT, expires_at: 2_000_000_000, idle_expires_at: 1_900_000_000 }

interface Call { path: string, method: string, headers: Record<string, string>, body: string | null, init: RequestInit }
type Handler = (url: URL, init: RequestInit) => unknown

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** The browser's followed 303 of `/authorize?prompt=none`: only headers and the final URL matter to the page. */
function authorized (url: URL, query: string) {
  return {
    ok: true,
    redirected: true,
    url: `${ORIGIN}/?state=${url.searchParams.get('state')}&iss=${encodeURIComponent(ORIGIN)}&${query}`,
    body: { cancel: vi.fn(async () => {}) }
  } as unknown as Response
}

function routes (table: Record<string, Handler>) {
  const calls: Call[] = []
  const fetch = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    calls.push({ path: url.pathname, method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, body: typeof init.body === 'string' ? init.body : null, init })
    const handler = table[url.pathname]
    if (!handler) throw new TypeError(`no route for ${url.pathname}`)
    return handler(url, init) as Response
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch, calls, paths: () => calls.map(call => call.path) }
}

const CAPABLE = () => json({ cookie_session: true, version: 1 })

/** A page in the cookie mode, signed in (generation 1). */
function signedInCookiePage () {
  setCookieMode(true)
  markCookieSignedIn(ACCOUNT)
}

beforeEach(() => {
  // The console's own path (the accounts hop is off), as in session-restore.spec.ts.
  vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', 'false')
  localStorage.clear()
  sessionStorage.clear()
  resetCookieSession()
  resetCloudSessionStart()
  resetRefreshBackoff()
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  resetCloudSessionStart()
  vi.useRealTimers()
  resetCookieSession()
  announceAccount(SIGNED_OUT)
  confirmToken(null)
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

describe('capabilities', () => {
  it('a 200 {cookie_session: true} turns the cookie mode on, asking once per page load', async () => {
    const { fetch, calls } = routes({ '/bff/capabilities': CAPABLE })
    expect(cookieMode()).toBe(false)
    expect(await ensureCookieMode()).toBe(true)
    expect(await ensureCookieMode()).toBe(true)
    expect(cookieMode()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe(`${ORIGIN}/bff/capabilities`)
    expect(calls[0].method).toBe('GET')
    expect(calls[0].init).toMatchObject({ credentials: 'same-origin', cache: 'no-store' })
    expect(Object.keys(calls[0].headers).map(key => key.toLowerCase())).not.toContain('authorization')
  })

  it.each([
    ['a 404 (an older console, or the flag off)', () => json({ error: 'not found' }, 404)],
    ['a 200 that says no', () => json({ cookie_session: false, version: 1 })],
    ['a 200 that is a page, not JSON', () => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } })],
    ['a 503', () => json({}, 503)]
  ])('%s leaves the legacy mode', async (_name, answer) => {
    routes({ '/bff/capabilities': answer })
    expect(await ensureCookieMode()).toBe(false)
    expect(cookieMode()).toBe(false)
  })

  it('a network error leaves the legacy mode and does not throw', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    expect(await ensureCookieMode()).toBe(false)
    expect(cookieMode()).toBe(false)
  })

  it('asks nothing where the console does not serve the page', async () => {
    localStorage.setItem('muon.cloud.url', 'https://other.example')
    const { fetch } = routes({ '/bff/capabilities': CAPABLE })
    expect(await ensureCookieMode()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('is only for a hosted console origin, never a printer address or another host', () => {
    expect(cookieModeEligible({ origin: ORIGIN, protocol: 'https:', hostname: 'control.muon3d.com' })).toBe(true)
    expect(cookieModeEligible({ origin: 'https://muon3d.local', protocol: 'https:', hostname: 'muon3d.local' })).toBe(false)
    expect(cookieModeEligible({ origin: 'http://10.42.0.1', protocol: 'http:', hostname: '10.42.0.1' })).toBe(false)
    expect(cookieModeEligible({ origin: 'https://evil.example', protocol: 'https:', hostname: 'evil.example' })).toBe(false)
  })
})

describe('the BFF mark (fails closed once the console has said yes)', () => {
  it('a yes leaves the mark, which is not a credential', async () => {
    routes({ '/bff/capabilities': CAPABLE })
    await ensureCookieMode()
    expect(localStorage.getItem(BFF_SEEN_KEY)).toBe('1')
  })

  it.each([
    ['a network error', () => { throw new TypeError('offline') }],
    ['a 503', () => json({}, 503)],
    ['a 500', () => json({}, 500)],
    ['a page that is not JSON', () => new Response('<html>', { status: 200 })]
  ])('with the mark, %s stays in the cookie mode, signed out, and never goes to /token', async (_name, answer) => {
    localStorage.setItem(BFF_SEEN_KEY, '1')
    const { paths } = routes({ '/bff/capabilities': answer, '/v1/me': () => json({ error: 'no' }, 401), '/token': () => json({}, 500) })
    expect(await ensureCookieMode()).toBe(true)
    expect(cookieMode()).toBe(true)
    expect(cookieSignedIn()).toBe(false)
    expect(localStorage.getItem(BFF_SEEN_KEY)).toBe('1')
    expect(paths()).toEqual(['/bff/capabilities'])
    await startCloudSession()
    expect(paths()).not.toContain('/token')
    expect(storedToken()).toBeNull()
  })

  it('with the mark, a timeout stays in the cookie mode too', async () => {
    vi.useFakeTimers()
    localStorage.setItem(BFF_SEEN_KEY, '1')
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('timeout', 'AbortError')))
    })))
    const asking = ensureCookieMode()
    await vi.advanceTimersByTimeAsync(2500)
    expect(await asking).toBe(true)
    expect(cookieMode()).toBe(true)
  })

  it('with the mark, asks again on a backoff, and a later explicit no clears the mark and drops to legacy', async () => {
    vi.useFakeTimers()
    localStorage.setItem(BFF_SEEN_KEY, '1')
    let answers = 0
    const { paths } = routes({ '/bff/capabilities': () => (answers++ === 0 ? json({}, 503) : json({ error: 'off' }, 404)) })
    await ensureCookieMode()
    expect(paths()).toEqual(['/bff/capabilities'])
    await vi.advanceTimersByTimeAsync(CAPABILITIES_RETRY_MS[0])
    expect(paths()).toEqual(['/bff/capabilities', '/bff/capabilities'])
    expect(localStorage.getItem(BFF_SEEN_KEY)).toBeNull()
    expect(cookieMode()).toBe(false)
  })

  it.each([
    ['a 404', () => json({ error: 'not found' }, 404)],
    ['a 200 without cookie_session', () => json({ version: 1 })],
    ['a 200 that says false', () => json({ cookie_session: false })]
  ])('with the mark, %s is the console turning it off: legacy, and the mark is cleared', async (_name, answer) => {
    localStorage.setItem(BFF_SEEN_KEY, '1')
    routes({ '/bff/capabilities': answer })
    expect(await ensureCookieMode()).toBe(false)
    expect(cookieMode()).toBe(false)
    expect(localStorage.getItem(BFF_SEEN_KEY)).toBeNull()
  })

  it('without the mark an unanswered question is the legacy mode, as before', async () => {
    routes({ '/bff/capabilities': () => json({}, 503) })
    expect(await ensureCookieMode()).toBe(false)
    expect(localStorage.getItem(BFF_SEEN_KEY)).toBeNull()
  })

  it('the page start is bounded: the capabilities and the probe timeouts add up to the named constant', () => {
    expect(COOKIE_START_BOUND_MS).toBe(4000)
  })
})

describe('a load whose capabilities question timed out, with the BFF never seen', () => {
  const timesOut = () => vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal!.addEventListener('abort', () => reject(new DOMException('timeout', 'AbortError')))
  })))

  it('is the legacy mode, but a fresh pair lives in memory only and is never written to localStorage', async () => {
    vi.useFakeTimers()
    timesOut()
    const asking = ensureCookieMode()
    await vi.advanceTimersByTimeAsync(2500)
    expect(await asking).toBe(false)
    expect(cookieMode()).toBe(false)
    storeToken('fresh-access')
    storeRefreshToken('fresh-refresh')
    expect(storedToken()).toBe('fresh-access')
    expect(storedRefreshToken()).toBe('fresh-refresh')
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
    storeToken(null)
    expect(storedToken()).toBeNull()
  })

  it('a pair already stored keeps being kept, so a rotation is not lost', async () => {
    vi.useFakeTimers()
    localStorage.setItem(TOKEN_KEY, 'old-access')
    localStorage.setItem(REFRESH_KEY, 'old-refresh')
    timesOut()
    const asking = ensureCookieMode()
    await vi.advanceTimersByTimeAsync(2500)
    await asking
    storeToken('rotated-access')
    storeRefreshToken('rotated-refresh')
    expect(localStorage.getItem(TOKEN_KEY)).toBe('rotated-access')
    expect(localStorage.getItem(REFRESH_KEY)).toBe('rotated-refresh')
  })

  it('asks again on the next load (a new page start asks the console again)', async () => {
    vi.useFakeTimers()
    timesOut()
    const first = ensureCookieMode()
    await vi.advanceTimersByTimeAsync(2500)
    await first
    resetCloudSessionStart()
    const { fetch } = routes({ '/bff/capabilities': CAPABLE })
    expect(await ensureCookieMode()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('a 404 is the legacy mode with its normal persistence', async () => {
    routes({ '/bff/capabilities': () => json({ error: 'not found' }, 404) })
    expect(await ensureCookieMode()).toBe(false)
    storeToken('legacy-access')
    expect(localStorage.getItem(TOKEN_KEY)).toBe('legacy-access')
  })

  it('a 200 that is a page, not JSON, is the legacy mode', async () => {
    routes({ '/bff/capabilities': () => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } }) })
    expect(await ensureCookieMode()).toBe(false)
    expect(cookieMode()).toBe(false)
  })
})

describe('a cookie the console refuses straight after issuing it', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('backs off 30 s, doubling to 5 min, instead of a silent sign-in on every action', async () => {
    signedInCookiePage()
    let now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const { paths } = routes({
      '/v1/printers': () => json({ error: 'refused' }, 401),
      '/v1/me': () => json({ error: 'refused' }, 401),
      '/authorize': (url) => authorized(url, 'code=again'),
      '/bff/session': () => json(SESSION)
    })
    const signIns = () => paths().filter(path => path === '/authorize').length
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    expect(signIns()).toBe(1)
    // Straight away, and up to the wait: no new silent sign-in; the session is not ended by it.
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    now += COOKIE_RENEW_BACKOFF_MS - 1
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    expect(signIns()).toBe(1)
    expect(cookieSignedIn()).toBe(true)
    // After the wait one more is tried, and the next wait is twice as long.
    now += 1
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    expect(signIns()).toBe(2)
    now += COOKIE_RENEW_BACKOFF_MS * 2 - 1
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    expect(signIns()).toBe(2)
    now += 1
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    expect(signIns()).toBe(3)
    // Never past the cap.
    for (let i = 0; i < 6; i++) {
      now += COOKIE_RENEW_BACKOFF_CAP_MS
      await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    }
    now += COOKIE_RENEW_BACKOFF_CAP_MS - 1
    const before = signIns()
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    expect(signIns()).toBe(before)
  })

  it('a success resets the wait', async () => {
    signedInCookiePage()
    const now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    let printers = 0
    const { paths } = routes({
      // First two answers 401 (the call and its retry), then the console accepts the cookie.
      '/v1/printers': () => (printers++ < 2 ? json({ error: 'refused' }, 401) : json({ printers: [] })),
      '/v1/me': () => json({ error: 'refused' }, 401),
      '/authorize': (url) => authorized(url, 'code=again'),
      '/bff/session': () => json(SESSION)
    })
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    await expect(cloudApi.printers()).resolves.toEqual({ printers: [] })
    expect(paths().filter(path => path === '/authorize')).toHaveLength(1)
  })
})

describe('no token anywhere in the cookie mode', () => {
  it('never writes either localStorage key, and reads none', () => {
    setCookieMode(true)
    storeToken('access-never')
    storeRefreshToken('refresh-never')
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
    expect(storedToken()).toBeNull()
    expect(storedRefreshToken()).toBeNull()
    // Even a token a legacy tab left there is not read.
    localStorage.setItem(TOKEN_KEY, 'left-by-another-tab')
    expect(storedToken()).toBeNull()
  })

  it('sends no Authorization header, same-origin credentials, and the CSRF mark on every method', async () => {
    signedInCookiePage()
    const { calls } = routes({
      '/v1/me': () => json(ME),
      '/v1/printers': () => json({ printers: [] }),
      '/v1/me/endpoint': () => json({ endpoint_id: 'e1' }),
      '/v1/me/assertion': () => json({ assertion: 'a', expires_at: 1 })
    })
    await cloudApi.me()
    await cloudApi.printers()
    await cloudApi.registerEndpoint('e1')
    await cloudApi.assertion('https://models.example')
    expect(calls.map(call => `${call.method} ${call.path}`)).toEqual(['GET /v1/me', 'GET /v1/printers', 'PUT /v1/me/endpoint', 'POST /v1/me/assertion'])
    for (const call of calls) {
      expect(Object.keys(call.headers).map(key => key.toLowerCase())).not.toContain('authorization')
      expect(call.headers['x-muon-csrf']).toBe('1')
      expect(call.init.credentials).toBe('same-origin')
    }
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
  })

  it('the legacy mode is as it was: a bearer, no CSRF mark, no credentials option', async () => {
    storeToken('legacy-access')
    const { calls } = routes({ '/v1/printers': () => json({ printers: [] }), '/v1/me/endpoint': () => json({ endpoint_id: 'e1' }) })
    await cloudApi.printers()
    await cloudApi.registerEndpoint('e1')
    for (const call of calls) {
      expect(call.headers).not.toHaveProperty('x-muon-csrf')
      expect(call.init).not.toHaveProperty('credentials')
    }
    expect(calls[0].headers.authorization).toBe('Bearer legacy-access')
    expect(calls[1].headers.authorization).toBe('Bearer legacy-access')
  })
})

describe('POST /bff/session', () => {
  it('sends exactly the code, the verifier and the redirect URI, with the CSRF mark', async () => {
    setCookieMode(true)
    const { calls } = routes({ '/bff/session': () => json(SESSION) })
    const made = await bffSession('code-1', 'verifier-1', `${ORIGIN}/`)
    expect(made).toEqual(SESSION)
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe('POST')
    expect(JSON.parse(calls[0].body!)).toEqual({ code: 'code-1', code_verifier: 'verifier-1', redirect_uri: `${ORIGIN}/` })
    expect(Object.keys(JSON.parse(calls[0].body!)).sort()).toEqual(['code', 'code_verifier', 'redirect_uri'])
    expect(calls[0].headers['x-muon-csrf']).toBe('1')
    expect(calls[0].init.credentials).toBe('same-origin')
    expect(Object.keys(calls[0].headers).map(key => key.toLowerCase())).not.toContain('authorization')
  })

  it.each([
    [400, { code: 'bad_request' }],
    [401, { code: 'code_invalid' }],
    [403, { code: 'csrf_required' }],
    [503, {}]
  ])('a %s is a CloudError with its status and code', async (status, body) => {
    setCookieMode(true)
    routes({ '/bff/session': () => json(body, status) })
    const error = await bffSession('c', 'v', `${ORIGIN}/`).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CloudError)
    expect(error).toMatchObject({ status, code: (body as { code?: string }).code })
  })

  it('the silent prompt=none sign-in exchanges its code there, not at /token, and keeps no token', async () => {
    setCookieMode(true)
    let authorize!: URL
    const { calls, paths } = routes({
      '/authorize': (url) => { authorize = url; return authorized(url, 'code=silent-code') },
      '/bff/session': () => json(SESSION)
    })
    const before = sessionGeneration()
    await checkCentralSession()
    expect(paths()).toEqual(['/authorize', '/bff/session'])
    const body = JSON.parse(calls[1].body!)
    expect(body.code).toBe('silent-code')
    expect(body.redirect_uri).toBe(`${ORIGIN}/`)
    expect(Object.keys(body).sort()).toEqual(['code', 'code_verifier', 'redirect_uri'])
    expect(await challengeFor(body.code_verifier)).toBe(authorize.searchParams.get('code_challenge'))
    expect(cookieSignedIn()).toBe(true)
    expect(sessionGeneration()).toBe(before + 1)
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
  })

  it('a silent sign-in the console refuses leaves the tab signed out', async () => {
    setCookieMode(true)
    routes({
      '/authorize': (url) => authorized(url, 'code=silent-code'),
      '/bff/session': () => json({ code: 'code_invalid' }, 401)
    })
    await checkCentralSession()
    expect(cookieSignedIn()).toBe(false)
    expect(sessionGeneration()).toBe(0)
  })
})

describe('a 401 in the cookie mode', () => {
  const printersOnceThen = (second: () => Response) => {
    let n = 0
    return () => (n++ === 0 ? json({ error: 'your session has ended' }, 401) : second())
  }

  it('runs one silent re-authentication and retries the request once', async () => {
    signedInCookiePage()
    const { paths, calls } = routes({
      '/v1/printers': printersOnceThen(() => json({ printers: [{ id: 'p1' }] })),
      '/v1/me': () => json({ error: 'your session has ended' }, 401),
      '/authorize': (url) => authorized(url, 'code=again'),
      '/bff/session': () => json(SESSION)
    })
    const answer = await cloudApi.printers()
    expect(answer).toEqual({ printers: [{ id: 'p1' }] })
    expect(paths()).toEqual(['/v1/printers', '/v1/me', '/authorize', '/bff/session', '/v1/printers'])
    expect(JSON.parse(calls[3].body!).code).toBe('again')
    expect(sessionGeneration()).toBe(2)
    expect(sessionStamp()).toBe('gen:2')
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
  })

  it('does not retry a second time when the retry is a 401 too', async () => {
    signedInCookiePage()
    const { paths } = routes({
      '/v1/printers': () => json({ error: 'no' }, 401),
      '/v1/me': () => json({ error: 'no' }, 401),
      '/authorize': (url) => authorized(url, 'code=again'),
      '/bff/session': () => json(SESSION)
    })
    await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
    expect(paths()).toEqual(['/v1/printers', '/v1/me', '/authorize', '/bff/session', '/v1/printers'])
  })

  it('a burst of 401s shares one silent re-authentication', async () => {
    signedInCookiePage()
    const first = new Set<string>()
    const once = (name: string, second: () => Response) => () => {
      if (first.has(name)) return second()
      first.add(name)
      return json({ error: 'ended' }, 401)
    }
    const { paths } = routes({
      '/v1/printers': once('printers', () => json({ printers: [] })),
      '/v1/me/notices': once('notices', () => json({ notices: [], unread: 0, next: null })),
      '/v1/me': () => json({ error: 'ended' }, 401),
      '/authorize': (url) => authorized(url, 'code=again'),
      '/bff/session': () => json(SESSION)
    })
    await Promise.all([cloudApi.printers(), cloudApi.notices()])
    expect(paths().filter(path => path === '/authorize')).toHaveLength(1)
    expect(paths().filter(path => path === '/bff/session')).toHaveLength(1)
  })

  it('another tab having renewed the cookie is noticed without a second sign-in', async () => {
    signedInCookiePage()
    const { paths } = routes({
      '/v1/printers': printersOnceThen(() => json({ printers: [] })),
      '/v1/me': () => json(ME)
    })
    await expect(cloudApi.printers()).resolves.toEqual({ printers: [] })
    expect(paths()).toEqual(['/v1/printers', '/v1/me', '/v1/printers'])
  })

  it('a re-authentication the console refuses ends the session: signed out, and the other tabs told', async () => {
    signedInCookiePage()
    const heard: unknown[] = []
    const tab = new BroadcastChannel('muon.cloud.session')
    tab.onmessage = (event) => heard.push(event.data)
    try {
      routes({
        '/v1/printers': () => json({ error: 'ended' }, 401),
        '/v1/me': () => json({ error: 'ended' }, 401),
        '/authorize': (url) => authorized(url, 'error=login_required')
      })
      await expect(cloudApi.printers()).rejects.toMatchObject({ status: 401 })
      expect(cookieSignedIn()).toBe(false)
      expect(sessionStamp()).toBeNull()
      expect(hasSession()).toBe(false)
      await vi.waitFor(() => expect(heard).toEqual([{ type: 'signed-out' }]))
    } finally {
      tab.close()
    }
  })
})

describe('identity guards follow the session generation', () => {
  it('the stamp is the token in the legacy mode and gen:<n> in the cookie mode', () => {
    storeToken('legacy-access')
    expect(sessionStamp()).toBe('legacy-access')
    localStorage.clear()
    setCookieMode(true)
    expect(sessionStamp()).toBeNull()
    markCookieSignedIn(ACCOUNT)
    expect(sessionStamp()).toBe('gen:1')
    markCookieSignedIn(ACCOUNT)
    expect(sessionStamp()).toBe('gen:2')
    markCookieSignedOut()
    expect(sessionStamp()).toBeNull()
    expect(sessionGeneration()).toBe(3)
    markCookieSignedIn(ACCOUNT)
    expect(sessionStamp()).toBe('gen:4')
  })

  it('a stamp captured before a new generation no longer matches (what every guard compares)', () => {
    signedInCookiePage()
    const captured = sessionStamp()
    expect(sessionStamp()).toBe(captured)
    markCookieSignedIn({ ...ACCOUNT, id: 'a2' })
    expect(sessionStamp()).not.toBe(captured)
  })

  it('an account confirmed for one generation is not confirmed for the next', () => {
    signedInCookiePage()
    announceAccount(identityOf(ACCOUNT))
    confirmToken(sessionStamp())
    expect(confirmedAccountId(sessionStamp())).toBe('a1')
    markCookieSignedIn(ACCOUNT)
    expect(confirmedAccountId(sessionStamp())).toBeNull()
  })

  it('the Library assertion cache is keyed by the stamp: a new generation asks again, none refuses', async () => {
    signedInCookiePage()
    const fetchAssertion = vi.fn(async () => ({ assertion: 'minted', expires_at: Math.floor(Date.now() / 1000) + 600 }))
    const cache = createAssertionCache({ fetch: fetchAssertion, session: sessionStamp, account: () => 'a1' })
    await cache.get()
    await cache.get()
    expect(fetchAssertion).toHaveBeenCalledTimes(1)
    markCookieSignedIn(ACCOUNT)
    await cache.get()
    expect(fetchAssertion).toHaveBeenCalledTimes(2)
    markCookieSignedOut()
    await expect(cache.get()).rejects.toMatchObject({ code: 'not-signed-in' })
    expect(fetchAssertion).toHaveBeenCalledTimes(2)
  })
})

describe('POST /bff/logout', () => {
  it('is a POST with the CSRF mark and never throws', async () => {
    setCookieMode(true)
    const { calls } = routes({ '/bff/logout': () => new Response(null, { status: 204 }) })
    await bffLogout()
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe('POST')
    expect(calls[0].headers['x-muon-csrf']).toBe('1')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    await expect(bffLogout()).resolves.toBeUndefined()
  })

  it('asks nothing in the legacy mode', async () => {
    const { fetch } = routes({ '/bff/logout': () => new Response(null, { status: 204 }) })
    await bffLogout()
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('the other tabs', () => {
  it('a message names a kind of change and nothing else', async () => {
    setCookieMode(true)
    const heard: unknown[] = []
    const tab = new BroadcastChannel('muon.cloud.session')
    tab.onmessage = (event) => heard.push(event.data)
    try {
      announceToOtherTabs('session-changed')
      announceToOtherTabs('signed-out')
      await vi.waitFor(() => expect(heard).toHaveLength(2))
      expect(heard).toEqual([{ type: 'session-changed' }, { type: 'signed-out' }])
      for (const message of heard) expect(Object.keys(message as object)).toEqual(['type'])
    } finally {
      tab.close()
    }
  })

  it('says nothing in the legacy mode', async () => {
    const heard: unknown[] = []
    const tab = new BroadcastChannel('muon.cloud.session')
    tab.onmessage = (event) => heard.push(event.data)
    try {
      announceToOtherTabs('signed-out')
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(heard).toEqual([])
    } finally {
      tab.close()
    }
  })
})

describe('start of a page', () => {
  const LEGACY = { access: 'old-access', refresh: 'old-refresh' }
  const withLegacyKeys = () => {
    localStorage.setItem(TOKEN_KEY, LEGACY.access)
    localStorage.setItem(REFRESH_KEY, LEGACY.refresh)
  }

  it('a browser that already holds the cookie session starts signed in, with no trip to authorize', async () => {
    const { paths } = routes({ '/bff/capabilities': CAPABLE, '/v1/me': () => json(ME), '/authorize': (url) => authorized(url, 'code=x') })
    await startCloudSession()
    expect(paths()).toEqual(['/bff/capabilities', '/v1/me'])
    expect(cookieSignedIn()).toBe(true)
    expect(sessionStamp()).toBe('gen:1')
    await checkCentralSession()
    expect(paths()).toEqual(['/bff/capabilities', '/v1/me'])
  })

  it('migration: old keys are deleted unspent, the silent sign-in makes the cookie session, and nothing is revoked', async () => {
    withLegacyKeys()
    const { paths, calls } = routes({
      '/bff/capabilities': CAPABLE,
      '/v1/me': () => json({ error: 'no session' }, 401),
      '/authorize': (url) => authorized(url, 'code=migrate'),
      '/bff/session': () => json(SESSION)
    })
    await startCloudSession()
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
    await checkCentralSession()
    expect(cookieSignedIn()).toBe(true)
    // `POST /v1/auth/sign-out` with the old bearer would end the browser session and so the new cookie session too.
    expect(paths()).toEqual(['/bff/capabilities', '/v1/me', '/authorize', '/bff/session'])
    expect(paths()).not.toContain('/v1/auth/sign-out')
    for (const call of calls) {
      expect(JSON.stringify(call.headers)).not.toContain(LEGACY.access)
      expect(call.body ?? '').not.toContain(LEGACY.refresh)
    }
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
  })

  it('migration: when the silent sign-in fails the keys are deleted and the tab stays signed out', async () => {
    withLegacyKeys()
    routes({
      '/bff/capabilities': CAPABLE,
      '/v1/me': () => json({ error: 'no session' }, 401),
      '/authorize': (url) => authorized(url, 'error=login_required')
    })
    await startCloudSession()
    await checkCentralSession()
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
    expect(cookieSignedIn()).toBe(false)
    expect(hasSession()).toBe(false)
  })

  it('the legacy mode keeps its keys and its session', async () => {
    withLegacyKeys()
    routes({ '/bff/capabilities': () => json({}, 404) })
    await startCloudSession()
    expect(cookieMode()).toBe(false)
    expect(localStorage.getItem(TOKEN_KEY)).toBe(LEGACY.access)
    expect(localStorage.getItem(REFRESH_KEY)).toBe(LEGACY.refresh)
    expect(storedToken()).toBe(LEGACY.access)
    expect(sessionStamp()).toBe(LEGACY.access)
  })
})
