import { describe, expect, it, vi } from 'vitest'
import { bluetoothPrinterFor, hostedPage, lanCandidates, readIdentity, resolveSetupRoute, sameSuffix, setupClientFor, suffixOf, type RouteSources } from '../route'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'

const answer = (suffix: string | null) => ({ ok: suffix !== null, json: async () => ({ result: { suffix } }) }) as unknown as Response
const cloud = (name: string, over: Record<string, unknown> = {}) => ({ printerId: 'p1', name, model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName: null, ...over })
const bt = (localName: string, held = false) => ({ deviceId: 'd1', device: {}, localName, display: '', endpointId: null, held, advert: null, heardAt: 0 }) as unknown as NearbyPrinter

/** Sources with nothing to find; a test fills in what it needs. */
const sources = (over: RouteSources = {}): RouteSources => ({
  cloud: () => [], found: () => [], bluetooth: () => [], bluetoothSupported: () => false, refresh: async () => undefined, hosted: () => true, ...over
})

describe('names and suffixes', () => {
  it('takes the 4-hex suffix a printer name ends in', () => {
    expect(suffixOf('Boxwood · 367A')).toBe('367a')
    expect(suffixOf('walnut-8987')).toBe('8987')
    expect(suffixOf('muon-boxwood-367a.local')).toBe('367a')
    expect(suffixOf('Boxwood')).toBe('')
    expect(suffixOf(null)).toBe('')
  })

  it('compares suffixes case-insensitively and never matches an unknown one', () => {
    expect(sameSuffix('367a', '367A')).toBe(true)
    expect(sameSuffix('', '')).toBe(false)
  })

  it('the consoles are hosted pages, a printer-served page is not', () => {
    expect(hostedPage('https://app.muon3d.com')).toBe(true)
    expect(hostedPage('https://control.muon3d.com')).toBe(true)
    expect(hostedPage('http://boxwood.local')).toBe(false)
    expect(hostedPage('http://10.42.0.1')).toBe(false)
  })
})

describe('readIdentity', () => {
  it('reads the suffix from the given origin, wrapped or bare', async () => {
    const fetchImpl = vi.fn<[string], Promise<Response>>(async () => answer('8987'))
    expect(await readIdentity('https://x.muonlan.net', { fetchImpl })).toBe('8987')
    expect(fetchImpl.mock.calls[0][0]).toBe('https://x.muonlan.net/server/muon/identity')
    expect(await readIdentity('', { fetchImpl: async () => ({ ok: true, json: async () => ({ suffix: '8987' }) }) as unknown as Response })).toBe('8987')
  })

  it.each([
    ['an error status', async () => answer(null)],
    ['a bad suffix', async () => answer('zzzz')],
    ['a network error', async () => { throw new TypeError('Failed to fetch') }]
  ])('%s reads as unknown', async (_n, fetchImpl) => {
    expect(await readIdentity('', { fetchImpl })).toBe('')
  })

  it('is aborted by the caller and by its own timeout', async () => {
    let seen: AbortSignal | undefined
    const fetchImpl = (_u: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      seen = init?.signal as AbortSignal
      seen.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })
    const caller = new AbortController()
    const reading = readIdentity('', { fetchImpl, signal: caller.signal })
    caller.abort()
    expect(await reading).toBe('')
    expect(seen?.aborted).toBe(true)
    expect(await readIdentity('', { fetchImpl, timeoutMs: 5 })).toBe('')
  })
})

describe('where set-up reaches the printer', () => {
  it('printer-served: the page\'s own origin, with whatever suffix it says', async () => {
    const fetchImpl = vi.fn<[string], Promise<Response>>(async () => answer('8987'))
    expect(await resolveSetupRoute('8987', undefined, sources({ hosted: () => false, fetchImpl }))).toEqual({ kind: 'origin', suffix: '8987' })
    expect(fetchImpl.mock.calls[0][0]).toBe('/server/muon/identity')
  })

  it('printer-served and silent: origin with an unknown suffix (set-up allowed)', async () => {
    expect(await resolveSetupRoute('8987', undefined, sources({ hosted: () => false, fetchImpl: async () => { throw new TypeError('x') } }))).toEqual({ kind: 'origin', suffix: '' })
  })

  it('hosted: lists LAN candidates by the suffix, secure name first, never the hotspot', () => {
    const s = sources({
      cloud: () => [cloud('Boxwood · 367A', { secureName: 'abcdefghijklmnopqrst.muonlan.net', localAddrs: ['10.42.0.1', '192.168.1.20'] }), cloud('Walnut · 8987')] as never,
      found: () => [{ host: '192.168.1.20', apiUrl: 'http://192.168.1.20', name: 'Boxwood · 367A' }, { host: '10.42.0.1', apiUrl: 'http://10.42.0.1', name: 'Boxwood · 367A' }] as never
    })
    expect(lanCandidates('367A', s)).toEqual(['https://abcdefghijklmnopqrst.muonlan.net', 'http://192.168.1.20'])
  })

  it('hosted: goes to the printer\'s own page, at the address whose identity proves it is this printer', async () => {
    const both = { cloud: () => [cloud('Boxwood · 367A', { secureName: 'abcdefghijklmnopqrst.muonlan.net' })] as never }
    const fetchImpl = vi.fn(async (url: string) => answer(url ? '367a' : '8987'))
    expect(await resolveSetupRoute('367a', undefined, sources({ ...both, fetchImpl })))
      .toEqual({ kind: 'lan', origin: 'https://abcdefghijklmnopqrst.muonlan.net', suffix: '367a', page: 'http://192.168.1.20' })
    for (const [url] of fetchImpl.mock.calls) expect(url).toMatch(/^https?:\/\/[^/]+\/server\/muon\/identity$/)
    // The browser lets this page ask the name only: the name speaks for the address.
    const nameOnly = async (url: string) => { if (url.startsWith('http:')) throw new TypeError('blocked'); return answer('367a') }
    expect(await resolveSetupRoute('367a', undefined, sources({ ...both, fetchImpl: nameOnly }))).toMatchObject({ kind: 'lan', page: 'http://192.168.1.20' })
    // Another printer answers at the address: that is not its page.
    const moved = async (url: string) => answer(url.startsWith('https://') ? '367a' : '8987')
    expect(await resolveSetupRoute('367a', undefined, sources({ ...both, fetchImpl: moved }))).toEqual({ kind: 'none' })
  })

  it('hosted: Bluetooth goes first when the printer is heard, its own page before the browser\'s chooser', async () => {
    vi.stubGlobal('location', new URL('https://control.muon3d.com/'))
    const plain = { cloud: () => [cloud('Boxwood · 367A')], fetchImpl: async () => answer('367a') }
    expect(await resolveSetupRoute('367a', undefined, sources({ ...plain, bluetooth: () => [bt('Muon-Boxwood-367a')] }))).toMatchObject({ kind: 'bluetooth' })
    expect(await resolveSetupRoute('367a', undefined, sources({ ...plain, bluetoothSupported: () => true }))).toMatchObject({ kind: 'lan', page: 'http://192.168.1.20' })
    expect(await resolveSetupRoute('367a', undefined, sources(plain))).toMatchObject({ kind: 'lan', page: 'http://192.168.1.20' })
    vi.unstubAllGlobals()
  })

  it('on another printer\'s page: finds the new one, and says it is another one only when it does not', async () => {
    const here = { hosted: () => false }
    const fetchImpl = async (url: string) => answer(url.startsWith('http://192.168.1.20') ? '367a' : '8987')
    expect(await resolveSetupRoute('367a', undefined, sources({ ...here, cloud: () => [cloud('Boxwood · 367A')], fetchImpl }))).toMatchObject({ kind: 'lan', page: 'http://192.168.1.20' })
    expect(await resolveSetupRoute('367a', undefined, sources({ ...here, fetchImpl }))).toEqual({ kind: 'origin', suffix: '8987' })
  })

  it('hosted: a LAN printer that answers as another printer is not used', async () => {
    const route = await resolveSetupRoute('367a', undefined, sources({
      cloud: () => [cloud('Boxwood · 367A')] as never,
      fetchImpl: async () => answer('8987')
    }))
    expect(route).toEqual({ kind: 'none' })
  })

  it('hosted: no LAN, a printer already heard over Bluetooth is used', async () => {
    const heard = bt('walnut-8987', true)
    expect(await resolveSetupRoute('8987', undefined, sources({ bluetooth: () => [bt('boxwood-367a'), heard], bluetoothSupported: () => true }))).toEqual({ kind: 'bluetooth', printer: heard })
  })

  it('hosted: no LAN, none heard, Bluetooth possible: ask the chooser when started', async () => {
    expect(await resolveSetupRoute('8987', undefined, sources({ bluetoothSupported: () => true }))).toEqual({ kind: 'bluetooth', printer: null })
  })

  it('hosted: nothing reaches it, and no Bluetooth: none (never the relay)', async () => {
    expect(await resolveSetupRoute('8987', undefined, sources())).toEqual({ kind: 'none' })
  })

  it('hosted: a failing nearby list does not stop the Bluetooth way', async () => {
    const route = await resolveSetupRoute('8987', undefined, sources({ refresh: async () => { throw new Error('console down') }, bluetoothSupported: () => true }))
    expect(route).toEqual({ kind: 'bluetooth', printer: null })
  })

  it('finds a Bluetooth sighting by its advertised name', () => {
    expect(bluetoothPrinterFor('8987', sources({ bluetooth: () => [bt('walnut-8987')] }))?.localName).toBe('walnut-8987')
    expect(bluetoothPrinterFor('1111', sources({ bluetooth: () => [bt('walnut-8987')] }))).toBeNull()
  })
})

describe('the set-up client for a route', () => {
  it('the page\'s own client for the page\'s own origin; one per LAN origin otherwise', () => {
    const own = setupClientFor({ kind: 'origin', suffix: '' })
    expect(setupClientFor(null)).toBe(own)
    const a = setupClientFor({ kind: 'lan', origin: 'https://a.muonlan.net', suffix: '8987', page: '' })
    expect(a).not.toBe(own)
    expect(setupClientFor({ kind: 'lan', origin: 'https://a.muonlan.net', suffix: '8987', page: '' })).toBe(a)
    expect(setupClientFor({ kind: 'lan', origin: 'https://b.muonlan.net', suffix: '8987', page: '' })).not.toBe(a)
  })

  it('a LAN client sends every request to the LAN origin, not the page', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { seen.push(String(url)); return { ok: true, status: 200, json: async () => ({ result: {} }) } as unknown as Response }))
    try {
      const client = setupClientFor({ kind: 'lan', origin: 'https://c.muonlan.net', suffix: '8987', page: '' })
      await client.get()
      expect(seen.length).toBeGreaterThan(0)
      for (const url of seen) expect(url.startsWith('https://c.muonlan.net/')).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
