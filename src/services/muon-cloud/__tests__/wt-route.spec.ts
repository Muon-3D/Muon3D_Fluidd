/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628: the nearby `wt` value, and when the WebTransport route is open to a page.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseWt, wtUrl, isPrivateIpv4 } from '../wt'
import { wtTargetFor, openOverWebTransport } from '../wt-route'
import { discoveryState, refreshCloudNearby } from '../discovery'
import { directAddressState } from '../direct-address-state'
import { cloudApi } from '../api'
import { activateWebTransportPrinter } from '../activate'

vi.mock('../activate', async (orig) => ({ ...(await orig<object>()), activateWebTransportPrinter: vi.fn() }))
const activate = vi.mocked(activateWebTransportPrinter)

const H1 = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG='
const H2 = 'ZYXWVUTSRQPONMLKJIHGFEDCBA9876543210+/zyxwv='
const good = { port: 7128, cert_hashes: [H1, H2] }

describe('parseWt', () => {
  it('reads a valid value', () => {
    expect(H1).toHaveLength(44)
    expect(parseWt(good)).toEqual(good)
  })
  it.each([
    ['null', null],
    ['not an object', 'x'],
    ['port 0', { ...good, port: 0 }],
    ['port 65536', { ...good, port: 65536 }],
    ['fractional port', { ...good, port: 7128.5 }],
    ['string port', { ...good, port: '7128' }],
    ['no hashes', { port: 7128, cert_hashes: [] }],
    ['five hashes', { port: 7128, cert_hashes: [H1, H1, H1, H1, H1] }],
    ['short hash', { port: 7128, cert_hashes: [H1.slice(0, 43)] }],
    ['not base64', { port: 7128, cert_hashes: ['!'.repeat(43) + '='] }],
    ['url-safe base64', { port: 7128, cert_hashes: ['-'.repeat(43) + '='] }],
    ['one bad among good', { port: 7128, cert_hashes: [H1, 'nope'] }],
    ['hashes not an array', { port: 7128, cert_hashes: H1 }]
  ])('ignores %s', (_why, value) => {
    expect(parseWt(value)).toBeNull()
  })
})

describe('addresses', () => {
  it('builds the session URL for a private IPv4 only', () => {
    expect(wtUrl('192.168.1.20', 7128)).toBe('https://192.168.1.20:7128/muon/wt/1')
    expect(wtUrl('8.8.8.8', 7128)).toBeNull()
    expect(wtUrl('192.168.1.20.evil.com', 7128)).toBeNull()
    expect(isPrivateIpv4('172.32.0.1')).toBe(false)
    expect(isPrivateIpv4('010.0.0.1')).toBe(false)
  })
})

describe('the nearby list', () => {
  beforeEach(() => { discoveryState.cloud = [] })
  it('keeps a valid wt and drops an invalid one', async () => {
    vi.spyOn(cloudApi, 'nearby').mockResolvedValue({
      printers: [
        { printer_id: 'a', name: 'A', model: 'M1', linked: false, local_addrs: ['192.168.1.20'], wt: good },
        { printer_id: 'b', name: 'B', model: 'M1', linked: false, local_addrs: ['192.168.1.21'], wt: { port: 0, cert_hashes: [H1] } },
        { printer_id: 'c', name: 'C', model: 'M1', linked: false, local_addrs: ['192.168.1.22'], wt: null },
        { printer_id: 'd', name: 'D', model: 'M1', linked: false, local_addrs: ['192.168.1.23'] }
      ]
    })
    await refreshCloudNearby()
    expect(discoveryState.cloud.map(p => p.wt)).toEqual([good, null, null, null])
  })
})

describe('wtTargetFor', () => {
  const nearby = (over: Record<string, unknown> = {}) => ({ printerId: 'p1', name: 'P', model: 'M1', linked: false, localAddrs: ['192.168.1.20'], wt: good, ...over }) as any
  const env = { https: true, hasWebTransport: true }

  it('is the printer\'s private addresses and its wt', () => {
    expect(wtTargetFor(nearby(), env)).toEqual({ addrs: ['192.168.1.20'], wt: good })
  })
  it('is skipped without WebTransport in the browser', () => {
    expect(wtTargetFor(nearby(), { ...env, hasWebTransport: false })).toBeNull()
  })
  it('is skipped on a page that is not https', () => {
    expect(wtTargetFor(nearby(), { ...env, https: false })).toBeNull()
  })
  it('is skipped with no wt, or no private address, or no entry', () => {
    expect(wtTargetFor(nearby({ wt: null }), env)).toBeNull()
    expect(wtTargetFor(nearby({ localAddrs: ['10.42.0.1', 'muon.local'] }), env)).toBeNull()
    expect(wtTargetFor(undefined, env)).toBeNull()
  })
})

describe('openOverWebTransport', () => {
  const target = { addrs: ['192.168.1.20'], wt: good }
  beforeEach(() => { activate.mockReset(); directAddressState.host = '192.168.1.20' })

  it('is false, and opens nothing, where the wasm client has no connectWebTransport yet', async () => {
    const dial = vi.fn()
    expect(await openOverWebTransport({ printerId: 'p1', label: 'P' }, target, { available: async () => false, dial })).toBe(false)
    expect(activate).not.toHaveBeenCalled()
  })

  it('opens it as a local printer, dialling the pinned address, and clears the by-address mark', async () => {
    const relay = { fetch: vi.fn(async () => new Response('{}')), openWebSocket: vi.fn(), close: vi.fn() }
    const dial = vi.fn(async () => relay)
    activate.mockImplementation(async (_o, connect) => { await connect(); return true })
    expect(await openOverWebTransport({ printerId: 'p1', label: 'P' }, target, { available: async () => true, dial: dial as any })).toBe(true)
    expect(activate).toHaveBeenCalledWith({ printerId: 'p1', label: 'P' }, expect.any(Function))
    expect(dial).toHaveBeenCalledWith('https://192.168.1.20:7128/muon/wt/1', good.cert_hashes, 'p1')
    expect(directAddressState.host).toBeNull()
  })

  it('is false when it does not open, leaving the by-address state to the next route', async () => {
    activate.mockResolvedValue(false)
    expect(await openOverWebTransport({ printerId: 'p1', label: 'P' }, target, { available: async () => true, dial: vi.fn() })).toBe(false)
    expect(directAddressState.host).toBe('192.168.1.20')
  })
})
