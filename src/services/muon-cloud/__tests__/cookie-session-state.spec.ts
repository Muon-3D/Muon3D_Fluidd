/**
 * KAN-9666: the cookie session as the session's owner (state.ts) lives it: the callback's code goes to
 * `POST /bff/session`, sign-out posts `/bff/logout` before the accounts logout, and the tabs of a browser follow each
 * other over a channel that carries no credential.
 *
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CloudError, REFRESH_KEY, TOKEN_KEY, cloudApi, resetCloudSessionStart, resetRefreshBackoff, sessionStamp } from '../api'
import { cloudState, initCloud, signOut } from '../state'
import { announceAccount, confirmToken, confirmedAccountId, SIGNED_OUT } from '../account-events'
import { cookieSignedIn, resetCookieSession, sessionGeneration, setCookieMode } from '../session'

vi.mock('../iroh', () => ({ browserEndpoint: vi.fn(), forgetBrowserKey: vi.fn(), IrohPrinter: class {} }))

const ORIGIN = 'https://control.muon3d.com'
const ACCOUNT = { id: 'a1', email: 'jack@example.test', name: 'Jack', created_at: 1 }
const OTHER = { id: 'a2', email: 'sam@example.test', name: 'Sam', created_at: 2 }
const SESSION = { account: ACCOUNT, expires_at: 2_000_000_000, idle_expires_at: 1_900_000_000 }

interface Call { path: string, method: string, headers: Record<string, string>, body: string | null }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let calls: Call[] = []
let other: BroadcastChannel
let heard: unknown[] = []

function serve (table: Record<string, () => Response>) {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    calls.push({ path: url.pathname, method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, body: typeof init.body === 'string' ? init.body : null })
    const answer = table[url.pathname]
    if (!answer) throw new TypeError(`no route for ${url.pathname}`)
    return answer()
  }))
}

/** A return from `/authorize` carrying `code`, for a trip this tab started (the pending request is in its sessionStorage). */
function comeBackWithCode (code: string) {
  sessionStorage.setItem('muon.cloud.authorize', JSON.stringify({ state: 'state-1', verifier: 'verifier-1', returnTo: '/fleet', silent: false }))
  window.history.replaceState(null, '', `/?code=${code}&state=state-1&iss=${encodeURIComponent(ORIGIN)}`)
}

beforeEach(() => {
  vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', 'false')
  localStorage.clear()
  sessionStorage.clear()
  resetCookieSession()
  resetCloudSessionStart()
  resetRefreshBackoff()
  window.history.replaceState(null, '', '/')
  setCookieMode(true)
  heard = []
  other = new BroadcastChannel('muon.cloud.session')
  other.onmessage = (event) => heard.push(event.data)
  vi.spyOn(cloudApi, 'me').mockResolvedValue({ account: ACCOUNT, endpoint_id: null })
  vi.spyOn(cloudApi, 'meWithoutRefresh').mockResolvedValue({ account: ACCOUNT, endpoint_id: null })
  vi.spyOn(cloudApi, 'printers').mockResolvedValue({ printers: [] })
  vi.spyOn(cloudApi, 'getLayout').mockResolvedValue({ layout: {} })
})
afterEach(async () => {
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
  await signOut()
  document.querySelectorAll('form').forEach(form => form.remove())
  other.close()
  resetCookieSession()
  announceAccount(SIGNED_OUT)
  confirmToken(null)
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

describe('sign-in', () => {
  it('the callback\'s code is exchanged at /bff/session with exactly its three fields, and no token is kept', async () => {
    serve({ '/bff/session': () => json(SESSION) })
    comeBackWithCode('code-1')
    const before = sessionGeneration()
    const returnTo = await initCloud()
    expect(returnTo).toBe('/fleet')
    expect(calls.map(call => `${call.method} ${call.path}`)).toEqual(['POST /bff/session'])
    expect(JSON.parse(calls[0].body!)).toEqual({ code: 'code-1', code_verifier: 'verifier-1', redirect_uri: `${ORIGIN}/` })
    expect(calls[0].headers['x-muon-csrf']).toBe('1')
    expect(cloudState.account?.id).toBe('a1')
    expect(cookieSignedIn()).toBe(true)
    expect(sessionGeneration()).toBeGreaterThan(before)
    expect(sessionStamp()).toBe(`gen:${sessionGeneration()}`)
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull()
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('code-1')
    // The account is confirmed for the new generation, so the Library and run reports may use it.
    await vi.waitFor(() => expect(confirmedAccountId(sessionStamp())).toBe('a1'))
    await vi.waitFor(() => expect(heard).toEqual([{ type: 'session-changed' }]))
  })

  it('a code the console refuses leaves the tab signed out, with the console\'s sentence shown', async () => {
    serve({ '/bff/session': () => json({ error: 'that code is no good', code: 'code_invalid' }, 401) })
    comeBackWithCode('code-2')
    await initCloud()
    expect(cloudState.account).toBeNull()
    expect(cookieSignedIn()).toBe(false)
    expect(cloudState.error).toBe('that code is no good')
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
  })
})

describe('sign-out', () => {
  it('clears memory, posts /bff/logout, and only then submits the accounts logout form', async () => {
    serve({ '/bff/session': () => json(SESSION), '/bff/logout': () => new Response(null, { status: 204 }) })
    comeBackWithCode('code-3')
    await initCloud()
    const generation = sessionGeneration()
    let loggedOutBeforeForm = false
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {
      loggedOutBeforeForm = calls.some(call => call.path === '/bff/logout')
    })
    // The sign-in's own broadcast arrives asynchronously: wait for it, then listen from the sign-out on.
    await vi.waitFor(() => expect(heard).toEqual([{ type: 'session-changed' }]))
    heard.length = 0
    expect(await signOut()).toBe(true)
    expect(loggedOutBeforeForm).toBe(true)
    const logout = calls.filter(call => call.path === '/bff/logout')
    expect(logout).toHaveLength(1)
    expect(logout[0].method).toBe('POST')
    expect(logout[0].headers['x-muon-csrf']).toBe('1')
    expect(cloudState.account).toBeNull()
    expect(cookieSignedIn()).toBe(false)
    expect(sessionStamp()).toBeNull()
    expect(sessionGeneration()).toBeGreaterThan(generation)
    const form = document.querySelector('form')!
    expect(form.action).toBe(`${ORIGIN}/logout`)
    expect(form.method).toBe('post')
    await vi.waitFor(() => expect(heard).toEqual([{ type: 'signed-out' }]))
  })

  it('still goes on to the accounts logout when /bff/logout cannot be reached', async () => {
    serve({ '/bff/session': () => json(SESSION) })
    comeBackWithCode('code-4')
    await initCloud()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    expect(await signOut()).toBe(true)
    expect(submit).toHaveBeenCalledOnce()
    expect(cloudState.account).toBeNull()
  })
})

describe('other tabs', () => {
  it('a sign-out in another tab signs this one out', async () => {
    serve({ '/bff/session': () => json(SESSION) })
    comeBackWithCode('code-5')
    await initCloud()
    expect(cloudState.account?.id).toBe('a1')
    const generation = sessionGeneration()
    other.postMessage({ type: 'signed-out' })
    await vi.waitFor(() => expect(cloudState.account).toBeNull())
    expect(cookieSignedIn()).toBe(false)
    expect(sessionGeneration()).toBeGreaterThan(generation)
    // A tab that hears of a sign-out does not tell the others again.
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(heard.filter(message => (message as { type: string }).type === 'signed-out')).toEqual([])
  })

  it('a session change in another tab is asked of the console, and an account switch is adopted', async () => {
    serve({ '/bff/session': () => json(SESSION) })
    comeBackWithCode('code-6')
    await initCloud()
    const before = sessionStamp()
    vi.mocked(cloudApi.meWithoutRefresh).mockResolvedValue({ account: OTHER, endpoint_id: null })
    other.postMessage({ type: 'session-changed' })
    await vi.waitFor(() => expect(cloudState.account?.id).toBe('a2'))
    expect(sessionStamp()).not.toBe(before)
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
  })

  it('a session change in another tab that the console no longer knows signs this tab out', async () => {
    serve({ '/bff/session': () => json(SESSION) })
    comeBackWithCode('code-7')
    await initCloud()
    vi.mocked(cloudApi.meWithoutRefresh).mockRejectedValue(new CloudError('ended', 401))
    other.postMessage({ type: 'session-changed' })
    await vi.waitFor(() => expect(cloudState.account).toBeNull())
    expect(cookieSignedIn()).toBe(false)
  })

  it('every message this module sends names a kind of change and nothing else', async () => {
    serve({ '/bff/session': () => json(SESSION), '/bff/logout': () => new Response(null, { status: 204 }) })
    comeBackWithCode('code-8')
    await initCloud()
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    await signOut()
    await vi.waitFor(() => expect(heard).toHaveLength(2))
    for (const message of heard) {
      expect(Object.keys(message as object)).toEqual(['type'])
      expect(['session-changed', 'signed-out']).toContain((message as { type: string }).type)
    }
    expect(JSON.stringify(heard)).not.toMatch(/a1|jack|code-8|verifier|gen:/)
  })
})
