/**
 * KAN-14152: the printer that serves the page hears the others announce themselves and keeps a list of them. A search that
 * starts by itself asks the known and the listed printers and nobody else. Counted here by what is really sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const at = (host: string, name = host) => ({ name, apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, active: false, discovered: true })
const store = vi.hoisted(() => ({
  /** What the printer's list says at the next read; null: it keeps none. */
  list: null as unknown[] | null,
  reads: 0,
  /** How long reading it takes, ms. */
  takes: 0,
  /** Reading it fails, while an older one is still held. */
  fails: false,
  saved: [{ name: 'Boxwood', apiUrl: 'http://192.168.1.20' }],
  state: { config: { apiUrl: 'http://192.168.1.20', lanInstances: [] as unknown[] }, socket: { open: true } }
}))
vi.mock('@/store', () => ({
  default: {
    state: store.state,
    getters: { get 'config/getInstances' () { return [...store.saved, ...store.state.config.lanInstances] } },
    subscribe: () => {},
    dispatch: async () => {
      store.reads++
      if (store.takes) await new Promise(resolve => setTimeout(resolve, store.takes))
      if (store.fails) throw new Error('no answer')
      if (store.list) store.state.config.lanInstances = store.list
      return !!store.list
    }
  }
}))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

const { discoverPrinters, discoveryState, invalidateCloudNearby, searchedThrough, unfinishedSearch } = await import('../discovery')
const ids: Record<string, string> = { '192.168.1.20': 'Boxwood', '192.168.1.240': 'Walnut' }
let asked: string[]
/** Nobody refuses either: an address that is not a printer's never answers. */
let silent = false
let hour = Date.now()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(hour += 3_600_000)
  asked = []
  store.list = null
  store.reads = 0
  store.fails = false
  store.takes = 0
  store.saved = [{ name: 'Boxwood', apiUrl: 'http://192.168.1.20' }]
  silent = false
  store.state.config.lanInstances = []
  Object.assign(discoveryState, { found: [], finishedAt: 0, startedAt: 0, heard: null, whole: false, waiting: false })
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const { hostname, pathname } = new URL(url)
    asked.push(hostname)
    if (!ids[hostname] && silent) {
      return new Promise((_resolve, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }) })
    }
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
  expect(unfinishedSearch()).toBe('Only the printers this one hears nearby were asked.')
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

describe('a search is through with the list alone only where that list was read in this very search', () => {
  /** One that was through with its list, and then the next one, over a network where nobody answers. */
  async function after (change: () => void) {
    store.list = [at('192.168.1.240')]
    await search(false, { nearby: false })
    expect(searchedThrough()).toBe(true)
    silent = true
    change()
    discoverPrinters(true, { nearby: false })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(discoveryState.scanning).toBe(true)
    expect(searchedThrough()).toBe(false)
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(0)
    expect(searchedThrough()).toBe(false)
    expect(unfinishedSearch()).toBe('This network has not been searched to the end yet.')
  }

  it('KAN-14152: an old list, whose printers are still known, does not make the next search one that was through', async () => {
    await after(() => { store.fails = true })
    expect(store.state.config.lanInstances).toHaveLength(1)
  })

  it('KAN-14152: nor does a list that cannot be read, or is none', async () => {
    await after(() => { store.list = null })
  })

  it('KAN-14152: nor does the list of another network', async () => {
    store.list = [at('192.168.1.240')]
    await search(false, { nearby: false })
    invalidateCloudNearby()
    expect(searchedThrough()).toBe(false)
  })
})

describe('a wrong list', () => {
  const many = Array.from({ length: 64 }, (_, i) => at(`10.0.${i}.9`, `A ${i}`))

  it('KAN-14152: never takes the place of a saved printer: that one is asked first, however many silent ones are listed', async () => {
    store.saved = [{ name: 'Zinnia', apiUrl: 'http://192.168.1.240' }]
    // As the page has them, by name.
    store.list = many
    silent = true
    discoverPrinters(false, { nearby: false })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(asked[0]).toBe('192.168.1.240')
    expect(names()).toEqual(['Walnut'])
    // The listed ones have their share.
    await vi.advanceTimersByTimeAsync(60_000)
    expect(new Set(asked).size - 1).toBeLessThanOrEqual(16)
  })

  it('KAN-14152: silent ones for whom there is no place neither keep the search from being through nor count as known here', async () => {
    store.list = many
    silent = true
    discoverPrinters(false, { nearby: false })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(discoveryState.missed).toBe(0)
    expect(searchedThrough()).toBe(true)
    expect(unfinishedSearch()).toBe('Only the printers this one hears nearby were asked.')
  })

  it('KAN-14152: does not send a press through a network for each of its entries', async () => {
    store.list = many
    discoverPrinters(true, { nearby: false, byHand: true })
    await vi.advanceTimersByTimeAsync(300_000)
    const ranges = new Set(asked.filter(h => h.startsWith('10.0.') && !h.endsWith('.9') && !/\.(1|254)$/.test(h)).map(h => h.split('.')[2]))
    // Two from the list. 10.0.0 and 10.0.1 are common home networks, asked anyway.
    expect(ranges.size).toBeLessThanOrEqual(2)
  })
})

it('KAN-14152: a printer whose ask was cut short is not taken for one that did not answer', async () => {
  store.saved = [{ name: 'Alder', apiUrl: 'http://muon-alder-1111.local' }]
  store.list = []
  silent = true
  discoverPrinters(false, { nearby: false })
  await vi.advanceTimersByTimeAsync(200)
  window.dispatchEvent(new Event('pagehide'))
  await vi.advanceTimersByTimeAsync(0)
  // Two asks are out there now, so the next search gets no place at it.
  discoverPrinters(true, { nearby: false })
  await vi.advanceTimersByTimeAsync(200)
  window.dispatchEvent(new Event('pagehide'))
  await vi.advanceTimersByTimeAsync(0)
  discoverPrinters(true, { nearby: false })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(discoveryState.scanning).toBe(false)
  expect(searchedThrough()).toBe(false)
  expect(unfinishedSearch()).toBe('One printer known here could not be asked yet.')
})

it('KAN-14152: a saved printer is asked at once, while the list is still being read; the search is through only after it', async () => {
  store.saved = [{ name: 'Walnut', apiUrl: 'http://192.168.1.240' }]
  store.list = [at('192.168.1.241')]
  store.takes = 4_000
  discoverPrinters(false, { nearby: false })
  await vi.advanceTimersByTimeAsync(500)
  expect(names()).toEqual(['Walnut'])
  expect(asked).not.toContain('192.168.1.241')
  expect(searchedThrough()).toBe(false)
  await vi.advanceTimersByTimeAsync(4_000)
  expect(asked).toContain('192.168.1.241')
  expect(searchedThrough()).toBe(true)
})
