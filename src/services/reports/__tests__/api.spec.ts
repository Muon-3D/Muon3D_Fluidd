import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isUploadPath, putBundle } from '../api'

vi.mock('@/services/flags', () => ({ cloudFeatureEnabled: () => true }))

describe('bundle upload address', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    localStorage.setItem('muon.cloud.url', 'https://console.test')
    fetchMock = vi.fn<unknown[], unknown>(() => Promise.resolve(new Response(null, { status: 204 })))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('accepts only a path under /v1/', () => {
    expect(isUploadPath('/v1/reports/R-1/bundle')).toBe(true)
    for (const bad of ['https://evil.test/v1/x', '//evil.test/v1/x', '/v2/x', 'v1/x', '/v1/../x', '/v1//x', '', undefined]) {
      expect(isUploadPath(bad)).toBe(false)
    }
  })

  it('PUTs to the console for a good address and refuses a foreign one without sending the token', async () => {
    expect(await putBundle({ url: '/v1/reports/R-1/bundle', token: 't' }, new Uint8Array(1))).toBe(true)
    expect(fetchMock.mock.calls[0][0]).toBe('https://console.test/v1/reports/R-1/bundle')
    fetchMock.mockClear()
    expect(await putBundle({ url: 'https://evil.test/x', token: 't' }, new Uint8Array(1))).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
