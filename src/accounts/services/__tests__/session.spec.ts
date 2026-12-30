import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMfaAttempt, finishSignIn, getPendingSession, retryHandoff } from '../session'

const session = { token: 'fixture-session', account: { name: 'Tester', email: 'tester@example.test' } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fetchMock = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>()

function options () {
  return { verify: vi.fn(), offer: vi.fn(), go: vi.fn(), next: '/account', stepUp: false }
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
})

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('sign-in pipeline', () => {
  it('pipeline order verify, offer, handoff', async () => {
    const credential = { isUserVerifyingPlatformAuthenticatorAvailable: vi.fn().mockResolvedValue(true) }
    vi.stubGlobal('PublicKeyCredential', credential)
    const hooks = options()
    fetchMock.mockResolvedValueOnce(json({ email_verified: false }))
    expect(await finishSignIn(session, 'password', hooks)).toBe('verify')
    expect(hooks.verify).toHaveBeenCalledOnce()
    expect(hooks.offer).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(json({ email_verified: true }))
      .mockResolvedValueOnce(json({ show: true, round: 1 }))
      .mockResolvedValueOnce(json({ code: 'fixture-handoff' }))
    hooks.offer.mockImplementationOnce(() => {
      expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/v1/me', '/v1/me/passkey-prompt'])
    })
    expect(await finishSignIn(session, 'password', hooks)).toBe('handoff')
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/v1/me', '/v1/me/passkey-prompt', '/v1/handoff'])
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer fixture-session' } })
    expect(hooks.offer).toHaveBeenCalledWith(1)
    expect(hooks.go).toHaveBeenCalledWith('/handoff?code=fixture-handoff&next=%2Faccount')
    expect(getPendingSession()).toBeNull()
  })

  it('handoff failure shows retry', async () => {
    const hooks = options()
    fetchMock.mockResolvedValueOnce(json({ email_verified: true }))
      .mockResolvedValueOnce(json({ error: 'unavailable' }, 503))
      .mockResolvedValueOnce(json({ code: 'fixture-handoff' }))
    await expect(finishSignIn(session, 'passkey', hooks)).rejects.toMatchObject({ status: 503 })
    expect(hooks.go).not.toHaveBeenCalled()
    await retryHandoff(hooks)
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/v1/me', '/v1/handoff', '/v1/handoff'])
    expect(hooks.go).toHaveBeenCalledOnce()
  })

  it('cleared on pagehide', async () => {
    const hooks = options()
    fetchMock.mockResolvedValueOnce(json({ email_verified: false }))
    await finishSignIn(session, 'password', hooks)
    expect(getPendingSession()).toMatchObject(session)
    window.dispatchEvent(new Event('pagehide'))
    expect(getPendingSession()).toBeNull()
    await retryHandoff(hooks)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('staff_suspended stops the pipeline', async () => {
    const hooks = options()
    fetchMock.mockResolvedValueOnce(json({ error: 'account suspended', staff_suspended: true }, 403))
    await expect(finishSignIn(session, 'password', hooks)).rejects.toMatchObject({ ext: { staff_suspended: true } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(getPendingSession()).toBeNull()
    expect(hooks.go).not.toHaveBeenCalled()
  })
})

describe('MFA attempt', () => {
  it('mfa token older than 300 s is not submitted', async () => {
    const attempt = createMfaAttempt(Date.now() - 301_000)
    await expect(attempt('fixture-mfa', '123456')).resolves.toEqual({ reason: 'took_long' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sixth mfa submit is not sent after five 401s', async () => {
    fetchMock.mockImplementation(async () => json({ error: 'wrong code' }, 401))
    const attempt = createMfaAttempt(Date.now())
    for (let tries = 0; tries < 4; tries++) {
      await expect(attempt('fixture-mfa', '000000')).rejects.toMatchObject({ status: 401 })
    }
    await expect(attempt('fixture-mfa', '000000')).resolves.toEqual({ reason: 'too_many_codes' })
    await expect(attempt('fixture-mfa', '123456')).resolves.toEqual({ reason: 'too_many_codes' })
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })
})

it.each(['passkey', 'password'] as const)('remembers only a passkey sign-in by account id after %s', async method => {
  const key = 'muon.accounts.passkey.a'
  localStorage.removeItem(key)
  fetchMock.mockResolvedValueOnce(json({ account: { id: 'a' } }))
    .mockImplementation(async () => json({ code: 'fixture' }))
  await finishSignIn(session, method, options())
  expect(localStorage.getItem(key)).toBe(method === 'passkey' ? 'yes' : null)
  localStorage.removeItem(key)
})
