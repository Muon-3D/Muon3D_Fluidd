import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxiosAdapter, AxiosInstance } from 'axios'
import { EventBus } from '@/eventBus'
import { HttpClientPlugin } from '../httpClient'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'

/** What muon-link answers a request no remote role may make (crates/muon-link-device/src/proxy.rs). */
const REFUSAL = { error: 'muon-link policy refused this request: denied for every role: the Aux API proxy' }

function client (apiUrl: string, status: number, data: unknown): AxiosInstance {
  const store = { state: { config: { apiUrl } }, dispatch: vi.fn(async () => false), commit: vi.fn() }
  const host: any = { prototype: {} }
  HttpClientPlugin.install(host, { store: store as never })
  const http: AxiosInstance = host.$httpClient
  http.defaults.baseURL = apiUrl
  const adapter: AxiosAdapter = async config => {
    const response = { data, status, statusText: '', headers: {}, config, request: undefined }
    if (config.validateStatus?.(status)) return response
    throw Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response, config })
  }
  http.defaults.adapter = adapter
  return http
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('a printer that takes only its setup', () => {
  it('does not clear a new printer when another one answers late on the same route', async () => {
    const { EID, OTHER_EID } = await import('@/services/muon-ble/__tests__/fakes')
    const { installSetupFirst, isNewPrinter, noteFoundNew } = await import('@/services/muon-setup/waiting')
    const { default: VueRouter } = await import('vue-router')
    let active = EID
    installSetupFirst({ router: new VueRouter({ mode: 'abstract' }), apiUrl: () => MANAGED_API_URL, idAt: () => active, suffixAt: async () => '' })
    const http = client(MANAGED_API_URL, 200, {})
    const answer = http.defaults.adapter as AxiosAdapter
    http.defaults.adapter = config => {
      active = OTHER_EID
      noteFoundNew(MANAGED_API_URL, '', active)
      return answer(config)
    }
    await http.get('/server/files/list')
    expect(isNewPrinter(MANAGED_API_URL, OTHER_EID)).toBe(true)
  })

  it.each(['download', 'sign-in'])('explains a refused %s', async action => {
    const toast = vi.spyOn(EventBus, '$emit')
    const http = client(MANAGED_API_URL, 403, { reason: 'setup_not_finished' })
    const request = action === 'download' ? http.get('/server/files/', { onDownloadProgress: vi.fn() }) : http.post('/access/login')
    await expect(request).rejects.toThrow()
    expect(toast).toHaveBeenCalledWith(expect.any(String), { type: 'error' })
  })
})

describe('a request the cloud gateway refuses', () => {
  it('raises no toast for a read: the page already shows the feature as unavailable', async () => {
    // 14 Oct: each refused read on Boxwood through Muon3D toasted "Server error".
    const toast = vi.spyOn(EventBus, '$emit')
    await expect(client(MANAGED_API_URL, 403, REFUSAL).get('/server/aux/update/status')).rejects.toThrow()
    expect(toast).not.toHaveBeenCalled()
  })

  it('says why when something the person asked for is refused', async () => {
    const toast = vi.spyOn(EventBus, '$emit')
    await expect(client(MANAGED_API_URL, 403, REFUSAL).post('/server/aux/wifi/connect', {})).rejects.toThrow()
    expect(toast).toHaveBeenCalledWith(REFUSAL.error, { type: 'error' })
  })

  it('still toasts a refusal from a printer on the network', async () => {
    const toast = vi.spyOn(EventBus, '$emit')
    await expect(client('http://192.168.137.73', 403, { error: { message: 'Forbidden' } }).get('/server/aux/update/status')).rejects.toThrow()
    expect(toast).toHaveBeenCalledWith('Forbidden', { type: 'error' })
  })
})

describe('a printer behind the Bluetooth bridge', () => {
  // 27 Oct, bench: the bridge's printer refuses these for every role. The
  // socket opens without a token, and the page keeps the printer's address.
  const BRIDGE = 'http://127.0.0.1:7126'
  const DENIED = { error: "denied for every role: Moonraker's own user and credential administration" }

  it.each(['/access/oneshot_token', '/server/muon/identity'])('raises no toast when it refuses %s', async (path) => {
    const toast = vi.spyOn(EventBus, '$emit')
    await expect(client(BRIDGE, 403, DENIED).get(path)).rejects.toThrow()
    expect(toast).not.toHaveBeenCalled()
  })

  it('still says why when it refuses anything else', async () => {
    const toast = vi.spyOn(EventBus, '$emit')
    await expect(client(BRIDGE, 403, DENIED).get('/server/files/list')).rejects.toThrow()
    expect(toast).toHaveBeenCalledWith(DENIED.error, { type: 'error' })
  })
})

it('explains a set-up host refusal without quoting the server', async () => {
  const toast = vi.spyOn(EventBus, '$emit')
  const http = client(MANAGED_API_URL, 403, { error: { message: 'muon_setup: Host is not this printer' } })
  await expect(http.post('/server/muon/setup/name')).rejects.toThrow()
  expect(toast).toHaveBeenCalledWith(expect.stringContaining('Wi-Fi'), { type: 'error' })
})
