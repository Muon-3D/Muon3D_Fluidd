// KAN-9628: lanFetch declares targetAddressSpace 'local' only for plain-http URLs on an https page.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lanFetch } from '../discovery'

vi.mock('@/store', () => ({ default: { state: {}, getters: {}, dispatch: vi.fn(), commit: vi.fn() } }))

function setup (protocol: 'https:' | 'http:') {
  vi.stubGlobal('location', { protocol, host: 'app.muon3d.com', hostname: 'app.muon3d.com' })
  const fetch = vi.fn(async () => new Response('{}'))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const initOf = (fetch: ReturnType<typeof setup>) =>
  (fetch.mock.calls[0] as unknown as [string, RequestInit & { targetAddressSpace?: string }])[1]

afterEach(() => { vi.unstubAllGlobals() })

describe('lanFetch', () => {
  it('declares an http LAN address local from an https page', async () => {
    const fetch = setup('https:')
    await lanFetch('http://192.168.1.180/server/info', { cache: 'no-store' })
    expect(initOf(fetch).targetAddressSpace).toBe('local')
    expect(initOf(fetch).cache).toBe('no-store')
  })

  it('adds nothing for a secure name, which may resolve to a global IPv6 address', async () => {
    const fetch = setup('https:')
    await lanFetch('https://abc.muonlan.net/server/info')
    expect(initOf(fetch)).not.toHaveProperty('targetAddressSpace')
  })

  it('adds nothing for a relative or unparsable URL', async () => {
    const fetch = setup('https:')
    await lanFetch('/server/info')
    await lanFetch('not a url')
    for (const call of fetch.mock.calls as unknown as [string, RequestInit][]) expect(call[1]).not.toHaveProperty('targetAddressSpace')
  })

  it('adds nothing on an http page', async () => {
    const fetch = setup('http:')
    await lanFetch('http://192.168.1.180/server/info')
    expect(initOf(fetch)).not.toHaveProperty('targetAddressSpace')
  })
})
