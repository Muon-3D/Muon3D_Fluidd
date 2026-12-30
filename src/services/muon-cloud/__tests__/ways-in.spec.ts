/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: which hosts are worth asking for a printer, and settling on the one that is it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { plainWays, rememberAddresses } from '../known-addresses'
import { firstMatch, mdnsHostFromName, otherWaysLine, waysIn, weakLine } from '../ways-in'

const FERRET = 'fe44'.repeat(16)
const isFerret = (i: unknown) => (i as { endpoint_id?: string } | null)?.endpoint_id === FERRET

beforeEach(() => localStorage.clear())

describe('the .local name a printer goes by', () => {
  it.each([
    ['Ferret · 80ED', 'muon-ferret-80ed.local'],
    ['Ferret 80ed', 'muon-ferret-80ed.local'],
    ['muon-ferret-80ed', 'muon-ferret-80ed.local'],
    ['Living Room', null],
    ['Ferret', null],
    ['', null],
    [undefined, null]
  ])('%s is %s', (name, host) => expect(mdnsHostFromName(name)).toBe(host))
})

describe('the hosts asked', () => {
  it('private addresses and one printer\'s own .local name, once each; nothing public, shared or the hotspot', () => {
    expect(waysIn({
      names: ['Ferret · 80ED', 'Living Room'],
      hosts: ['192.168.2.3', 'MUON-FERRET-80ED.local.', '192.168.137.177', '192.168.2.3', '8.8.8.8', 'evil.example.com', 'muon3d.local', '10.42.0.1', 'a.b.local', null, 7]
    })).toEqual(['muon-ferret-80ed.local', '192.168.2.3', '192.168.137.177'])
    expect(plainWays({ id: null, saved: [{ apiUrl: 'http://[fd00::1]' }] })).toEqual(['fd00::1'])
  })

  it('the laptop\'s record: a stale address and no .local name still gives the name, and where the service lists it', () => {
    expect(plainWays({
      id: FERRET,
      saved: [{ apiUrl: 'http://192.168.2.3', name: 'Ferret · 80ED' }],
      beside: { name: 'Ferret · 80ED', localAddrs: ['10.42.0.1', '192.168.137.177'] }
    })).toEqual(['muon-ferret-80ed.local', '192.168.137.177', '192.168.2.3'])
  })

  it('a renamed printer keeps the .local name saved with it, and the addresses it was seen at', () => {
    rememberAddresses(FERRET, ['192.168.7.7'])
    expect(plainWays({ id: FERRET, saved: [{ apiUrl: 'http://192.168.2.3', name: 'Living Room', mdnsHost: 'muon-ferret-80ed.local' }] }))
      .toEqual(['muon-ferret-80ed.local', '192.168.2.3', '192.168.7.7'])
  })
})

describe('the first that is it', () => {
  it('does not wait for a silent address, and abandons it', async () => {
    const stopped = vi.fn()
    const { found } = await firstMatch(['192.168.2.3', '192.168.137.177'], (host, signal) => host === '192.168.137.177'
      ? Promise.resolve({ endpoint_id: FERRET })
      : new Promise((_resolve, reject) => { signal.addEventListener('abort', () => { stopped(); reject(new Error('stopped')) }) }), isFerret)
    expect(found?.host).toBe('192.168.137.177')
    expect(stopped).toHaveBeenCalledOnce()
  })

  it('another printer answering first, at the old address, is not taken for it', async () => {
    const { found, others } = await firstMatch(['192.168.2.3', 'muon-ferret-80ed.local'], async host => {
      if (host === '192.168.2.3') return { endpoint_id: 'other' }
      await new Promise(resolve => setTimeout(resolve, 5))
      return { endpoint_id: FERRET }
    }, isFerret)
    expect(found?.host).toBe('muon-ferret-80ed.local')
    expect(others.map(o => o.host)).toEqual(['192.168.2.3'])
  })

  it('nothing found once all have answered or failed, and at once with nowhere to ask', async () => {
    expect(await firstMatch(['a', 'b'], async host => { if (host === 'a') throw new Error('no'); return { endpoint_id: 'other' } }, isFerret))
      .toEqual({ found: null, others: [{ host: 'b', identity: { endpoint_id: 'other' } }] })
    expect(await firstMatch([], vi.fn(), isFerret)).toEqual({ found: null, others: [] })
  })
})

/** KAN-14059: what else reaches a printer, in the words that fit the browser and whether the account holds it. */
describe('the other ways, by browser (KAN-14059)', () => {
  const COMPUTER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  const on = (ua: string) => vi.stubGlobal('navigator', { userAgent: ua })
  // Each test stubs the browser it is about; the last one is taken off again.

  it('in Chrome on a computer: whether it is on and on this network, never a way to Chrome on a computer', () => {
    on(COMPUTER)
    expect(otherWaysLine(false)).toBe("Check that it's on and on the same network as this device, then try again. You can also link it to your Muon3D account or use the Muon3D app.")
  })

  it('on an iPhone: the account, the app, or Chrome on a computer', () => {
    on(IPHONE)
    expect(otherWaysLine(false)).toBe('Link it to your Muon3D account, use the Muon3D app, or open this page in Chrome on a computer.')
  })

  it('for a printer the account holds: never to link it', () => {
    on(COMPUTER)
    expect(otherWaysLine(true)).toBe("Check that it's on and on the same network as this device, then try again. You can also use the Muon3D app.")
    on(IPHONE)
    expect(otherWaysLine(true)).toBe('Use the Muon3D app, or open this page in Chrome on a computer.')
    vi.unstubAllGlobals()
  })

  it('for a printer with no Muon3D identity: neither the account nor the app can take it', () => {
    on(IPHONE)
    expect(otherWaysLine(null)).toBe("Check that it's on and on the same network as this device, and that its address is right.")
    vi.unstubAllGlobals()
  })

  it('in a page the printer serves itself: nobody is sent to Chrome', () => {
    on(IPHONE)
    vi.stubGlobal('location', { protocol: 'http:', hostname: '192.168.1.20' })
    expect(otherWaysLine(false)).not.toContain('Chrome')
    vi.unstubAllGlobals()
  })

  it('a printer that only answers late is said to be slow, or kept apart by the network', () => {
    expect(weakLine('Ferret')).toContain('answers slowly, or this network keeps devices apart')
  })
})

// KAN-14831: timeouts do not locate the printer.
it('KAN-14831: a late reply never proves this network', () => {
  expect(weakLine('M1')).not.toContain('is on this network')
})

// KAN-14831: common sharing ranges give a hint only, never a diagnosis or a displayed address.
it('KAN-14831: the four sharing ranges are distinct from a normal LAN or malformed input', async () => {
  const { hotspotPossible } = await import('../listing')
  const v4 = (...prefix: number[]) => [...prefix, 7].join('.')
  for (const network of [137, 43, 2]) expect(hotspotPossible([v4(192, 168, network)])).toBe(true)
  expect(hotspotPossible([v4(172, 20, 10)])).toBe(true)
  expect(hotspotPossible([v4(192, 168, 20), v4(172, 20, 100), v4(192, 168, 2) + 'x'])).toBe(false)
})
