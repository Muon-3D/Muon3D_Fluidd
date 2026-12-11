import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { accountsApi } from '@/accounts/services/account-api'
import { ACCEPTED_ISSUERS, issuerOk, dropCallbackReferrer, holdCallbackReferrer, ACCOUNTS_SCOPE, callbackUri, clearAccountTokens, completeCallback, beginAuthorize, resetOAuthForTests, safeReturnPath } from '@/accounts/services/oauth'
import * as oauthModule from '@/accounts/services/oauth'
import { startProvider, type ProviderId } from '@/accounts/services/providers'
import { retryHandoff, keepPendingSession, clearPendingSession, signOut, resetSignOutForTests } from '@/accounts/services/session'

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
    localStorage.setItem('muon.accounts.token', 'old')
    localStorage.setItem('muon.accounts.refresh', 'r1')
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
    expect(localStorage.getItem('muon.accounts.refresh')).toBe('r2')
  })

  it('a second 401 after renewing is the answer, with no third try', async () => {
    localStorage.setItem('muon.accounts.token', 'old')
    localStorage.setItem('muon.accounts.refresh', 'r1')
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
      return { ok: true, redirected: true, url: `${location.origin}/auth/callback?error=login_required&state=${state}&iss=https://control.muon3d.com`, body: null }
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
    localStorage.setItem('muon.accounts.token', 'account-token')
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
    localStorage.setItem('muon.accounts.token', 'a')
    localStorage.setItem('muon.accounts.refresh', 'b')
    clearAccountTokens()
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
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
    expect(await completeCallback(`?code=c&state=${state}&iss=https://control.muon3d.com`)).toBe('/account')
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('client_id=accounts')
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('code_verifier=')
  })

  it('the callback takes code and state off the address before anything else, and sends no referrer', async () => {
    const url = new URL(await beginAuthorize('/account/security', true))
    const state = url.searchParams.get('state')!
    const search = `?code=c1&state=${state}&iss=https://control.muon3d.com&error_description=x`
    window.history.replaceState(null, '', `/auth/callback?code=c1&state=${state}&iss=https://control.muon3d.com&error_description=x`)
    holdCallbackReferrer()
    expect(document.head.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer')
    fetchMock.mockResolvedValueOnce(json(200, { access_token: 'a', refresh_token: 'r' }))
    expect(await completeCallback(search)).toBe('/account/security')
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('code=c1')
    expect(fetchMock.mock.calls[0][1].referrerPolicy).toBe('same-origin')
    dropCallbackReferrer()
    expect(document.head.querySelector('meta[name="referrer"]')).toBeNull()
  })

  it('accepts exactly the console issuers: never the page origin, never an unknown host', () => {
    expect(issuerOk('https://control.muon3d.com')).toBe(true)
    expect(issuerOk('https://accounts.muon3d.com')).toBe(true)
    expect(issuerOk(location.origin)).toBe(false)
    expect(issuerOk('http://localhost:8093')).toBe(false)
    expect(issuerOk('https://evil.example')).toBe(false)
    expect(issuerOk('https://control.muon3d.com.evil.example')).toBe(false)
    expect(issuerOk('https://control.muon3d.com/')).toBe(false)
    expect(ACCEPTED_ISSUERS).toHaveLength(2)
  })

  it('a handoff drops the account tokens so a new sign-in never inherits the last one', async () => {
    localStorage.setItem('muon.accounts.token', 'account-a')
    localStorage.setItem('muon.accounts.refresh', 'refresh-a')
    fetchMock.mockResolvedValue(json(200, { code: 'c' }))
    keepPendingSession({ token: 'legacy-b', account: { name: 'B', email: 'b@example.test' } }, 'password')
    const go = vi.fn()
    await retryHandoff({ next: '/account', go })
    expect(go).toHaveBeenCalled()
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
  })

  it('startProvider drops the account tokens first, synchronously, with no OAuth chunk involved', () => {
    localStorage.setItem('muon.accounts.token', 'account-a')
    localStorage.setItem('muon.accounts.refresh', 'refresh-a')
    // An unknown provider id never navigates, which is all this test needs.
    startProvider('nope' as ProviderId, 'signin')
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
  })

  it('a refresh that finishes after a clear does not write the old tokens back', async () => {
    localStorage.setItem('muon.accounts.token', 'old')
    localStorage.setItem('muon.accounts.refresh', 'r1')
    let release!: (response: Response) => void
    fetchMock
      .mockResolvedValueOnce(json(401, { error: 'ended' }))
      .mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve }))
    const call = accountsApi.sessions().catch(error => error)
    await new Promise(resolve => setTimeout(resolve, 20))
    // A new sign-in starts while the renewal is on the wire.
    clearAccountTokens()
    release(json(200, { access_token: 'new-a', refresh_token: 'r2' }))
    expect(await call).toMatchObject({ status: 401 })
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
  })

  it('a silent sign-in that finishes after a clear does not store the previous person\'s tokens', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    fetchMock.mockImplementation(async (input: string) => {
      if (String(input).startsWith('/authorize')) {
        await gate
        const state = new URL(input, location.origin).searchParams.get('state')
        return { ok: true, redirected: true, url: `${location.origin}/auth/callback?code=c9&state=${state}&iss=https://control.muon3d.com`, body: null }
      }
      return json(200, { access_token: 'new-a', refresh_token: 'r-a' })
    })
    const call = accountsApi.sessions().catch(error => error)
    await new Promise(resolve => setTimeout(resolve, 20))
    // Another sign-in starts while the silent trip is on the wire.
    clearAccountTokens()
    release()
    expect(await call).toMatchObject({ status: 401, code: 'login_required' })
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
  })

  describe('sign-out', () => {
    let submit: MockInstance<[], void>
    beforeEach(() => {
      resetSignOutForTests()
      submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
    })
    afterEach(() => { submit.mockRestore(); vi.restoreAllMocks() })
    const flush = () => new Promise(resolve => setTimeout(resolve, 0))

    it('ends the client session with the access token, then logs out, then clears the tokens', async () => {
      localStorage.setItem('muon.accounts.token', 'account-token')
      localStorage.setItem('muon.accounts.refresh', 'r1')
      fetchMock.mockResolvedValue(json(200, { ok: true }))
      await signOut()
      await flush()
      const call = fetchMock.mock.calls.find(c => String(c[0]) === '/v1/auth/sign-out')!
      expect(call[1].method).toBe('POST')
      expect(authorizationOf(call)?.Authorization).toBe('Bearer account-token')
      // Only that one path outside /v1/me* and /v1/printers* takes the bearer.
      const others = fetchMock.mock.calls.filter(c => /\/v1\/(client-events|handoff|printers\/[^/]+\/access)/.test(String(c[0])))
      expect(others).toEqual([])
      expect(submit).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem('muon.accounts.token')).toBeNull()
      expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
    })

    it('renews an expired access token once, then signs out with the new one', async () => {
      localStorage.setItem('muon.accounts.token', 'old')
      localStorage.setItem('muon.accounts.refresh', 'r1')
      fetchMock
        .mockResolvedValueOnce(json(401, { error: 'ended' }))
        .mockResolvedValueOnce(json(200, { access_token: 'new', refresh_token: 'r2' }))
        .mockResolvedValueOnce(json(200, { ok: true }))
      await signOut()
      await flush()
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(authorizationOf(fetchMock.mock.calls[2])?.Authorization).toBe('Bearer new')
      expect(submit).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    })

    it('the tokens are gone before the logout form is submitted, even when the OAuth chunk fails', async () => {
      localStorage.setItem('muon.accounts.token', 'account-token')
      localStorage.setItem('muon.accounts.refresh', 'r1')
      vi.spyOn(oauthModule, 'endClientSession').mockRejectedValue(new Error('chunk 404'))
      let atSubmit: string | null = 'unset'
      submit.mockImplementation(() => { atSubmit = localStorage.getItem('muon.accounts.token') })
      await signOut()
      expect(submit).toHaveBeenCalledTimes(1)
      expect(atSubmit).toBeNull()
      expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
    })

    it('with only a refresh token left, renews first and then signs out', async () => {
      localStorage.setItem('muon.accounts.refresh', 'r1')
      fetchMock
        .mockResolvedValueOnce(json(200, { access_token: 'new', refresh_token: 'r2' }))
        .mockResolvedValueOnce(json(200, { ok: true }))
      await signOut()
      await flush()
      expect(fetchMock.mock.calls[0][0]).toBe('/token')
      expect(fetchMock.mock.calls[1][0]).toBe('/v1/auth/sign-out')
      expect(authorizationOf(fetchMock.mock.calls[1])?.Authorization).toBe('Bearer new')
      expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
    })

    it('a failed sign-out call, or a refused renewal, never blocks the logout or the local clear', async () => {
      localStorage.setItem('muon.accounts.token', 'old')
      localStorage.setItem('muon.accounts.refresh', 'r1')
      fetchMock.mockRejectedValue(new TypeError('network down'))
      await signOut()
      await flush()
      expect(submit).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem('muon.accounts.token')).toBeNull()
      expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()

      resetSignOutForTests()
      localStorage.setItem('muon.accounts.token', 'old')
      localStorage.setItem('muon.accounts.refresh', 'r1')
      fetchMock.mockReset()
      fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(400, { error: 'invalid_grant' }))
      await signOut()
      await flush()
      expect(submit).toHaveBeenCalledTimes(2)
      expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    })
  })
})
