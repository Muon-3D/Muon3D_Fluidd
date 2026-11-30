/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * I-134: control.muon3d.com showed "Not secure" because the page swept the
 * local subnet over plain http on every load (mixed content to private IPs).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  discoverPrinters,
  discoveryState,
  refreshCloudNearby,
  refreshKnownPrinters,
  refreshLanStatus,
  refreshLinkStates
} from '../discovery'
import { announceAccount, identityOf } from '../account-events'
import { cloudApi } from '../api'

const instances = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('@/store', () => ({ default: { getters: { get 'config/getInstances' () { return instances.list } } } }))
vi.mock('../api', () => ({
  cloudApi: {
    nearby: vi.fn(async () => ({
      printers: [
        { printer_id: 'p1', name: 'Boxwood', model: 'M1', linked: true, local_addrs: ['10.42.0.1', '192.168.1.20'] },
        { printer_id: 'p2', name: 'Walnut', model: 'M1', linked: false, local_addrs: ['10.42.0.1'] }
      ]
    }))
  }
}))

const calls: string[] = []

beforeEach(() => {
  calls.length = 0
  discoveryState.found.splice(0)
  discoveryState.finishedAt = 0
  instances.list = [{ apiUrl: 'http://192.168.1.50', name: 'Saved' }]
  const spy = (url: unknown) => { calls.push(String(url)) }
  vi.stubGlobal('fetch', vi.fn(async (url: unknown) => { spy(url); throw new TypeError('blocked') }))
  vi.stubGlobal('XMLHttpRequest', class { open (_m: string, url: string) { spy(url) } send () {} setRequestHeader () {} addEventListener () {} })
  vi.stubGlobal('WebSocket', class { constructor (url: string) { spy(url) } close () {} addEventListener () {} })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const insecure = () => calls.filter(c => c.startsWith('http:') || c.startsWith('ws:'))

it('clears service sightings on sign-in, switch and sign-out without reviving a late response', async () => {
  const reply = (id: string) => ({ printers: [{ printer_id: id, name: id, model: 'M1', linked: true, local_addrs: ['192.168.1.20'] }] })
  const nearby = vi.mocked(cloudApi.nearby)
  for (const id of ['owner', 'guest', null]) {
    nearby.mockResolvedValueOnce(reply('previous'))
    await refreshCloudNearby()
    let finish!: (result: ReturnType<typeof reply>) => void
    nearby.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const stale = refreshCloudNearby()
    nearby.mockResolvedValueOnce(reply(id ?? 'public'))
    announceAccount(identityOf(id ? { id } : null))
    expect(discoveryState.cloud).toEqual([])
    expect(discoveryState.cloudChecked).toBe(false)
    await vi.waitFor(() => expect(discoveryState.cloud.map(p => p.printerId)).toEqual([id ?? 'public']))
    finish(reply('late'))
    await stale
    expect(discoveryState.cloud.map(p => p.printerId)).toEqual([id ?? 'public'])
    expect(discoveryState.cloudChecked).toBe(true)
  }
})

describe('on the https site', () => {
  it('opening the printers page issues no http request: no sweep, no probes', async () => {
    await discoverPrinters(false, { nearby: false })
    await discoverPrinters()
    await refreshKnownPrinters()
    await refreshLanStatus()
    await refreshLinkStates()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(insecure()).toEqual([])
    expect(discoveryState.scanning).toBe(false)
    expect(discoveryState.finishedAt).toBeGreaterThan(0)
  })

  it('"Search again" does not fetch http either, and offers no printer address', async () => {
    await discoverPrinters(true)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(insecure()).toEqual([])
  })
})
