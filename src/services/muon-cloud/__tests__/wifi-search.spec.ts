/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12770: the hosted page's Wi-Fi search stays paced, ends in time, and never opens a socket.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { discoveryState, invalidateCloudNearby } from '../discovery'
import { resetWifiSearch, searchWifi, searchWifiByItself, SEARCHED_AT_KEY, stopWifiSearch, wifiSearchState } from '../wifi-search'

const instances = vi.hoisted(() => ({ list: [] as unknown[] }))
const commits = vi.hoisted(() => ({ told: [] as Array<(m: { type: string, payload: unknown }) => void> }))
vi.mock('@/store', () => ({
  default: {
    getters: { get 'config/getInstances' () { return instances.list } },
    subscribe: (f: (m: { type: string, payload: unknown }) => void) => { commits.told.push(f) }
  }
}))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

let asked: string[] = []
let open = 0
let most = 0
const sockets: string[] = []
let permission = 'granted'
/** The addresses a printer answers at. */
let printers: string[] = []

beforeEach(() => {
  // `performance` too: how long a router took to refuse is what says a network is there.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
  resetWifiSearch()
  discoveryState.found.splice(0)
  discoveryState.cloud = []
  discoveryState.cloudChecked = true
  asked = []
  open = 0
  most = 0
  sockets.length = 0
  permission = 'granted'
  printers = []
  instances.list = []
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
    permissions: { query: async () => ({ state: permission }) }
  })
  vi.stubGlobal('WebSocket', class { constructor (url: string) { sockets.push(url) } })
  // Every address is silent, as an address nobody holds is, but for the printers.
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
    const u = new URL(url)
    asked.push(url)
    if (printers.includes(u.host)) {
      const body = u.pathname.endsWith('identity') ? { name: 'Hazel', endpoint_id: 'ab' } : { phase: 'unlinked' }
      return Promise.resolve(new Response(JSON.stringify({ result: body })))
    }
    most = Math.max(most, ++open)
    return new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => { open--; reject(new DOMException('aborted', 'AbortError')) })
    })
  }))
})

afterEach(() => {
  resetWifiSearch()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const start = async () => {
  let done = false
  searchWifi().then(() => { done = true })
  // Two silent networks, every address: about 33 seconds.
  await vi.advanceTimersByTimeAsync(45_000)
  return done
}

describe('the Wi-Fi search on the https site', () => {
  it('asks every address, at most 16 at a time, over fetch only, and says when nothing answered', async () => {
    expect(await start()).toBe(true)
    expect(most).toBeLessThanOrEqual(16)
    for (const network of ['192.168.1', '192.168.0']) {
      for (let i = 1; i <= 254; i++) expect(asked).toContain(`http://${network}.${i}/server/muon/identity`)
    }
    expect(wifiSearchState.partial).toBe(false)
    expect(sockets).toEqual([])
    expect(wifiSearchState.phase).toBe('done')
    expect(wifiSearchState.found).toBe(0)
  })

  it('asks a saved printer\'s network first, and finds a printer on it', async () => {
    instances.list = [{ apiUrl: 'http://10.7.8.200', name: 'Saved' }]
    printers = ['10.7.8.30']
    await start()
    expect(wifiSearchState.found).toBe(1)
    expect(discoveryState.found.map(p => p.host)).toEqual(['10.7.8.30'])
    // Reads only who it is and its link: no status over http.
    expect(asked.filter(u => u.includes('/printer/objects'))).toEqual([])
  })

  it('stops at once when told, and asks nothing after', async () => {
    searchWifi()
    await vi.advanceTimersByTimeAsync(2000)
    stopWifiSearch()
    const count = asked.length
    await vi.advanceTimersByTimeAsync(20_000)
    expect(asked.length).toBe(count)
    expect(wifiSearchState.phase).toBe('idle')
  })

  it('searches by itself only when allowed and the service lists no printer', async () => {
    for (const state of ['prompt', 'denied']) {
      permission = state
      await searchWifiByItself()
    }
    permission = 'granted'
    discoveryState.cloud = [{ printerId: 'p', name: 'Listed', model: 'M1', linked: false, localAddrs: [] }]
    await searchWifiByItself()
    discoveryState.cloud = []
    discoveryState.cloudChecked = false
    await searchWifiByItself()
    expect(asked).toEqual([])
  })

  it('says when more networks answered than it searches', async () => {
    // Every router refuses at once, so every common network is there.
    const silent = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((url, init) => new URL(String(url)).pathname === '/'
      ? Promise.reject(new TypeError('refused'))
      : silent(url, init))
    await start()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(wifiSearchState.phase).toBe('done')
    expect(wifiSearchState.partial).toBe(true)
  })

  it('does not search by itself again within ten minutes, a reload included; the button does', async () => {
    let done = false
    searchWifiByItself().then(() => { done = true })
    await vi.advanceTimersByTimeAsync(45_000)
    expect(done).toBe(true)
    const count = asked.length
    expect(count).toBeGreaterThan(500)
    // As after a reload: only what the browser kept is left.
    const at = localStorage.getItem(SEARCHED_AT_KEY)!
    resetWifiSearch()
    localStorage.setItem(SEARCHED_AT_KEY, at)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    await searchWifiByItself()
    expect(asked.length).toBe(count)
    await start()
    expect(asked.length).toBeGreaterThan(count)
  })

  it('keeps a second device saying the same id from taking the first one\'s place', async () => {
    printers = ['192.168.1.30', '192.168.1.40']
    await start()
    expect(discoveryState.found).toHaveLength(1)
    expect(discoveryState.found[0].searched).toBe(true)
    expect(discoveryState.found[0].aliases).toEqual(['192.168.1.30', '192.168.1.40'])
    expect(discoveryState.found[0].host).toBe('192.168.1.30')
  })

  it('goes on while a lost printer is being tried again, and stops when a printer opens', async () => {
    searchWifi()
    await vi.advanceTimersByTimeAsync(2000)
    for (const told of commits.told) told({ type: 'socket/setSocketConnecting', payload: true })
    expect(wifiSearchState.phase).toBe('searching')
    for (const told of commits.told) told({ type: 'socket/setSocketOpen', payload: true })
    expect(wifiSearchState.phase).toBe('idle')
  })

  it('also tries the home networks of routers that use other numbers', async () => {
    const silent = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((url, init) => new URL(String(url)).pathname === '/' && String(url).includes('192.168.178.')
      ? Promise.reject(new TypeError('refused'))
      : silent(url, init))
    printers = ['192.168.178.40']
    await start()
    expect(wifiSearchState.found).toBe(1)
    for (const network of ['192.168.50', '192.168.8', '192.168.31']) {
      expect(asked).toContain(`http://${network}.1/`)
    }
  })

  it('forgets what it found when the network changes', async () => {
    printers = ['192.168.1.30']
    await start()
    expect(discoveryState.found).toHaveLength(1)
    invalidateCloudNearby()
    expect(discoveryState.found).toHaveLength(0)
  })
})
