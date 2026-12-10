import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { putBundle, sendReport, uploadUrl } from '../api'
import { currentAccount } from '@/services/muon-cloud/account-events'

vi.mock('@/services/flags', () => ({ cloudFeatureEnabled: () => true }))
vi.mock('@/services/muon-cloud/account-events', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  currentAccount: vi.fn(() => ({ id: 'acct-a', signedIn: false }))
}))

describe('bundle upload address', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    localStorage.setItem('muon.cloud.url', 'https://console.test')
    fetchMock = vi.fn<unknown[], unknown>(() => Promise.resolve(new Response(null, { status: 204 })))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('accepts only a path under /v1/ on the console origin, after dot segments are resolved', () => {
    expect(uploadUrl('/v1/reports/R-1/bundle')).toBe('https://console.test/v1/reports/R-1/bundle')
    for (const bad of ['https://evil.test/v1/x', '//evil.test/v1/x', '/v2/x', 'v1/x', '/v1/../x', '/v1/%2e%2e/x', '/v1/%2E%2E/x', '/v1/.%2e/x', '/v1/x y', String.raw`/v1\x`, '', undefined]) {
      expect(uploadUrl(bad)).toBeNull()
    }
  })

  it('PUTs to the console for a good address and refuses a foreign one without sending the token', async () => {
    expect(await putBundle({ url: '/v1/reports/R-1/bundle', token: 't' }, new Uint8Array(1))).toBe(true)
    expect(fetchMock.mock.calls[0][0]).toBe('https://console.test/v1/reports/R-1/bundle')
    fetchMock.mockClear()
    expect(await putBundle({ url: 'https://evil.test/x', token: 't' }, new Uint8Array(1))).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('files the report as the sheet showed it: signed out means no account attached, whatever the state is now', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ number: 'R-1' }), { status: 201 }))
    const sent = await sendReport({ area: 'Menu', note: '', includeLogs: false, signedIn: false })
    expect(sent.number).toBe('R-1')
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(JSON.parse(String(init.body)).attach_account).toBe(false)
    expect((init.headers as Record<string, string>).authorization).toBeUndefined()
  })

  it('drops the account when another one is signed in by the time of sending', async () => {
    vi.mocked(currentAccount).mockReturnValue({ id: 'acct-b', signedIn: true } as never)
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ number: 'R-2' }), { status: 201 }))
    await sendReport({ area: 'Menu', note: '', includeLogs: false, signedIn: true, accountId: 'acct-a' })
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(JSON.parse(String(init.body)).attach_account).toBe(false)
    expect((init.headers as Record<string, string>).authorization).toBeUndefined()
  })
})
