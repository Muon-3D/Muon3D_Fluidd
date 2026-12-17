import { afterEach, describe, expect, it, vi } from 'vitest'
import { CONTROL_URL } from '../links'
import { controlOrigin } from '../control-origin'
import { redirectToSignIn } from '../account-api'

describe('controlOrigin (KAN-9488)', () => {
  afterEach(() => { vi.unstubAllEnvs() })

  it('is production Control on the production accounts host and on any unknown host', () => {
    expect(controlOrigin({ origin: 'https://accounts.muon3d.com', hostname: 'accounts.muon3d.com' })).toBe(CONTROL_URL)
    expect(controlOrigin({ origin: 'https://example.org', hostname: 'example.org' })).toBe(CONTROL_URL)
  })

  it('stays on its own origin on a local or e2e host', () => {
    expect(controlOrigin({ origin: 'http://localhost:8893', hostname: 'localhost' })).toBe('http://localhost:8893')
    expect(controlOrigin({ origin: 'http://127.0.0.1:8893', hostname: '127.0.0.1' })).toBe('http://127.0.0.1:8893')
    expect(controlOrigin({ origin: 'http://accounts.test', hostname: 'accounts.test' })).toBe('http://accounts.test')
  })

  it('uses the Control a staging build names', () => {
    vi.stubEnv('VITE_CONTROL_URL', 'https://control-staging.example/')
    expect(controlOrigin({ origin: 'https://accounts-staging.example', hostname: 'accounts-staging.example' })).toBe('https://control-staging.example')
  })
})

vi.mock('../oauth', () => ({ beginAuthorize: vi.fn().mockRejectedValue(new Error('unavailable')) }))

describe('redirectToSignIn', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('sends a signed-out visitor to sign-in with this page, query and hash as the return', async () => {
    vi.stubGlobal('location', { pathname: '/account/privacy', search: '?export=t1', hash: '#delete' })
    const go = vi.fn()
    redirectToSignIn(go)
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith(`/signin?client=accounts&return=${encodeURIComponent('/account/privacy?export=t1#delete')}`))
  })
})
