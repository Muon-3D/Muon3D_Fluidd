import { afterEach, describe, expect, it, vi } from 'vitest'
import { getProviders, orderProviders, startProvider } from '../providers'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('providers', () => {
  it('orders base then last used first', async () => {
    const list = [
      { id: 'apple', enabled: true },
      { id: 'microsoft', enabled: false, last_used: true },
      { id: 'password', enabled: true },
      { id: 'github', enabled: true },
      { id: 'google', enabled: true }
    ]
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ providers: list })))
    vi.stubGlobal('fetch', fetch)
    expect(await getProviders()).toEqual(list)
    expect(fetch).toHaveBeenCalledWith('/v1/auth/providers', expect.objectContaining({ method: 'GET' }))
    expect(orderProviders(list).map(provider => provider.id)).toEqual(['google', 'github', 'microsoft', 'apple'])
    const withLastUsed = list.map(provider => ({ ...provider, last_used: provider.id === 'github' }))
    expect(orderProviders(withLastUsed).map(provider => provider.id)).toEqual(['github', 'google', 'microsoft', 'apple'])
  })

  it('startProvider builds the start URL with intent, return and login_hint', () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    startProvider('github', 'signin', { returnTo: '/authorize?client_id=fluidd&state=demo', loginHint: 'first+last@example.com' })
    expect(assign).toHaveBeenCalledWith('/oauth/github/start?intent=signin&return=%2Fauthorize%3Fclient_id%3Dfluidd%26state%3Ddemo&login_hint=first%2Blast%40example.com')
    startProvider('apple', 'signup')
    expect(assign).toHaveBeenLastCalledWith('/oauth/apple/start?intent=signup')
  })
})
