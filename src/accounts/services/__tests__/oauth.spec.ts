import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountsApi } from '@/accounts/services/account-api'
import { captureCallbackReturn, dropCallbackReferrer, ACCOUNTS_SCOPE, callbackUri, clearAccountTokens, completeCallback, beginAuthorize, resetOAuthForTests, safeReturnPath } from '@/accounts/services/oauth'
import { retryHandoff, keepPendingSession, clearPendingSession } from '@/accounts/services/session'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('account pages OAuth (KAN-9877)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    localStorage.clear()
    resetOAuthForTests()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    clearPendingSession()
  })

  const authorizationOf = (call: unknown[]) => (call[1] as RequestInit | undefined)?.headers as Record<string, string> | undefined

  it('sends the stored account token to /v1/me*, and renews once on a 401', async () => {
    localStorage.setItem('muon.cloud.token', 'old')
    localStorage.setItem('muon.cloud.refresh', 'r1')
    fetchMock
      .mockResolvedValueOnce(json(401, { error: 'ended' }))
      .mockResolvedValueOnce(json(200, { access_token: 'new', refresh_token: 'r2' }))
      .mockResolvedValueOnce(json(200, { sessions: [] }))
    await accountsApi.sessions()
    expect(authorizationOf(fetchMock.mock.calls[0])?.Authorization).toBe('Bearer old')
    expect(fetchMock.mock.calls[1][0]).toBe('/token')
    expect(String(fetchMock.mock.calls[1][1].body)).toContain('grant_type=refresh_token')
    expect(authorizationOf(fetchMock.mock.calls[2])?.Authorization).toBe('Bearer new')
    // Refresh tokens rotate: the new one is kept.
    expect(localStorage.getItem('muon.cloud.refresh')).toBe('r2')
  })

  it('a second 401 after renewing is the answer, with no third try', async () => {
    localStorage.setItem('muon.cloud.token', 'old')
    localStorage.setItem('muon.cloud.refresh', 'r1')
    fetchMock
      .mockResolvedValueOnce(json(401, { error: 'ended' }))
      .mockResolvedValueOnce(json(200, { access_token: 'new', refresh_token: 'r2' }))
      .mockResolvedValueOnce(json(401, { error: 'ended' }))
    await expect(accountsApi.sessions()).rejects.toMatchObject({ status: 401 })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('no token and no session: one silent /authorize, then login_required, never a second try', async () => {
    // The state is the one this page sent: echo it back as the console does.
    fetchMock.mockImplementation(async (input: string) => {
      const state = new URL(input, location.origin).searchParams.get('state')
      return { ok: true, redirected: true, url: `${location.origin}/auth/callback?error=login_required&state=${state}&iss=${location.origin}`, body: null }
    })
    await expect(accountsApi.sessions()).rejects.toMatchObject({ status: 401, code: 'login_required' })
    await expect(accountsApi.sessions()).rejects.toMatchObject({ status: 401, code: 'login_required' })
    const authorizes = fetchMock.mock.calls.filter(call => String(call[0]).includes('/authorize?'))
    expect(authorizes).toHaveLength(1)
    const query = new URL(String(authorizes[0][0]), location.origin).searchParams
    expect(query.get('client_id')).toBe('accounts')
    expect(query.get('scope')).toBe(ACCOUNTS_SCOPE)
    expect(query.get('prompt')).toBe('none')
    expect(query.get('redirect_uri')).toBe(callbackUri())
    expect(query.get('code_challenge_method')).toBe('S256')
  })

  it('never attaches the account token to handoff, and the cookie-only paths stay out of the token flow', async () => {
    localStorage.setItem('muon.cloud.token', 'account-token')
    fetchMock.mockResolvedValue(json(200, { code: 'c' }))
    keepPendingSession({ token: 'legacy-session', account: { name: 'n', email: 'e' } }, 'password')
    await retryHandoff({ next: '/account', go: () => {} })
    await accountsApi.removePrinter('p1').catch(() => {})
    const bad = fetchMock.mock.calls
      .filter(call => /\/v1\/(client-events|handoff|printers\/[^/]+\/access)/.test(String(call[0])))
      .filter(call => Object.values(authorizationOf(call) ?? {}).some(v => String(v).includes('account-token')))
    expect(bad).toEqual([])
    const handoff = fetchMock.mock.calls.find(call => String(call[0]) === '/v1/handoff')!
    // The sign-in page's own legacy session starts a handoff; the account token never does.
    expect(authorizationOf(handoff)?.Authorization).toBe('Bearer legacy-session')
  })

  it('sign-out clears the tokens', () => {
    localStorage.setItem('muon.cloud.token', 'a')
    localStorage.setItem('muon.cloud.refresh', 'b')
    clearAccountTokens()
    expect(localStorage.getItem('muon.cloud.token')).toBeNull()
    expect(localStorage.getItem('muon.cloud.refresh')).toBeNull()
  })

  it('the callback keeps to a same-origin path and refuses a return this tab did not start', async () => {
    expect(safeReturnPath('//evil.example')).toBe('/account')
    expect(safeReturnPath('/\\evil')).toBe('/account')
    expect(safeReturnPath('https://evil.example')).toBe('/account')
    expect(safeReturnPath('/account/security?x=1')).toBe('/account/security?x=1')
    expect(await completeCallback('?code=c&state=nope')).toBeNull()
    const url = new URL(await beginAuthorize('//evil.example', true))
    fetchMock.mockResolvedValueOnce(json(200, { access_token: 'a', refresh_token: 'r' }))
    const state = url.searchParams.get('state')!
    expect(await completeCallback(`?code=c&state=${state}&iss=${location.origin}`)).toBe('/account')
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('client_id=accounts')
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('code_verifier=')
  })

  it('the callback takes code and state off the address before anything else, and sends no referrer', async () => {
    const url = new URL(await beginAuthorize('/account/security', true))
    const state = url.searchParams.get('state')!
    window.history.replaceState(null, '', `/auth/callback?code=c1&state=${state}&iss=${location.origin}&error_description=x`)
    captureCallbackReturn()
    expect(window.location.search).toBe('')
    expect(window.location.href).not.toMatch(/code|state|error/)
    expect(document.head.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer')
    fetchMock.mockResolvedValueOnce(json(200, { access_token: 'a', refresh_token: 'r' }))
    expect(await completeCallback()).toBe('/account/security')
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('code=c1')
    expect(fetchMock.mock.calls[0][1].referrerPolicy).toBe('same-origin')
    dropCallbackReferrer()
    expect(document.head.querySelector('meta[name="referrer"]')).toBeNull()
  })
})
