/**
 * KAN-9445: on the https page, saved printers with an https (secure name) address get a light status read; saved
 * printers with an http address are never fetched from there. One read in flight per printer, none while hidden.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const instances = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('@/store', () => ({ default: { getters: { get 'config/getInstances' () { return instances.list } } } }))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

const { discoveryState, refreshKnownPrinters, lookForPrinters } = await import('../discovery')

const NEWT = { name: 'Newt', apiUrl: 'https://aaaaaaaaaaaaaaaaaaaa.muonlan.net', socketUrl: 'wss://aaaaaaaaaaaaaaaaaaaa.muonlan.net/websocket', active: false, endpointId: 'a1'.repeat(32) }
const WALNUT = { name: 'Walnut', apiUrl: 'http://muon-walnut-aaaa.local', socketUrl: 'ws://muon-walnut-aaaa.local/websocket', active: false }
const OPEN = { ...NEWT, name: 'Cutter', apiUrl: 'https://cccccccccccccccccccc.muonlan.net', endpointId: 'c3'.repeat(32), active: true }

const answer = (state: string) => new Response(JSON.stringify({ result: { status: { webhooks: { state: 'ready' }, print_stats: { state } } } }), { status: 200 })

let permission: string = 'granted'

function hidden (value: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
}

beforeEach(() => {
  vi.stubGlobal('location', { ...window.location, protocol: 'https:', hostname: 'control.muon3d.com' })
  discoveryState.found.splice(0)
  discoveryState.finishedAt = 0
  for (const k of Object.keys(discoveryState.unread)) delete discoveryState.unread[k]
  hidden('visible')
  permission = 'granted'
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: permission }) } })
})
afterEach(() => { vi.unstubAllGlobals(); hidden('visible') })

describe('saved printers on the https page (KAN-9445)', () => {
  it('reads a saved https entry, never an http one, and the printer open now keeps its socket', async () => {
    instances.list = [NEWT, WALNUT, OPEN]
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => { urls.push(String(url)); return answer('printing') }))
    await refreshKnownPrinters()
    expect(urls).toHaveLength(1)
    expect(urls[0]).toMatch(/^https:\/\/aaaaaaaaaaaaaaaaaaaa\.muonlan\.net\/printer\/objects\/query/)
    expect(urls.some(u => u.startsWith('http:'))).toBe(false)
    expect(discoveryState.found).toHaveLength(1)
    expect(discoveryState.found[0]).toMatchObject({ host: 'aaaaaaaaaaaaaaaaaaaa.muonlan.net', endpointId: NEWT.endpointId, health: { state: 'printing' } })
  })

  it('lookForPrinters reads them too, and an unreachable one leaves the list', async () => {
    instances.list = [NEWT]
    vi.stubGlobal('fetch', vi.fn(async () => answer('standby')))
    await lookForPrinters()
    expect(discoveryState.found[0].health?.state).toBe('ready')
    expect(discoveryState.unread).toEqual({})
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no') }))
    await refreshKnownPrinters()
    expect(discoveryState.found).toHaveLength(0)
    expect(Object.keys(discoveryState.unread)).toEqual(['aaaaaaaaaaaaaaaaaaaa.muonlan.net'])
    vi.stubGlobal('fetch', vi.fn(async () => answer('standby')))
    await refreshKnownPrinters()
    expect(discoveryState.unread).toEqual({})
    expect(discoveryState.found).toHaveLength(1)
  })

  it('every successful read refreshes the remembered last seen, and a failed read keeps the last good one (KAN-9644)', async () => {
    instances.list = [NEWT]
    const key = NEWT.endpointId
    const now = vi.spyOn(Date, 'now')
    vi.stubGlobal('fetch', vi.fn(async () => answer('standby')))
    now.mockReturnValue(1_700_000_000_000)
    await refreshKnownPrinters()
    expect(discoveryState.lastContact[key]).toBe(1_700_000_000_000)
    now.mockReturnValue(1_700_003_600_000)
    await refreshKnownPrinters()
    expect(discoveryState.found[0].health?.checkedAt).toBe(1_700_003_600_000)
    expect(discoveryState.lastContact[key]).toBe(1_700_003_600_000)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no') }))
    now.mockReturnValue(1_700_007_200_000)
    await refreshKnownPrinters()
    expect(discoveryState.found).toHaveLength(0)
    expect(discoveryState.lastContact[key]).toBe(1_700_003_600_000)
    now.mockRestore()
  })

  it('keeps one read in flight per printer', async () => {
    instances.list = [NEWT]
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const fetchMock = vi.fn(async () => { await gate; return answer('standby') })
    vi.stubGlobal('fetch', fetchMock)
    const first = refreshKnownPrinters()
    const second = refreshKnownPrinters()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    release()
    await Promise.all([first, second])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reads nothing while the tab is hidden', async () => {
    instances.list = [NEWT]
    const fetchMock = vi.fn(async () => answer('standby'))
    vi.stubGlobal('fetch', fetchMock)
    hidden('hidden')
    await refreshKnownPrinters()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads nothing unless local network access is already granted, so the list never raises the prompt', async () => {
    instances.list = [NEWT]
    const fetchMock = vi.fn(async () => answer('standby'))
    vi.stubGlobal('fetch', fetchMock)
    for (const state of ['prompt', 'denied']) {
      permission = state
      await refreshKnownPrinters()
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(discoveryState.unread).toEqual({})
    expect(discoveryState.found).toHaveLength(0)
  })

  it('a printer removed before the next round leaves no found record and no unread mark', async () => {
    instances.list = [NEWT]
    vi.stubGlobal('fetch', vi.fn(async () => answer('standby')))
    await refreshKnownPrinters()
    expect(discoveryState.found).toHaveLength(1)
    instances.list = []
    await refreshKnownPrinters()
    expect(discoveryState.found).toHaveLength(0)
    // Also its unread mark, when its last read failed.
    instances.list = [NEWT]
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no') }))
    await refreshKnownPrinters()
    expect(Object.keys(discoveryState.unread)).toHaveLength(1)
    instances.list = []
    await refreshKnownPrinters()
    expect(discoveryState.unread).toEqual({})
  })

  it('a printer removed while its read is out gets no record and no mark when the read lands', async () => {
    instances.list = [NEWT]
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    vi.stubGlobal('fetch', vi.fn(async () => { await gate; return answer('standby') }))
    const round = refreshKnownPrinters()
    await new Promise(resolve => setTimeout(resolve, 0))
    instances.list = []
    release()
    await round
    expect(discoveryState.found).toHaveLength(0)
    expect(discoveryState.unread).toEqual({})
    // The same when the read fails.
    instances.list = [NEWT]
    let fail!: () => void
    const failGate = new Promise<void>(resolve => { fail = resolve })
    vi.stubGlobal('fetch', vi.fn(async () => { await failGate; throw new TypeError('no') }))
    const second = refreshKnownPrinters()
    await new Promise(resolve => setTimeout(resolve, 0))
    instances.list = []
    fail()
    await second
    expect(discoveryState.unread).toEqual({})
  })

  it('never forgets a record another path added', async () => {
    instances.list = [WALNUT]
    discoveryState.found.push({ host: '10.0.0.9', apiUrl: 'http://10.0.0.9', name: 'Other', endpointId: null, link: { phase: 'unsupported' } })
    vi.stubGlobal('fetch', vi.fn(async () => answer('standby')))
    await refreshKnownPrinters()
    expect(discoveryState.found.map(p => p.host)).toEqual(['10.0.0.9'])
  })
})

// KAN-14835: unlinked printers have no account poll to consult after a LAN failure.
it('KAN-14835: loss keeps only the last explicit idle evidence for its printer', async () => {
  instances.list = [NEWT]
  for (const state of ['standby', 'printing', 'idle', 'paused', 'error', '']) {
    vi.stubGlobal('fetch', vi.fn(async () => answer(state)))
    await refreshKnownPrinters()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no') }))
    await refreshKnownPrinters()
    expect(discoveryState.found).toHaveLength(0)
    expect(discoveryState.lastJob[NEWT.endpointId].idle).toBe(['standby', 'idle'].includes(state))
  }
})
