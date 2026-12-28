import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import type { InstanceConfig } from '@/store/config/types'
import { forgetAddresses, seenThere } from '@/services/control/connection-proof'

// KAN-9809: an address is never proof of which printer answers. Two Windows hotspots both hand out 192.168.137.x, so
// "Newt" at that address can be Smew. Whatever route opens a printer, the printer's own identity must be the one the
// person picked; a different one is stopped before its page is shown.
const init = vi.hoisted(() => ({ appInit: vi.fn() }))
vi.mock('@/init', () => init)
vi.mock('@/store', () => ({ default: { state: { config: { hostConfig: {} } } } }))
vi.mock('../api', () => ({ cloudApi: {} }))
vi.mock('../centralLogin', () => ({ sessionUnknown: () => false }))
vi.mock('../iroh', () => ({ managedEndpointFactory: vi.fn() }))
vi.mock('../state', () => ({
  cloudState: { account: null },
  printerName: vi.fn(),
  requestAccess: vi.fn(),
  setActiveCloudPrinter: vi.fn()
}))
vi.mock('@/services/managed-transport', () => ({ createPrinterTransportForSelection: vi.fn() }))
vi.mock('@/services/managed-session/httpTransportBinding', () => ({ bindHttpClientToPrinterTransport: vi.fn() }))

const check = await import('../identity-check')
const { activateLocalPrinter, activationState } = await import('../activate')
const { discoveryState } = await import('../discovery')
const { knownAddresses, rememberAddresses } = await import('../known-addresses')
const { allowPlain } = await import('../plain-choice')

const NEWT = '1b2c3d4e'.repeat(8)
const SMEW = '9f8e7d6c'.repeat(8)

describe('compareIdentity', () => {
  it('matches the printer asked for, ignoring case and spaces', () => {
    expect(check.compareIdentity({ endpoint_id: ` ${NEWT.toUpperCase()} ` }, [NEWT])).toEqual({ verdict: 'match' })
  })

  it('matches when any one of the ids asked for is the printer', () => {
    expect(check.compareIdentity({ endpoint_id: NEWT }, [SMEW, null, NEWT])).toEqual({ verdict: 'match' })
  })

  it('catches another printer, and says who answered', () => {
    expect(check.compareIdentity({ endpoint_id: SMEW, display: 'Smew 9f8e' }, [NEWT])).toEqual({
      verdict: 'mismatch', foundId: SMEW, foundName: 'Smew 9f8e'
    })
  })

  it('cannot tell when nothing is known of either side, and never calls that a mismatch', () => {
    expect(check.compareIdentity({ endpoint_id: SMEW }, [])).toEqual({ verdict: 'unknown' })
    expect(check.compareIdentity({ endpoint_id: SMEW }, [null, undefined, ' '])).toEqual({ verdict: 'unknown' })
    // A name with no id says who it is not, and never who it is.
    expect(check.compareIdentity({ name: 'Old firmware' }, [NEWT])).toEqual({ verdict: 'unknown', foundName: 'Old firmware' })
    expect(check.compareIdentity(null, [NEWT])).toEqual({ verdict: 'unknown' })
    expect(check.compareIdentity('nope', [NEWT])).toEqual({ verdict: 'unknown' })
  })
})

describe('mismatchLine', () => {
  it('says who answered when it has another name', () => {
    expect(check.mismatchLine('Newt EAD9', 'Smew 9F8E')).toBe(
      'This address now reaches a different printer. Smew 9F8E answered instead of Newt EAD9. Looking for Newt EAD9 on this network again.')
  })

  it('never names one printer twice when two carry the same name', () => {
    const line = check.mismatchLine('Boxwood 367a', 'boxwood  367A')
    expect(line).toBe('This address now reaches a different printer. Another printer also called Boxwood 367a answered instead of the one you picked. Looking for Boxwood 367a on this network again.')
    expect(line).not.toContain('answered instead of Boxwood 367a')
  })

  it('still reads when the printer gave no name', () => {
    expect(check.mismatchLine('Newt', null)).toBe('This address now reaches a different printer. Looking for Newt on this network again.')
  })
})

describe('verifyLocalIdentity', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  function answers (body: unknown, ok = true) {
    const fetch = vi.fn(async () => ({ ok, status: ok ? 200 : 404, json: async () => body }) as unknown as Response)
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  it('asks the printer at that address, with no credentials and no redirects', async () => {
    const fetch = answers({ result: { endpoint_id: NEWT } })
    expect(await check.verifyLocalIdentity('http://192.168.137.5', [NEWT])).toEqual({ verdict: 'match' })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://192.168.137.5/server/muon/identity')
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
  })

  it('reports a different printer at the address', async () => {
    answers({ result: { endpoint_id: SMEW, display: 'Smew 9f8e' } })
    expect(await check.verifyLocalIdentity('http://192.168.137.5', [NEWT])).toMatchObject({ verdict: 'mismatch', foundId: SMEW })
  })

  it('a refusal held to the printer\'s own id is that printer seen at the address, for its stop (KAN-13648)', async () => {
    const at = 'http://192.168.137.5'
    forgetAddresses()
    answers({ result: { endpoint_id: SMEW } })
    expect(await check.refusalIsIts(at, NEWT)).toBe(false)
    expect(seenThere(NEWT, at)).toBe(false)
    answers({ result: { endpoint_id: NEWT } })
    expect(await check.refusalIsIts(at, NEWT)).toBe(true)
    expect(seenThere(NEWT, at)).toBe(true)
  })

  it('is unknown, never a mismatch, when the printer does not answer the question', async () => {
    answers({}, false)
    expect(await check.verifyLocalIdentity('http://192.168.137.5', [NEWT])).toEqual({ verdict: 'unknown', cannot: true })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(await check.verifyLocalIdentity('http://192.168.137.5', [NEWT])).toEqual({ verdict: 'unknown' })
  })

  it('is unknown, never a mismatch, when the printer hangs: the read gives up', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    expect(await check.verifyLocalIdentity('http://192.168.137.5', [NEWT], 20)).toEqual({ verdict: 'unknown' })
  })

  it('does not ask at all when there is no id to hold the printer to', async () => {
    const fetch = answers({ result: { endpoint_id: SMEW } })
    expect(await check.verifyLocalIdentity('http://192.168.137.5', [undefined, ''])).toEqual({ verdict: 'unknown' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('activateLocalPrinter on a printer that is not the one asked for', () => {
  const newtAt = (host: string): InstanceConfig => ({
    name: 'Newt',
    apiUrl: `http://${host}`,
    socketUrl: `ws://${host}/websocket`,
    active: true,
    endpointId: NEWT
  })
  const socket = { close: vi.fn(), connect: vi.fn(), releaseTransportSocket: vi.fn() }

  /** `192.168.137.5` answers as Smew for identity, and answers the reachability check. */
  function addressBelongsTo (who: { endpoint_id: string, display: string }) {
    vi.stubGlobal('location', { protocol: 'https:', host: 'control.muon3d.com', hostname: 'control.muon3d.com' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).endsWith('/server/muon/identity')) return { ok: true, status: 200, json: async () => ({ result: who }) } as unknown as Response
      return { ok: false, status: 0, type: 'opaque' } as Response
    }))
  }

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    ;(Vue as any).$socket = socket
    activationState.error = null
    activationState.mismatch = null
    discoveryState.cloud = []
    // "Connect anyway" was pressed for it (KAN-13413): this is about who answers there.
    allowPlain(NEWT)
    allowPlain('host 192.168.137.5')
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('stops before Smew is loaded, says so, and forgets the address as Newt\'s', async () => {
    rememberAddresses(NEWT, ['192.168.137.5', '192.168.137.9'])
    addressBelongsTo({ endpoint_id: SMEW, display: 'Smew 9f8e' })
    const opened = await activateLocalPrinter(newtAt('192.168.137.5'), NEWT)
    expect(opened).toBe(false)
    expect(init.appInit).not.toHaveBeenCalled()
    expect(activationState.error).toMatch(/^This address now reaches a different printer\./)
    expect(activationState.error).toContain('Newt')
    expect(activationState.mismatch).toMatchObject({ wanted: NEWT, foundId: SMEW, host: '192.168.137.5' })
    // Cached addresses follow the printer, not the other way round: .5 is Smew's now, .9 is still Newt's to try.
    expect(knownAddresses(NEWT)).toEqual(['192.168.137.9'])
    expect(knownAddresses(SMEW)).toEqual(['192.168.137.5'])
  })

  it('opens it when the printer at the address is the one asked for', async () => {
    init.appInit.mockResolvedValue({ apiConfig: { apiUrl: 'http://192.168.137.5', socketUrl: 'ws://192.168.137.5/websocket' }, apiConnected: true, apiAuthenticated: true })
    addressBelongsTo({ endpoint_id: NEWT, display: 'Newt 1b2c' })
    forgetAddresses()
    expect(await activateLocalPrinter(newtAt('192.168.137.5'), NEWT)).toBe(true)
    expect(activationState.mismatch).toBeNull()
    // It has named itself there, for where its stop may go.
    expect(seenThere(NEWT, 'http://192.168.137.5')).toBe(true)
  })

  it('holds a printer to the id the caller names even when the saved entry has none', async () => {
    addressBelongsTo({ endpoint_id: SMEW, display: 'Smew 9f8e' })
    const saved = newtAt('192.168.137.5')
    delete saved.endpointId
    expect(await activateLocalPrinter(saved, NEWT)).toBe(false)
    expect(init.appInit).not.toHaveBeenCalled()
  })

  it('still opens an address-only printer it has no id for', async () => {
    init.appInit.mockResolvedValue({ apiConfig: { apiUrl: 'http://192.168.137.5', socketUrl: 'ws://192.168.137.5/websocket' }, apiConnected: true, apiAuthenticated: true })
    addressBelongsTo({ endpoint_id: SMEW, display: 'Smew 9f8e' })
    const bare = newtAt('192.168.137.5')
    delete bare.endpointId
    expect(await activateLocalPrinter(bare)).toBe(true)
  })
  // cos, 10 Dec: only a real mismatch stops an open. A printer image with no identity route (older Moonraker), one that
  // wants a login for it, or one that does not answer in time opens exactly as before.
  it.each([
    ['404, an image with no identity route', async () => ({ ok: false, status: 404, json: async () => ({}) }) as unknown as Response],
    ['an answer that is not JSON', async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json') } }) as unknown as Response],
    ['a network failure', async () => { throw new TypeError('Failed to fetch') }],
    ['an answer with no endpoint_id', async () => ({ ok: true, status: 200, json: async () => ({ result: { name: 'old', display: 'Old EAD9' } }) }) as unknown as Response]
  ])('still opens when the identity read is %s', async (_n, reply) => {
    init.appInit.mockResolvedValue({ apiConfig: { apiUrl: 'http://192.168.137.5', socketUrl: 'ws://192.168.137.5/websocket' }, apiConnected: true, apiAuthenticated: true })
    vi.stubGlobal('location', { protocol: 'https:', host: 'control.muon3d.com', hostname: 'control.muon3d.com' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).endsWith('/server/muon/identity') ? reply() : ({ ok: false, status: 0, type: 'opaque' }) as Response)))
    expect(await activateLocalPrinter(newtAt('192.168.137.5'), NEWT)).toBe(true)
    expect(activationState.mismatch).toBeNull()
    expect(activationState.error).toBeNull()
    expect(init.appInit).toHaveBeenCalled()
  })

  // KAN-12442: at a secure name the certificate says who answers, so a 401 is that printer wanting its login. At a plain
  // address any device can answer it, and it is not taken for this printer's word.
  it.each([401, 403])('a %i to the identity read: still opens at a secure name, never at a plain address', async status => {
    init.appInit.mockResolvedValue({ apiConfig: { apiUrl: '', socketUrl: '' }, apiConnected: true, apiAuthenticated: false })
    vi.stubGlobal('location', new URL('https://control.muon3d.com/'))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).endsWith('/server/muon/identity') ? { ok: false, status, json: async () => ({}) } : { ok: false, status: 0, type: 'opaque' }) as unknown as Response))
    const name = 'abcdefghijklmnopqrst.muonlan.net'
    expect(await activateLocalPrinter({ ...newtAt('x'), apiUrl: `https://${name}`, socketUrl: `wss://${name}/websocket` }, NEWT)).toBe(true)
    init.appInit.mockClear()
    expect(await activateLocalPrinter(newtAt('192.168.137.5'), NEWT)).toBe(false)
    expect(init.appInit).not.toHaveBeenCalled()
    expect(activationState.error).toContain("won't say it is Newt")
  })

  it('reads the identity without credentials, so an Open or guest printer never asks for a sign-in', async () => {
    init.appInit.mockResolvedValue({ apiConfig: { apiUrl: 'http://192.168.137.5', socketUrl: 'ws://192.168.137.5/websocket' }, apiConnected: true, apiAuthenticated: true })
    vi.stubGlobal('location', { protocol: 'https:', host: 'control.muon3d.com', hostname: 'control.muon3d.com' })
    const fetch = vi.fn(async (url: string) => (String(url).endsWith('/server/muon/identity')
      ? { ok: true, status: 200, json: async () => ({ result: { endpoint_id: NEWT } }) } as unknown as Response
      : { ok: false, status: 0, type: 'opaque' } as Response))
    vi.stubGlobal('fetch', fetch)
    await activateLocalPrinter(newtAt('192.168.137.5'), NEWT)
    const call = fetch.mock.calls.find(c => String(c[0]).endsWith('/server/muon/identity')) as unknown as [string, RequestInit]
    expect(call[1]).toMatchObject({ credentials: 'omit', redirect: 'error' })
    expect(call[1].headers).toBeUndefined()
  })
})
