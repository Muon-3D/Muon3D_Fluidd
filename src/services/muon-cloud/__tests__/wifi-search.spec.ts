/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12770: the hosted page's Wi-Fi search stays paced, ends in time, and never opens a socket.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { discoveryState, invalidateCloudNearby } from '../discovery'
import { resetWifiSearch, searchWifi, searchWifiByItself, stopWifiSearch, wifiSearchState, WIFI_SEARCH_MS } from '../wifi-search'

const instances = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('@/store', () => ({ default: { getters: { get 'config/getInstances' () { return instances.list } } } }))
vi.mock('../api', () => ({ cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

let asked: string[] = []
let open = 0
let most = 0
const sockets: string[] = []
let permission = 'granted'
/** The addresses a printer answers at. */
let printers: string[] = []

beforeEach(() => {
  vi.useFakeTimers()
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
  await vi.advanceTimersByTimeAsync(WIFI_SEARCH_MS + 1000)
  return done
}

describe('the Wi-Fi search on the https site', () => {
  it('asks at most 16 at a time, ends in time, asks over fetch only and says when nothing answered', async () => {
    expect(await start()).toBe(true)
    expect(most).toBeLessThanOrEqual(16)
    expect(asked.length).toBeGreaterThan(100)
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

  it('forgets what it found when the network changes', async () => {
    printers = ['192.168.1.30']
    await start()
    expect(discoveryState.found).toHaveLength(1)
    invalidateCloudNearby()
    expect(discoveryState.found).toHaveLength(0)
  })
})
