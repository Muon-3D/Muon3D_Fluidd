/**
 * KAN-14142: opening a printer and pressing always find a free connection. A browser gives the connections of an ask that
 * nobody answered back only after a minute or two, whatever the page does, and it has one total for all its tabs. So the
 * room has to be there beforehand. What is held is counted here from the asks themselves, not from the page's own book.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({
  listeners: [] as Array<(mutation: { type: string, payload?: unknown }) => void>,
  state: { config: { apiUrl: 'http://192.168.1.20' }, socket: { open: true } },
  saved: [{ name: 'Boxwood', apiUrl: 'http://192.168.1.20' }, { name: 'Alder', apiUrl: 'http://192.168.1.21' }]
}))
vi.mock('@/store', () => ({
  default: {
    state: store.state,
    getters: { get 'config/getInstances' () { return store.saved } },
    subscribe (fn: (mutation: { type: string, payload?: unknown }) => void) { store.listeners.push(fn) }
  }
}))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

/** The longest a system keeps an attempt that nobody answers (Linux, tcp_syn_retries), and what one holds in Chromium. */
const KEPT_MS = 131_000
const EACH = 2

const answers = new Map<string, unknown>()
let silent: Array<{ host: string, at: number }>

const held = () => silent.filter(ask => Date.now() - ask.at < KEPT_MS).length * EACH
const tell = (type: string, payload?: unknown) => { for (const fn of store.listeners) fn({ type, payload }) }
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** A page: its own copy of the modules, as after a reload or in another tab. The storage stays. */
async function page () {
  vi.resetModules()
  const discovery = await import('../discovery')
  const generation = await import('@/services/printer-pages/generation')
  const interrupt = await import('@/services/print-start/interrupt')
  return { ...discovery, ...generation, ...interrupt }
}

/** The most held at any moment of `ms`. */
async function most (ms: number) {
  let top = held()
  for (let t = 0; t < ms; t += 500) {
    await wait(500)
    top = Math.max(top, held())
  }
  return top
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
  localStorage.clear()
  answers.clear()
  silent = []
  store.listeners.length = 0
  store.state.config.apiUrl = 'http://192.168.1.20'
  store.state.socket.open = true
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => {
    const host = new URL(url).hostname
    if (answers.has(host)) return Promise.resolve(Response.json(url.endsWith('/identity') ? answers.get(host) : {}))
    silent.push({ host, at: Date.now() })
    return new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
    })
  }))
})
afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('what the search holds of the browser\'s connections', () => {
  it('KAN-14142: is never more than 64 in a network where nobody answers, with the printers asked again beside it', async () => {
    const p = await page()
    p.discoveryState.found = [{ host: '192.168.1.30', apiUrl: 'http://192.168.1.30', name: 'Rowan', endpointId: 'r', link: { phase: 'unlinked' } }]
    p.discoverPrinters(true, { nearby: false, byHand: true })
    const known = setInterval(() => { p.refreshKnownPrinters() }, 15_000)
    const status = setInterval(() => { p.refreshLanStatus() }, 3_000)
    const top = await most(300_000)
    clearInterval(known)
    clearInterval(status)
    expect(top).toBeGreaterThan(32)
    expect(top).toBeLessThanOrEqual(64)
  })

  it('KAN-14142: counts what the page before a reload left, and what another tab holds', async () => {
    const first = await page()
    first.discoverPrinters(true, { nearby: false, byHand: true })
    await wait(20_000)
    expect(held()).toBeGreaterThan(32)
    window.dispatchEvent(new Event('pagehide'))
    const second = await page()
    second.discoverPrinters(true, { nearby: false, byHand: true })
    const third = await page()
    third.discoverPrinters(true, { nearby: false, byHand: true })
    expect(await most(300_000)).toBeLessThanOrEqual(64)
  })

  it('KAN-14142: leaves room in the smallest total for pages of three origins', async () => {
    const { MOST_HELD } = await import('../ask-budget')
    expect(256 - 3 * MOST_HELD).toBeGreaterThanOrEqual(64)
  })

  it('KAN-14142: never fills one address: the printer that stopped answering can still be reached there', async () => {
    const p = await page()
    p.discoveryState.found = [{ host: '192.168.1.30', apiUrl: 'http://192.168.1.30', name: 'Rowan', endpointId: 'r', link: { phase: 'unlinked' } }]
    const status = setInterval(() => { p.refreshLanStatus() }, 3_000)
    await wait(60_000)
    clearInterval(status)
    // The browser opens six to one address at most.
    expect(silent.filter(ask => ask.host === '192.168.1.30').length * EACH).toBeLessThanOrEqual(4)
  })

  it('KAN-14142: searches nothing where the count cannot be read', async () => {
    const p = await page()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('no storage') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('no storage') })
    localStorage['muon-asks:other'] = '[]'
    p.discoverPrinters(true, { nearby: false, byHand: true })
    await wait(30_000)
    expect(silent).toEqual([])
  })

  it('KAN-14142: takes a count that makes no sense for a full one, and is over it after the longest time', async () => {
    localStorage.setItem('muon-asks:other', '{"what":')
    const p = await page()
    p.discoverPrinters(true, { nearby: false, byHand: true })
    await wait(60_000)
    expect(silent).toEqual([])
    await wait(80_000)
    expect(silent.length).toBeGreaterThan(0)
  })
})

describe('what the search finds', () => {
  it('KAN-14142: every address of the page\'s own network is asked, a printer near its end is found, and it is said how far it is', async () => {
    store.saved = [{ name: 'Boxwood', apiUrl: 'http://192.168.1.20' }]
    answers.set('192.168.1.20', { name: 'Boxwood', endpoint_id: 'b' })
    answers.set('192.168.1.240', { name: 'Walnut', endpoint_id: 'w' })
    const p = await page()
    p.discoverPrinters(true, { nearby: false, byHand: true })
    await wait(60_000)
    expect(p.discoveryState.scanning).toBe(true)
    expect(p.discoveryState.toAsk).toBe(253)
    expect(p.discoveryState.asked).toBeGreaterThan(0)
    expect(p.discoveryState.asked).toBeLessThan(253)
    await wait(11 * 135_000)
    expect(p.discoveryState.found.map(l => l.name)).toEqual(['Boxwood', 'Walnut'])
    expect(new Set(silent.filter(a => a.host.startsWith('192.168.1.')).map(a => a.host)).size).toBe(252)
  }, 60_000)
})

it('KAN-14142: the addresses next to the page\'s own printer are asked first', async () => {
  store.saved = [{ name: 'Boxwood', apiUrl: 'http://192.168.1.120' }]
  answers.set('192.168.1.120', { name: 'Boxwood', endpoint_id: 'b' })
  const p = await page()
  p.discoverPrinters(true, { nearby: false, byHand: true })
  await wait(20_000)
  const numbers = silent.map(ask => Number(ask.host.split('.')[3])).sort((a, b) => a - b)
  expect(numbers).toEqual([...Array.from({ length: 12 }, (_, i) => 108 + i), ...Array.from({ length: 12 }, (_, i) => 121 + i)])
})

describe('when the search ends, and when it starts', () => {
  const ends: Array<[string, (p: Awaited<ReturnType<typeof page>>) => void]> = [
    ['a press on the stop', p => p.noteStopPressed()],
    ['an opening', p => { p.noteOpenStarted() }],
    ['a lost connection to the printer', () => { store.state.socket.open = false; tell('socket/setReset') }]
  ]
  it.each(ends)('KAN-14142: %s ends it, and it asks no further address', async (_what, end) => {
    const p = await page()
    p.discoverPrinters(true, { nearby: false, byHand: true })
    await wait(6_000)
    expect(p.discoveryState.scanning).toBe(true)
    end(p)
    await wait(0)
    const asked = silent.length
    await wait(300_000)
    expect(silent.length).toBe(asked)
    expect(p.discoveryState.scanning).toBe(false)
  })

  it('KAN-14142: one that starts by itself waits until the open printer is connected; a person\'s own press does not', async () => {
    store.state.socket.open = false
    const p = await page()
    p.discoverPrinters(false, { nearby: false })
    p.discoverPrinters(true, { nearby: false })
    await wait(60_000)
    expect(silent).toEqual([])
    store.state.socket.open = true
    tell('socket/setSocketOpen', true)
    await wait(1_000)
    expect(silent.length).toBeGreaterThan(0)

    window.dispatchEvent(new Event('pagehide'))
    localStorage.clear()
    store.state.socket.open = false
    const before = silent.length
    p.discoverPrinters(true, { nearby: false, byHand: true })
    await wait(1_000)
    expect(silent.length).toBeGreaterThan(before)
  })
})
