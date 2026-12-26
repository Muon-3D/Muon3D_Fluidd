/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-13413, KAN-12781: the emergency stop reaches a printer that is not open in this browser, at the plain address the service
 * lists for it. Here it has no secure way, is not saved, and nothing about it is remembered.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendStop, useStopRoutes } from '../emergency-stop'
import { stopRoutes } from '../stop-ways'
import { cloudApi } from '@/services/muon-cloud/api'
import { discoveryState } from '@/services/muon-cloud/discovery'
import store from '@/store'
import { noSocketOpens } from '../../../../tests/unit/nothing-answers'

// The stop's own connection has its tests in stop-own-connection.spec.ts. Here none opens.
noSocketOpens()

const IP = '192.168.2.7'
const maple = { id: 'maple', apiUrl: '', name: 'Maple', store: null }

const net = { sent: [] as string[], who: {} as Record<string, string>, permission: 'granted' }

function listed (addrs: string[]) {
  discoveryState.cloud = [{ printerId: 'maple', name: 'Maple e5ca', model: 'M1', linked: false, localAddrs: addrs, secureName: 'abcdefghijklmnopqrst.muonlan.net', wt: null }] as never
}

beforeEach(() => {
  net.sent = []
  net.who = { [IP]: 'maple' }
  net.permission = 'granted'
  localStorage.clear()
  store.state.config.instances = []
  store.state.config.apiUrl = ''
  vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: net.permission }) } })
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input))
    const who = net.who[url.hostname]
    if (url.protocol !== 'http:' || !who) throw new TypeError('Failed to fetch')
    if (init?.method === 'POST') net.sent.push(url.href)
    return new Response(JSON.stringify({ result: init?.method === 'POST' ? 'ok' : { endpoint_id: who } }), { status: 200 })
  }))
  vi.spyOn(cloudApi, 'nearby').mockResolvedValue({ printers: [] } as never)
  vi.spyOn(cloudApi, 'nearby6').mockResolvedValue({ printers: [] } as never)
  useStopRoutes(stopRoutes)
})
afterEach(() => {
  discoveryState.cloud = []
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a stop for a nearby printer that is not open in this browser', () => {
  it('goes to its listed plain address, once it says it is this printer', async () => {
    listed([IP])
    await expect(sendStop(maple)).resolves.toBe('stopped')
    expect(net.sent).toEqual([`http://${IP}/printer/emergency_stop`])
  })

  it('goes to an address the list has only now', async () => {
    listed([])
    vi.mocked(cloudApi.nearby).mockResolvedValue({ printers: [{ printer_id: 'maple', name: 'Maple e5ca', model: 'M1', linked: false, local_addrs: [IP] }] } as never)
    await expect(sendStop(maple)).resolves.toBe('stopped')
    expect(net.sent).toEqual([`http://${IP}/printer/emergency_stop`])
  })

  it('is never sent to another printer that has the listed address now', async () => {
    listed([IP])
    net.who[IP] = 'oak'
    await expect(sendStop(maple)).resolves.toBe('failed')
    expect(net.sent).toEqual([])
  })

  it('goes as soon as the browser is allowed, when its question is answered during the press', async () => {
    listed([IP])
    net.permission = 'prompt'
    const press = sendStop(maple)
    await new Promise(resolve => setTimeout(resolve, 700))
    expect(net.sent).toEqual([])
    net.permission = 'granted'
    await expect(press).resolves.toBe('stopped')
    expect(net.sent).toHaveLength(1)
  })
})
