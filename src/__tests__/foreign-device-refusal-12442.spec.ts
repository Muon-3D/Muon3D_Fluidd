/**
 * @vitest-environment-options { "url": "http://192.168.1.10/" }
 *
 * KAN-12442: another device has a printer's old address and answers 401 or 403. That is not the printer refusing this
 * person: it is not found there, and the other ways in are still tried.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { FiltersPlugin } from '@/plugins/filters'
import { HttpClientPlugin } from '@/plugins/httpClient'
import type { InstanceConfig } from '@/store/config/types'
import { activateLocalPrinter, activationState } from '@/services/muon-cloud/activate'
import { connectByAddress } from '@/services/muon-cloud/direct-address'
import { localSession } from '@/services/muon-cloud/local-session'
import { appInit, startingPrinter } from '@/init'

vi.mock('@/router', () => ({ default: { currentRoute: { path: '/', params: {} }, replace: vi.fn(async () => {}), push: vi.fn(async () => {}) } }))
vi.mock('@/services/muon-cloud/api', async (orig) => ({ ...(await orig<object>()), cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

const FERRET = 'fe44'.repeat(16)
const OLD = 'http://192.168.2.3'
const NOW = 'http://192.168.137.177'
const saved = (): InstanceConfig => ({ name: 'Ferret · 80ED', apiUrl: OLD, socketUrl: 'ws://192.168.2.3/websocket', active: true, endpointId: FERRET })
const HOST = { endpoints: [], blacklist: [], hosted: false, themePresets: [] } as never

/** What each origin answers everything with: a status, or the printer itself. */
let network: Record<string, number | 'ferret' | 'ferret-refusing'> = {}
const loaded: string[] = []
let commit: unknown

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('appInstances', JSON.stringify([saved()]))
  loaded.length = 0
  commit = vi.spyOn(store, 'commit')
  localSession.refused = null
  activationState.error = null
  Vue.use(FiltersPlugin)
  Vue.use(HttpClientPlugin, { store })
  Vue.$colorset = { forceResetAll: vi.fn() } as never
  Vue.$socket = { close: vi.fn(), connect: vi.fn(), releaseTransportSocket: vi.fn() } as never
  Vue.$httpClient.defaults.adapter = async config => {
    loaded.push(`${config.baseURL}${config.url}`)
    const at = network[config.baseURL ?? '']
    const status = typeof at === 'number' ? at : at === 'ferret-refusing' ? 403 : 200
    const response = { status, statusText: '', headers: {}, config, data: { result: { value: {} } } }
    if (status !== 200) throw Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, config, response })
    return response
  }
  vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
    const url = new URL(String(input))
    const at = network[url.origin]
    if (at === undefined) throw new TypeError('Failed to fetch')
    if (typeof at === 'number') return new Response('{}', { status: at })
    return new Response(JSON.stringify({ result: { endpoint_id: FERRET, derived_name: 'ferret', suffix: '80ed' } }), { status: 200 })
  }))
})

describe.each([401, 403])('a foreign device answers %i at the printer\'s old address', status => {
  beforeEach(() => { network = { [OLD]: status } })

  it('opening the printer: not found there, never "no access", never a sign-in, and nothing of it is loaded', async () => {
    await expect(activateLocalPrinter(saved(), FERRET)).resolves.toBe(false)
    expect(localSession.refused).toBeNull()
    expect(activationState.error).toMatch(/Something at 192\.168\.2\.3 answered, but won't say it is Ferret/)
    expect(loaded).toEqual([])
    expect(commit).not.toHaveBeenCalledWith('auth/setAuthenticated', false)
  })

  it('a start on that address leaves no refusal behind', async () => {
    await appInit(saved(), HOST)
    expect(localSession.refused).toBeNull()
  })

  it('the page starts on its own printer instead', async () => {
    const own = 'http://192.168.1.10'
    network[own] = 'ferret'
    expect(await startingPrinter(saved(), own, async () => true)).toMatchObject({ apiUrl: own })
  })

  it('from the https page the other ways in are still tried, and the printer opens where it is', async () => {
    vi.stubGlobal('location', new URL('https://control.muon3d.com/'))
    vi.stubGlobal('navigator', { userAgent: 'Chrome/159.0.0.0', permissions: { query: async () => ({ state: 'granted' }) } })
    const o = { label: 'Ferret · 80ED', printerId: FERRET, addrs: ['192.168.2.3', '192.168.137.177'] }
    // Only the foreign device: not found. It is not a refusal, and it is not named as a printer.
    expect(await connectByAddress(o)).toEqual({ ok: false, why: 'unreachable', tried: ['192.168.2.3', '192.168.137.177'] })
    network[NOW] = 'ferret'
    expect(await connectByAddress(o)).toEqual({ ok: true, host: '192.168.137.177' })
    vi.unstubAllGlobals()
  })
})

it('a refusal that comes back after a newer open leaves that open\'s answer alone', async () => {
  // An address nothing else asks (a search from another test may still be asking the saved one).
  const only = 'http://192.168.33.33'
  network = { [only]: 'ferret-refusing' }
  const newer = { apiUrl: NOW, printerId: 'newer' }
  let current = true
  const read = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (...a) => {
    // The newer open lands while this one asks who refused it.
    if (String(a[0]) === `${only}/server/muon/identity`) {
      expect(loaded.some(l => l.startsWith(only))).toBe(true)
      current = false
      localSession.refused = newer
    }
    return read(...a)
  })
  await appInit({ ...saved(), apiUrl: only, socketUrl: 'ws://192.168.33.33/websocket' }, HOST, { isCurrent: () => current })
  expect(current).toBe(false)
  expect(localSession.refused).toEqual(newer)
})

describe('the printer itself', () => {
  it('that says who it is and refuses: that is "no access", as before', async () => {
    network = { [OLD]: 'ferret-refusing' }
    await expect(activateLocalPrinter(saved(), FERRET)).rejects.toMatchObject({ status: 403 })
    expect(localSession.refused).toEqual({ apiUrl: OLD, printerId: FERRET })
  })

  it('whose own page this is may refuse without being asked who it is', async () => {
    const own = 'http://192.168.1.10'
    network = { [own]: 403 }
    await appInit({ ...saved(), apiUrl: own, socketUrl: 'ws://192.168.1.10/websocket' }, HOST)
    expect(localSession.refused).toEqual({ apiUrl: own, printerId: FERRET })
  })
})
