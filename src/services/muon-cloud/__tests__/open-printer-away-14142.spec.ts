/**
 * KAN-14142: while the open printer is away a search leaves strangers alone, but goes on asking for that printer: `found`
 * loses it when it is silent and has it again when it answers, at a new address too. The page goes by that
 * (BluetoothFallbackBanner).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const ID = 'ab'.repeat(32)
const NAME = 'muon-boxwood-367a.local'
const listedAt = (host: string, authKey = NAME) => ({ name: 'Boxwood', apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, authKey, active: false, discovered: true })
const store = vi.hoisted(() => ({
  list: [] as unknown[],
  hear: null as null | ((m: { type: string, payload: unknown }) => void),
  state: { config: { apiUrl: 'http://192.168.1.20', lanInstances: [] as unknown[] }, socket: { open: false } },
  saved: [] as Array<Record<string, unknown>>
}))
vi.mock('@/store', () => ({
  default: {
    state: store.state,
    getters: {
      get 'config/getInstances' () { return [...store.saved, ...store.state.config.lanInstances] },
      get 'config/getCurrentInstance' () { return store.saved[0] }
    },
    subscribe: (hear: (m: { type: string, payload: unknown }) => void) => { store.hear = hear },
    dispatch: async () => { store.state.config.lanInstances = store.list; return true }
  }
}))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

const { discoverPrinters, discoveryState } = await import('../discovery')
const { noteStopPressed } = await import('@/services/print-start/interrupt')
const { noteOpenStarted } = await import('@/services/printer-pages/generation')
/** Who answers where; everybody else is silent. */
let there: Record<string, { name: string, id: string }>
let asked: string[]
let atOnce: number
let most: number
let hour = Date.now()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(hour += 3_600_000)
  localStorage.clear()
  there = {}
  asked = []
  atOnce = most = 0
  store.list = []
  store.state.config.lanInstances = []
  store.saved = [{ name: 'Boxwood', apiUrl: 'http://192.168.1.20', endpointId: ID, mdnsHost: NAME, active: true }]
  // Seen a moment before it went.
  Object.assign(discoveryState, {
    finishedAt: Date.now() - 5_000,
    startedAt: Date.now() - 9_000,
    waiting: false,
    found: [{ host: '192.168.1.20', aliases: ['192.168.1.20'], apiUrl: 'http://192.168.1.20', name: 'Boxwood', endpointId: ID, mdnsHost: NAME, link: { phase: 'unlinked' }, health: { state: 'ready', checkedAt: Date.now() - 3_000 } }]
  })
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => {
    const { hostname, pathname } = new URL(url)
    if (pathname.endsWith('/identity')) asked.push(hostname)
    const it = there[hostname]
    if (it) return Promise.resolve(Response.json(pathname.endsWith('/identity') ? { name: it.name, endpoint_id: it.id, derived_name: 'boxwood', suffix: '367a' } : { result: { status: { webhooks: { state: 'ready' } } } }))
    most = Math.max(most, ++atOnce)
    return new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => { atOnce--; reject(new DOMException('aborted', 'AbortError')) }, { once: true })
    })
  }))
})
afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const search = async () => { discoverPrinters(false, { nearby: false, open: ID }); await vi.advanceTimersByTimeAsync(30_000) }

it('KAN-14142: a silent one is no longer said to be here, and nobody else on the network is asked', async () => {
  store.list = [listedAt('192.168.1.77', 'muon-walnut-1111.local')]
  await search()
  expect(discoveryState.found).toEqual([])
  expect(new Set(asked)).toEqual(new Set(['192.168.1.20', NAME]))
  expect(most).toBe(1)
  expect(discoveryState.waiting).toBe(true)
})

it('KAN-14142: heard again at its address, it is there again, since now', async () => {
  there['192.168.1.20'] = { name: 'Boxwood', id: ID }
  const before = Date.now()
  await search()
  expect(discoveryState.found.map(p => p.host)).toEqual(['192.168.1.20'])
  expect(discoveryState.found[0].health!.checkedAt).toBeGreaterThanOrEqual(before)
})

it.each([
  ['its name leads there', () => { there[NAME] = { name: 'Boxwood', id: ID } }, NAME],
  ['the serving printer lists it there', () => { store.list = [listedAt('192.168.1.99')]; there['192.168.1.99'] = { name: 'Boxwood', id: ID } }, '192.168.1.99']
])('KAN-14142: back at a new address, it is found: %s', async (_what, move, host) => {
  move()
  await search()
  expect(discoveryState.found.map(p => [p.endpointId, p.host])).toEqual([[ID, host]])
})

it('KAN-14142: where nothing but the search knew its name, it is still asked for by that name after `found` let go of it', async () => {
  // A page the printer serves itself: the saved entry is the bare address.
  store.saved = [{ name: 'fluidd', apiUrl: 'http://192.168.1.20', active: true }]
  await search()
  expect(discoveryState.found).toEqual([])
  there[NAME] = { name: 'Boxwood', id: ID }
  // Silent a moment ago, so its turn comes after two minutes, not after the four that such an ask counts.
  for (let i = 0; i < 5; i++) await search()
  expect(discoveryState.found.map(p => [p.endpointId, p.host])).toEqual([[ID, NAME]])
})

it('KAN-14142: another printer at the new address is not taken for it', async () => {
  store.list = [listedAt('192.168.1.99')]
  there['192.168.1.99'] = { name: 'Boxwood', id: 'cd'.repeat(32) }
  await search()
  expect(discoveryState.found.filter(p => p.endpointId === ID)).toEqual([])
})

it.each([
  ['a stop is pressed', () => noteStopPressed()],
  ['an opening begins', () => noteOpenStarted()],
  ['it is connected again', () => { store.state.socket.open = true; store.hear!({ type: 'socket/setSocketOpen', payload: true }) }]
])('KAN-14142: the question that is out ends when %s, and says nothing of the printer', async (_what, happens) => {
  discoverPrinters(false, { nearby: false, open: ID })
  await vi.advanceTimersByTimeAsync(500)
  expect(atOnce).toBe(1)
  discoveryState.waiting = false
  happens()
  await vi.advanceTimersByTimeAsync(0)
  expect(atOnce).toBe(0)
  expect(discoveryState.found).toHaveLength(1)
})
