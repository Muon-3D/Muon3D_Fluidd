import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountApi } from '@/services/account/api'

describe('passkey rename', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  it('renames a passkey with the confirmation the console requires', async () => {
    const requests: Array<{ url: string, body: any }> = []
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      requests.push({ url: String(url), body: JSON.parse(options.body) })
      return new Response(JSON.stringify({ id: 'key1', name: 'New name' }))
    }))
    await accountApi.renamePasskey('key1', 'New name', { password: 'test password', code: '123456' })
    expect(requests[0].body).toEqual({ name: 'New name', password: 'test password', code: '123456' })
  })
})
