/**
 * @vitest-environment-options { "url": "http://192.168.1.10/" }
 *
 * KAN-9815: printer A was open at the page's own address, A left the network, printer B has that address now, and the
 * person reloads. B must not show under A's name; the page says it is a different printer, and the stop is B's.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { FiltersPlugin } from '@/plugins/filters'
import { HttpClientPlugin } from '@/plugins/httpClient'
import type { InstanceConfig } from '@/store/config/types'
import { activationState } from '@/services/muon-cloud/activate'
import { localSession } from '@/services/muon-cloud/local-session'
import { stopRoutes } from '@/services/control/stop-ways'
import { activeSlug } from '@/services/printer-pages'
import { appInit, startingPrinter } from '@/init'

vi.mock('@/router', () => ({ default: { currentRoute: { path: '/', params: {} }, replace: vi.fn(async () => {}), push: vi.fn(async () => {}) } }))
vi.mock('@/services/muon-cloud/api', async (orig) => ({ ...(await orig<object>()), cloudApi: { nearby: vi.fn(async () => ({ printers: [] })) } }))

const A = 'a1'.repeat(32)
const B = 'b2'.repeat(32)
const HERE = 'http://192.168.1.10'
const HOST = { endpoints: [], blacklist: [], hosted: false, themePresets: [] } as never
const saved = (): InstanceConfig => ({ name: 'Ferret · 80ED', apiUrl: HERE, socketUrl: 'ws://192.168.1.10/websocket', active: true, endpointId: A })

/** Who answers at the page's own address: a printer's identity, an answer with no id, or nothing. */
let answer: 'b' | 'a' | 'no-id' | 'silent' = 'b'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  localStorage.setItem('appInstances', JSON.stringify([saved()]))
  localSession.instance = null
  localSession.refused = null
  activationState.error = null
  activationState.mismatch = null
  answer = 'b'
  Vue.use(FiltersPlugin)
  Vue.use(HttpClientPlugin, { store })
  Vue.$colorset = { forceResetAll: vi.fn() } as never
  Vue.$socket = { close: vi.fn(), connect: vi.fn(), releaseTransportSocket: vi.fn() } as never
  Vue.$httpClient.defaults.adapter = async config => ({ status: 200, statusText: '', headers: {}, config, data: { result: { value: {} } } })
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (answer === 'silent') throw new TypeError('Failed to fetch')
    const body = answer === 'no-id'
      ? {}
      : answer === 'a'
        ? { endpoint_id: A, name: 'Ferret', suffix: '80ed' }
        : { endpoint_id: B, name: 'Otter', display: 'Otter · 5C1D', suffix: '5c1d' }
    return new Response(JSON.stringify({ result: body }), { status: 200 })
  }))
})

describe('the saved address is the page\'s own, and another printer answers there', () => {
  it('starts on the printer that answers, under its own name, and keeps the saved one saved', async () => {
    const found = await startingPrinter(saved(), HERE)
    expect(found).toMatchObject({ apiUrl: HERE, name: 'Otter · 5C1D', endpointId: B, temporary: true })
    await appInit(found, HOST)
    expect(store.state.config.uiSettings.general.instanceName).toBe('Otter · 5C1D')
    expect((store.state.config.instances as InstanceConfig[]).map(i => [i.name, i.endpointId])).toEqual([['Ferret · 80ED', A]])
    expect(JSON.stringify(store.state.config.instances)).not.toContain(B)
  })

  it('says it is a different printer, in the words the page already uses', async () => {
    await startingPrinter(saved(), HERE)
    await vi.waitFor(() => expect(activationState.error).toMatch(/^This address now reaches a different printer\. Otter · 5C1D answered instead of Ferret · 80ED\./))
    expect(activationState.mismatch).toMatchObject({ wanted: A, foundId: B })
  })

  it('the page\'s address and the emergency stop are the printer shown, never the saved one', async () => {
    await appInit(await startingPrinter(saved(), HERE), HOST)
    expect(stopRoutes.connected()).toMatchObject({ id: B })
    expect(activeSlug()).toBe('otter-5c1d')
  })
})

describe('everything else starts as it did', () => {
  it('the saved printer itself answering: kept, after one read within the 3 s limit', async () => {
    answer = 'a'
    const active = saved()
    const identify = vi.fn(async () => ({ verdict: 'match' as const }))
    await expect(startingPrinter(active, HERE, async () => true, identify)).resolves.toBe(active)
    expect(identify).toHaveBeenCalledTimes(1)
    expect(identify).toHaveBeenCalledWith(HERE, [A], 3000)
    expect(activationState.error).toBeNull()
    expect(localSession.instance).toBeNull()
  })

  it.each(['silent', 'no-id'] as const)('no answer in time, or an answer with no id (%s): kept', async kind => {
    answer = kind
    const active = saved()
    await expect(startingPrinter(active, HERE)).resolves.toBe(active)
    expect(activationState.error).toBeNull()
  })

  it('an old entry with no id: kept, and nothing is asked', async () => {
    const old = { ...saved(), endpointId: undefined }
    vi.mocked(fetch).mockClear()
    await expect(startingPrinter(old, HERE)).resolves.toBe(old)
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/server/muon/identity'))).toEqual([])
  })
})
