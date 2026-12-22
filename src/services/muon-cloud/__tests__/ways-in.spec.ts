/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: which hosts are worth asking for a printer, and settling on the one that is it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { plainWays, rememberAddresses } from '../known-addresses'
import { firstMatch, mdnsHostFromName, waysIn } from '../ways-in'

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
