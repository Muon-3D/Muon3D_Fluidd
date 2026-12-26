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
    getters: { get 'config/getInstances' () { return store.saved }, get 'config/getCurrentInstance' () { return store.saved[0] } },
    subscribe (fn: (mutation: { type: string, payload?: unknown }) => void) { store.listeners.push(fn) }
  }
}))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

/** The longest a system keeps an attempt that nobody answers (Linux, tcp_syn_retries), and what one holds in Chromium. */
const KEPT_MS = 131_000
const EACH = 2
/** The share of one origin: three of them leave 112 of the browser's 256 at least. */
const MOST = 48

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
  store.saved = [{ name: 'Boxwood', apiUrl: 'http://192.168.1.20' }, { name: 'Alder', apiUrl: 'http://192.168.1.21' }]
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
  it('KAN-14142: is never more than its share in a network where nobody answers, with the printers asked again beside it', async () => {
    const p = await page()
    p.discoveryState.found = [{ host: '192.168.1.30', apiUrl: 'http://192.168.1.30', name: 'Rowan', endpointId: 'r', link: { phase: 'unlinked' } }]
    p.discoverPrinters(true, { nearby: false, byHand: true })
    const known = setInterval(() => { p.refreshKnownPrinters() }, 15_000)
    const status = setInterval(() => { p.refreshLanStatus() }, 3_000)
    const top = await most(300_000)
    clearInterval(known)
    clearInterval(status)
    expect(top).toBeGreaterThan(24)
    expect(top).toBeLessThanOrEqual(MOST)
  })

  it('KAN-14142: counts what the page before a reload left, and what another tab holds', async () => {
    const first = await page()
    first.discoverPrinters(true, { nearby: false, byHand: true })
    await wait(20_000)
    expect(held()).toBeGreaterThan(24)
    window.dispatchEvent(new Event('pagehide'))
    const second = await page()
    second.discoverPrinters(true, { nearby: false, byHand: true })
    const third = await page()
    third.discoverPrinters(true, { nearby: false, byHand: true })
    expect(await most(300_000)).toBeLessThanOrEqual(MOST)
  })

  it('KAN-14142: leaves room in the smallest total for pages of three origins', async () => {
    const { MOST_HELD } = await import('../ask-budget')
    expect(MOST_HELD).toBe(MOST)
    expect(256 - 3 * MOST_HELD).toBeGreaterThanOrEqual(112)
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

describe('asks that start side by side', () => {
  /** What a page before a reload left: `n` asks nobody has answered. */
  const left = (n: number) => {
    for (let i = 0; i < n; i++) silent.push({ host: `192.0.2.${i + 1}`, at: Date.now() })
    localStorage.setItem('muon-asks:left:before', JSON.stringify(silent.map(ask => [ask.host, ask.at + 135_000])))
  }

  it('KAN-14142: sixteen in one go, with room for one, are one', async () => {
    left(23)
    vi.resetModules()
    const { heldConnections, untilAsk } = await import('../ask-budget')
    const search = new AbortController()
    const asks = Array.from({ length: 16 }, (_, i) => untilAsk(`192.0.2.${100 + i}`, { most: 48, signal: search.signal }))
    await wait(300)
    search.abort()
    expect((await Promise.all(asks)).filter(Boolean)).toHaveLength(1)
    expect(heldConnections()).toBe(48)
  })

  it('KAN-14142: two different callers in the same moment share what is left', async () => {
    store.saved = [{ name: 'Alder', apiUrl: 'http://192.168.1.21' }, { name: 'Cedar', apiUrl: 'http://192.168.1.22' }]
    left(22)
    const p = await page()
    p.discoveryState.found = [31, 32, 33].map(n => ({ host: `192.168.1.${n}`, apiUrl: `http://192.168.1.${n}`, name: `P${n}`, endpointId: `${n}`, link: { phase: 'unlinked' } }))
    p.refreshLanStatus()
    p.refreshKnownPrinters()
    p.refreshLinkStates()
    expect(await most(30_000)).toBeLessThanOrEqual(MOST)
    expect(silent.length).toBeGreaterThan(22)
  })

  it('KAN-14142: a whole search that starts with a nearly full count stays within it', async () => {
    left(14)
    const p = await page()
    p.discoverPrinters(true, { nearby: false, byHand: true })
    expect(await most(120_000)).toBeLessThanOrEqual(MOST)
    expect(silent.filter(ask => ask.host.startsWith('192.168.1.')).length).toBeGreaterThan(0)
    // Two of them are the known printers', which may use what whole networks may not.
    expect(silent.filter(ask => !['192.168.1.20', '192.168.1.21'].includes(ask.host)).length * EACH).toBeLessThanOrEqual(32)
  })

  it('KAN-14142: a permission that was not used is given back', async () => {
    vi.resetModules()
    const { heldConnections, untilAsk } = await import('../ask-budget')
    const ask = await untilAsk('192.0.2.1')
    expect(heldConnections()).toBe(2)
    ask!.end()
    expect(heldConnections()).toBe(0)
  })

  it.each([
    ['the older booking stays: the other tab was first', -1, 0],
    ['the older booking stays: this tab was first', 1, 1]
  ])('KAN-14142: another tab books the last place in the same moment, and is seen a little later; %s', async (_what, earlier, mine) => {
    left(23)
    localStorage.setItem('muon-asks:other', '[]')
    vi.resetModules()
    const { heldConnections, untilAsk } = await import('../ask-budget')
    const at = Date.now()
    const search = new AbortController()
    const ask = untilAsk('192.0.2.200', { most: 48, signal: search.signal })
    await wait(5)
    localStorage.setItem('muon-asks:other', JSON.stringify([['192.0.2.201', at + earlier + 135_000]]))
    await wait(500)
    search.abort()
    expect(!!(await ask)).toBe(!!mine)
    // The other tab's own look is not played here: with it, one of the two is left.
    expect(heldConnections()).toBe(46 + 2 + mine * 2)
  })
})

describe('a clock that is set back by an hour', () => {
  const HOUR = 3_600_000
  const book = async () => {
    vi.resetModules()
    return import('../ask-budget')
  }

  it('KAN-14142: frees nothing at once, and what is booked ends after the full time from then on', async () => {
    const { heldConnections, untilAsk } = await book()
    await untilAsk('192.0.2.1')
    await untilAsk('192.0.2.2')
    vi.setSystemTime(Date.now() - HOUR)
    expect(heldConnections()).toBe(4)
    // Looked at again and again: that must not push the end on.
    for (let i = 0; i < 13; i++) { await wait(10_000); expect(heldConnections()).toBe(4) }
    await wait(10_000)
    expect(heldConnections()).toBe(0)
  })

  it.each([
    ['what a gone page left', 'muon-asks:left:before', 140_000],
    ['the list of a tab that has crashed', 'muon-asks:crashed', 260_000]
  ])('KAN-14142: %s counts on, and ends too', async (_what, key, ms) => {
    localStorage.setItem(key, JSON.stringify([['192.0.2.1', Date.now() + HOUR]]))
    const { heldConnections } = await book()
    for (let t = 0; t < 130_000; t += 10_000) { expect(heldConnections()).toBe(2); await wait(10_000) }
    for (let t = 130_000; t < ms; t += 10_000) { await wait(10_000); heldConnections() }
    expect(heldConnections()).toBe(0)
  })
})

it('KAN-14142: a name counts for more and for longer than an address, as it can stand for several', async () => {
  vi.resetModules()
  const { heldConnections, untilAsk } = await import('../ask-budget')
  await untilAsk('192.0.2.1:7125')
  await untilAsk('muon-alder-1111.local')
  expect(heldConnections()).toBe(2 + 4)
  await wait(136_000)
  expect(heldConnections()).toBe(4)
  await wait(105_000)
  expect(heldConnections()).toBe(0)
})

it('KAN-14142: while a stop is on its way none of these asks starts, and afterwards they do', async () => {
  const p = await page()
  const { running } = await import('@/services/control/stop-running')
  p.discoveryState.found = [{ host: '192.168.1.30', apiUrl: 'http://192.168.1.30', name: 'Rowan', endpointId: 'r', link: { phase: 'unlinked' } }]
  const press = {}
  running.add(press)
  p.refreshLanStatus()
  p.refreshKnownPrinters()
  p.discoverPrinters(true, { nearby: false, byHand: true })
  await wait(2_000)
  expect(silent).toEqual([])
  running.delete(press)
  await wait(1_000)
  expect(silent.length).toBeGreaterThan(0)
})

it('KAN-14142: a known printer that got no place to be asked is the first the next time', async () => {
  // Five that are off are saved before the one that is on, and there is room for five.
  const off = [31, 32, 33, 34, 35].map(n => `192.168.1.${n}`)
  store.saved = [...off, '192.168.1.240'].map(host => ({ name: host, apiUrl: `http://${host}` }))
  answers.set('192.168.1.240', { name: 'Walnut', endpoint_id: 'w' })
  const until = (n: number) => Date.now() + (n ? 134_000 : 60_000)
  localStorage.setItem('muon-asks:left:before', JSON.stringify(Array.from({ length: 19 }, (_, i) => [`192.0.2.${i + 1}`, until(i)])))
  const p = await page()
  p.discoverPrinters(true, { nearby: false, byHand: true })
  await wait(10_000)
  expect(p.discoveryState.found).toEqual([])
  // One place comes free.
  await wait(51_000)
  p.refreshKnownPrinters()
  await wait(5_000)
  expect(p.discoveryState.found.map(l => l.name)).toEqual(['Walnut'])
})

it('KAN-14142: a search that could not ask a known printer was not through', async () => {
  store.saved = [{ name: 'Boxwood', apiUrl: 'http://muon-boxwood-367a.local' }]
  // No room for the length of the whole search; nobody is asked, and that is no result.
  localStorage.setItem('muon-asks:left:before', JSON.stringify(Array.from({ length: 23 }, (_, i) => [`192.0.2.${i + 1}`, Date.now() + 4_000])))
  vi.mocked(fetch).mockImplementation(async () => { throw new TypeError('refused') })
  const p = await page()
  p.discoverPrinters(true, { nearby: false, byHand: true })
  await wait(120_000)
  expect(p.discoveryState.scanning).toBe(false)
  expect(p.unfinishedSearch()).toBe('One printer known here could not be asked yet.')
  p.discoverPrinters(true, { nearby: false, byHand: true })
  await wait(120_000)
  expect(p.unfinishedSearch()).toBe('')
})

it('KAN-14142: the network changed: the search of the one before is none for this one', async () => {
  const p = await page()
  vi.mocked(fetch).mockImplementation(async () => { throw new TypeError('refused') })
  p.discoverPrinters(true, { nearby: false, byHand: true })
  await wait(120_000)
  expect(p.unfinishedSearch()).toBe('')
  p.invalidateCloudNearby()
  expect(p.unfinishedSearch()).toBe('This network has not been searched to the end yet.')
  p.discoverPrinters(true, { nearby: false, byHand: true })
  await wait(50)
  p.invalidateCloudNearby()
  await wait(120_000)
  expect(p.unfinishedSearch()).toBe('This network has not been searched to the end yet.')
})

it('KAN-14142: what is said where nothing was found is true: waiting, not finished, or through', async () => {
  const p = await page()
  expect(p.unfinishedSearch()).toBe('This network has not been searched to the end yet.')
  store.state.socket.open = false
  p.discoverPrinters(false, { nearby: false })
  expect(p.unfinishedSearch()).toBe('The search waits until Boxwood is connected again.')
  store.state.socket.open = true
  tell('socket/setSocketOpen', true)
  expect(p.unfinishedSearch()).toBe('')
  await wait(5_000)
  p.noteStopPressed()
  await wait(100)
  expect(p.unfinishedSearch()).toBe('This network has not been searched to the end yet.')
  p.discoveryState.finishedAt = Date.now()
  expect(p.unfinishedSearch()).toBe('')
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
    await wait(17 * 135_000)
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
  expect(numbers).toEqual([...Array.from({ length: 8 }, (_, i) => 112 + i), ...Array.from({ length: 8 }, (_, i) => 121 + i)])
})

it('KAN-14142: the page says that it is looking again only where it does', async () => {
  const p = await page()
  expect(p.lookingAgain('Alder')).toBe(' Looking for Alder on this network again.')
  store.state.socket.open = false
  expect(p.lookingAgain('Alder')).toBe('')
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
    // The printers a person has saved are asked, the open one among them. The network waits.
    expect([...new Set(silent.map(ask => ask.host))].sort()).toEqual(['192.168.1.20', '192.168.1.21'])
    silent = []
    store.state.socket.open = true
    tell('socket/setSocketOpen', true)
    await wait(1_000)
    expect(silent.length).toBeGreaterThan(0)

    window.dispatchEvent(new Event('pagehide'))
    localStorage.clear()
    store.state.socket.open = false
    const before = silent.length
    p.discoverPrinters(true, { nearby: false, byHand: true })
    await wait(5_000)
    expect(silent.length).toBeGreaterThan(before)
  })
})
