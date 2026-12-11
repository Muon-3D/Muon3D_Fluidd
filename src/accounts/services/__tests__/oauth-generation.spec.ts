import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokensNow } from '@/accounts/services/api'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('account token acquisition across a clear', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const silentReturn = (input: string) => {
    const state = new URL(input, location.origin).searchParams.get('state')
    return { ok: true, redirected: true, url: `${location.origin}/auth/callback?code=c&state=${state}&iss=https://control.muon3d.com`, body: null }
  }

  it('does not start silent authorization when another tab clears during refresh', async () => {
    // Each module instance has its own in-tab generation and shares localStorage.
    const tabB = await import('@/accounts/services/oauth')
    localStorage.setItem('muon.accounts.refresh', 'r1')
    let finishRefresh!: (response: Response) => void
    const refreshResponse = new Promise<Response>(resolve => { finishRefresh = resolve })
    fetchMock
      .mockReturnValueOnce(refreshResponse)
      .mockImplementationOnce(silentReturn)
      .mockResolvedValueOnce(json(200, { access_token: 'silent-access', refresh_token: 'silent-refresh' }))

    const call = vi.fn()
    const result = tabB.withAccountToken(call).catch(error => error)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('grant_type=refresh_token')
    clearTokensNow()
    finishRefresh(json(200, { access_token: 'renewed-access', refresh_token: 'renewed-refresh' }))

    expect(await result).toMatchObject({ status: 401, code: 'login_required' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(call).not.toHaveBeenCalled()
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
  })

  it('falls back from a refused refresh to silent authorization without a sign-out mark', async () => {
    localStorage.setItem('muon.accounts.refresh', 'r1')
    const tab = await import('@/accounts/services/oauth')
    const call = vi.fn()
    fetchMock
      .mockResolvedValueOnce(json(400, { error: 'invalid_grant' }))
      .mockImplementationOnce(silentReturn)
      .mockResolvedValueOnce(json(200, { access_token: 'silent-access', refresh_token: 'silent-refresh' }))

    await tab.withAccountToken(call)

    expect(String(fetchMock.mock.calls[0][1].body)).toContain('grant_type=refresh_token')
    expect(String(fetchMock.mock.calls[1][0])).toContain('prompt=none')
    expect(String(fetchMock.mock.calls[2][1].body)).toContain('grant_type=authorization_code')
    expect(call).toHaveBeenCalledWith('silent-access')
    expect(localStorage.getItem('muon.accounts.token')).toBe('silent-access')
    expect(localStorage.getItem('muon.accounts.refresh')).toBe('silent-refresh')
    expect(localStorage.getItem('muon.accounts.cleared')).toBeNull()
  })
})
