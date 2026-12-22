/**
 * KAN-12442: the https page finds a saved printer that has only a plain address, wherever it is now, and reads it. The
 * record is the one from the laptop: Ferret at an address it no longer has, with an EndpointId and no .local name.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const instances = vi.hoisted(() => ({ list: [] as unknown[] }))
const nearby = vi.hoisted(() => ({ printers: [] as unknown[] }))
vi.mock('@/store', () => ({ default: { state: { config: { apiUrl: '' } }, getters: { get 'config/getInstances' () { return instances.list } } } }))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => nearby) } }))

const { discoveryState, lookForPrinters, refreshKnownPrinters } = await import('../discovery')
const { savedUpdates } = await import('../directory')
const { directHttp } = await import('../ways-in')
const { registerAccountHolds } = await import('../endpoint-hooks')

let round = 0
let id = ''
const ferret = () => ({ name: 'Ferret · 80ED', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: id })
const listed = (o = {}) => ({ printer_id: id, name: 'Ferret · 80ED', model: 'M1', linked: false, access: 'open', local_addrs: ['192.168.137.177'], ...o })

let permission = 'granted'
/** Who answers at each host. */
let network: Record<string, string> = {}
let asked: string[] = []

beforeEach(() => {
  // Its own id each time: a printer found nowhere is not looked for everywhere again for a minute.
  id = String(++round).padStart(4, '0').repeat(16)
  vi.stubGlobal('location', { ...window.location, protocol: 'https:', hostname: 'control.muon3d.com', host: 'control.muon3d.com' })
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36', permissions: { query: async () => ({ state: permission }) } })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  localStorage.clear()
  directHttp.fromHttps = true
  permission = 'granted'
  network = { '192.168.137.177': id, 'muon-ferret-80ed.local': id }
  asked = []
  instances.list = [ferret()]
  nearby.printers = [listed()]
  discoveryState.found.splice(0)
  discoveryState.cloud = []
  discoveryState.cloudChecked = false
  for (const k of Object.keys(discoveryState.unread)) delete discoveryState.unread[k]
  vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
    const url = new URL(String(input))
    asked.push(`${url.host}${url.pathname}`)
    const who = network[url.hostname]
    if (!who) throw new TypeError('Failed to fetch')
    const body = url.pathname === '/server/muon/identity'
      ? { endpoint_id: who, name: 'Ferret', display: 'Ferret · 80ED', derived_name: 'ferret', suffix: '80ed' }
      : url.pathname === '/server/muon/link' ? { phase: 'unlinked' } : { status: { webhooks: { state: 'ready' }, print_stats: { state: 'standby' } } }
    return new Response(JSON.stringify({ result: body }), { status: 200 })
  }))
})
afterEach(() => { vi.unstubAllGlobals() })

describe('a saved printer with a stale plain address and no secure name', () => {
  it('is found where it is now, reads its state, and its entry follows it with the .local name', async () => {
    await lookForPrinters()
    expect(discoveryState.found).toHaveLength(1)
    expect(discoveryState.found[0]).toMatchObject({ endpointId: id, mdnsHost: 'muon-ferret-80ed.local', health: { state: 'ready' } })
    expect(savedUpdates(instances.list as never, discoveryState.found)[0].changes).toMatchObject({ mdnsHost: 'muon-ferret-80ed.local' })
    expect(discoveryState.unread).toEqual({})
  })

  it('answering at an address, its entry moves there', async () => {
    delete network['muon-ferret-80ed.local']
    await lookForPrinters()
    expect(savedUpdates(instances.list as never, discoveryState.found)[0].changes).toMatchObject({ apiUrl: 'http://192.168.137.177', mdnsHost: 'muon-ferret-80ed.local' })
  })

  it('is found by its .local name alone when the service does not list it', async () => {
    nearby.printers = []
    delete network['192.168.137.177']
    await lookForPrinters()
    expect(discoveryState.found[0]?.host).toBe('muon-ferret-80ed.local')
    // Its name is kept, so it is found the same way next time; the address moves when it is opened.
    expect(savedUpdates(instances.list as never, discoveryState.found)[0].changes).toEqual({ mdnsHost: 'muon-ferret-80ed.local' })
  })

  it('another printer at the old address is never read as this one', async () => {
    nearby.printers = []
    network = { '192.168.2.3': 'another' }
    await lookForPrinters()
    expect(discoveryState.found).toEqual([])
    expect(asked.filter(a => !a.endsWith('/server/muon/identity'))).toEqual([])
    expect(Object.keys(discoveryState.unread)).toEqual([id])
  })

  it('two printers saved at one address are two: the one found is read, the other is marked, and neither hides the other', async () => {
    const other = { ...ferret(), name: 'Cutter 1a2b', endpointId: `ff${id.slice(2)}` }
    instances.list = [ferret(), other]
    await lookForPrinters()
    expect(discoveryState.found.map(p => p.endpointId)).toEqual([id])
    expect(Object.keys(discoveryState.unread)).toEqual([other.endpointId])
  })

  it('a printer of the account is left to Muon3D', async () => {
    const stop = registerAccountHolds(async held => held === id)
    await lookForPrinters()
    stop()
    expect(asked).toEqual([])
  })

  it('one also saved at its secure name is left to that name', async () => {
    instances.list = [ferret(), { ...ferret(), apiUrl: 'https://zjojhyrfupejxhzzjsuw.muonlan.net', active: true }]
    await lookForPrinters()
    expect(asked).toEqual([])
  })

  it('one with a secure name beside this browser is left to that name: nothing is asked over http (KAN-9478)', async () => {
    nearby.printers = [listed({ secure_name: 'zjojhyrfupejxhzzjsuw.muonlan.net' })]
    await lookForPrinters()
    expect(asked).toEqual([])
  })

  it('nothing is asked before local network access is granted, and the page knows it was not', async () => {
    for (const state of ['prompt', 'denied']) {
      permission = state
      await lookForPrinters()
      expect(discoveryState.lanAccess).toBe(state)
    }
    expect(asked).toEqual([])
    expect(discoveryState.unread).toEqual({})
  })

  it('once found it is asked only where it is, and looked for again when it moves', async () => {
    await lookForPrinters()
    const at = discoveryState.found[0].host
    asked = []
    await refreshKnownPrinters()
    expect(new Set(asked.map(a => a.split('/')[0]))).toEqual(new Set([at]))
    network = { '192.168.50.5': id }
    discoveryState.cloud = [{ printerId: id, name: 'Ferret · 80ED', model: 'M1', linked: false, localAddrs: ['192.168.50.5'] }]
    await refreshKnownPrinters()
    expect(discoveryState.found.map(p => [p.host, p.aliases])).toEqual([['192.168.50.5', ['192.168.50.5']]])
  })

  it('off, it is not looked for everywhere on every round', async () => {
    network = {}
    await lookForPrinters()
    const first = asked.length
    expect(first).toBeGreaterThan(1)
    asked = []
    await refreshKnownPrinters()
    expect(asked).toEqual(['192.168.2.3/server/muon/identity'])
  })

  it('an entry that never kept an id waits for the person: there is nothing to hold an answer to', async () => {
    instances.list = [{ ...ferret(), endpointId: undefined }]
    await lookForPrinters()
    expect(asked).toEqual([])
  })
})
