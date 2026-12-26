/**
 * KAN-14152: the printer that serves the page hears the others announce themselves and keeps a list of them. A search that
 * starts by itself asks the known and the listed printers and nobody else. Counted here by what is really sent.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const at = (host: string, name = host) => ({ name, apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, active: false, discovered: true })
const store = vi.hoisted(() => ({
  /** What the printer's list says at the next read; null: it keeps none. */
  list: null as unknown[] | null,
  reads: 0,
  state: { config: { apiUrl: 'http://192.168.1.20', lanInstances: [] as unknown[] }, socket: { open: true } }
}))
vi.mock('@/store', () => ({
  default: {
    state: store.state,
    getters: { get 'config/getInstances' () { return [{ name: 'Boxwood', apiUrl: 'http://192.168.1.20' }, ...store.state.config.lanInstances] } },
    subscribe: () => {},
    dispatch: async () => {
      store.reads++
      if (store.list) store.state.config.lanInstances = store.list
      return !!store.list
    }
  }
}))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

const { discoverPrinters, discoveryState, unfinishedSearch } = await import('../discovery')
const ids: Record<string, string> = { '192.168.1.20': 'Boxwood', '192.168.1.240': 'Walnut' }
let asked: string[]
let hour = Date.now()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(hour += 3_600_000)
  asked = []
  store.list = null
  store.reads = 0
  store.state.config.lanInstances = []
  Object.assign(discoveryState, { found: [], finishedAt: 0, startedAt: 0, heard: null, whole: false, waiting: false })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const { hostname, pathname } = new URL(url)
    asked.push(hostname)
    if (!ids[hostname]) throw new TypeError('nobody there')
    return Response.json(pathname.endsWith('/identity') ? { name: ids[hostname], endpoint_id: ids[hostname] } : {})
  }))
})
afterEach(async () => {
  window.dispatchEvent(new Event('pagehide'))
  await vi.advanceTimersByTimeAsync(1_000)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function search (...how: Parameters<typeof discoverPrinters>) {
  const done = discoverPrinters(...how)
  await vi.advanceTimersByTimeAsync(300_000)
  await done
}
const names = () => discoveryState.found.map(p => p.name)

it('KAN-14152: with a list, a search that starts by itself asks nobody but the known and the listed printers', async () => {
  store.list = [at('192.168.1.240'), at('192.168.1.241')]
  await search(false, { nearby: false })
  expect([...new Set(asked)].sort()).toEqual(['192.168.1.20', '192.168.1.240', '192.168.1.241'])
  expect(names()).toEqual(['Boxwood', 'Walnut'])
  expect(discoveryState.heard).toBe(2)
  expect(discoveryState.finishedAt).toBeGreaterThan(0)
})

it('KAN-14152: the name in the list is not taken for the printer that answers', async () => {
  store.list = [at('192.168.1.240', 'Somebody else')]
  await search(false, { nearby: false })
  expect(names()).toEqual(['Boxwood', 'Walnut'])
})

it('KAN-14152: the list is read again at every search', async () => {
  store.list = []
  await search(true, { nearby: false })
  expect(discoveryState.heard).toBe(0)
  store.list = [at('192.168.1.240')]
  await search(true, { nearby: false })
  expect(store.reads).toBe(2)
  expect(names()).toEqual(['Boxwood', 'Walnut'])
})

it('KAN-14152: a person\'s own press goes through the whole network, list or not', async () => {
  store.list = []
  await search(true, { nearby: false, byHand: true })
  expect(new Set(asked.filter(h => h.startsWith('192.168.1.'))).size).toBe(254)
  expect(names()).toEqual(['Boxwood', 'Walnut'])
})

it('KAN-14152: without a list everything is as before', async () => {
  await search(false, { nearby: false })
  expect(new Set(asked.filter(h => h.startsWith('192.168.1.'))).size).toBe(254)
  expect(discoveryState.heard).toBe(null)
})

it('KAN-14152: the serving printer itself, in its own list, is not another one', async () => {
  store.list = [at('192.168.1.20')]
  await search(false, { nearby: false })
  expect(discoveryState.heard).toBe(0)
})

it('KAN-14152: an empty list is never called "none there"; only a whole search may say that it found none', async () => {
  store.list = []
  await search(false, { nearby: false })
  expect(unfinishedSearch()).toBe('This printer hears no others nearby.')
  store.list = [at('192.168.1.241')]
  await search(true, { nearby: false })
  expect(unfinishedSearch()).toBe('None of the printers this one hears nearby has answered.')
  await search(true, { nearby: false, byHand: true })
  expect(unfinishedSearch()).toBe('')
})

it('KAN-14152: a search a person started is not cut short by one that starts by itself', async () => {
  store.list = []
  const whole = discoverPrinters(true, { nearby: false, byHand: true })
  await vi.advanceTimersByTimeAsync(0)
  discoverPrinters(true, { nearby: false })
  await vi.advanceTimersByTimeAsync(300_000)
  await whole
  expect(new Set(asked.filter(h => h.startsWith('192.168.1.'))).size).toBe(254)
})
