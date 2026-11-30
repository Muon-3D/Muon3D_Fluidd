import Vue from 'vue'
import axios, { type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RemoteAuxRefused, setAuxApiBasePath, useAuxApi } from '../useAuxApi'
import store from '@/store'
import { bindHttpClientToPrinterTransport } from '@/services/managed-session/httpTransportBinding'
import type { PrinterTransport } from '@/services/managed-transport'

const credentials = { ssid: 'Muon-walnut-8987', password: null, autoconnect: true, security_enabled: true }

/** An adapter standing in for the network, answering the way Moonraker's aux proxy does. */
const networkAdapter = () => vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(async (config) => ({
  data: JSON.stringify({ result: credentials }),
  status: 200,
  statusText: 'OK',
  headers: {},
  config
}))

const useHttpClient = (adapter: AxiosAdapter, authorization?: string) => {
  const httpClient = axios.create({ adapter })
  if (authorization) httpClient.defaults.headers.common.Authorization = authorization
  Vue.$httpClient = httpClient as typeof Vue.$httpClient
  return httpClient
}

const pointAt = async (apiUrl: string) => {
  setAuxApiBasePath(apiUrl)
  // The clients are rebuilt by a watcher, which runs before the next tick.
  await Vue.nextTick()
}

/** Any request that bypasses Fluidd's client lands here and fails plainly. */
class NoNetwork {
  open () { throw new Error('the Aux client used its own network adapter') }
}

describe('useAuxApi', () => {
  beforeEach(() => {
    vi.stubGlobal('XMLHttpRequest', NoNetwork)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    delete (Vue as { $httpClient?: unknown }).$httpClient
  })

  it("goes to a local printer on Fluidd's own transport, with its sign-in", async () => {
    const adapter = networkAdapter()
    useHttpClient(adapter, 'Bearer local-token')
    await pointAt('http://muon-walnut-8987.local')

    const response = await useAuxApi().ap.apShowCredentialsWifiApShowGet()

    expect(response.data).toEqual(credentials)
    const call = adapter.mock.calls
      .map(([config]) => config as InternalAxiosRequestConfig)
      .find(config => config.url?.endsWith('/wifi/ap/show'))
    expect(call?.url).toBe('http://muon-walnut-8987.local/server/aux/wifi/ap/show')
    expect(call?.headers.get('Authorization')).toBe('Bearer local-token')
  })

  it('reads the hotspot stations as a plain HTTP GET on a direct route, never over the websocket (KAN-4297)', async () => {
    // Moonraker adds the caller's address (requester_on_ap, `you`) only to plain HTTP requests.
    const adapter = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(async (config) => ({
      data: JSON.stringify({ result: { up: true, count: 1, auto_off_at: null } }),
      status: 200,
      statusText: 'OK',
      headers: {},
      config
    }))
    useHttpClient(adapter, 'Bearer local-token')
    await pointAt('http://muon-walnut-8987.local')
    const socket = vi.fn()
    vi.stubGlobal('WebSocket', socket)

    const response = await useAuxApi().apStations()

    expect(response.data).toEqual({ up: true, count: 1, auto_off_at: null })
    const config = adapter.mock.calls[0][0] as InternalAxiosRequestConfig
    expect(config.method).toBe('get')
    expect(config.url).toBe('http://muon-walnut-8987.local/server/aux/wifi/ap/stations')
    expect(socket).not.toHaveBeenCalled()
  })

  it('sends the hotspot device status and the rest of /server/aux nowhere over Iroh, and is back on the network once released', async () => {
    const adapter = networkAdapter()
    const httpClient = useHttpClient(adapter)
    const fetch = vi.fn<Parameters<PrinterTransport['fetch']>, ReturnType<PrinterTransport['fetch']>>(async () => new Response(
      JSON.stringify({ result: {} }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    ))
    const release = bindHttpClientToPrinterTransport(httpClient, { fetch, openWebSocket: vi.fn(), close: vi.fn() })
    // What appInit is given for a cloud printer: a placeholder, never dialled.
    await pointAt('https://muon-cloud.invalid')

    // muon-link refuses every /server/aux/ request over Iroh (07 §3): the hotspot's device status has no muon-link route.
    await expect(useAuxApi().ap.wifiStatusWifiApDeviceStatusGet()).rejects.toBeInstanceOf(RemoteAuxRefused)
    await expect(useAuxApi().wifi.getDetailsWifiShowGet('Cafe')).rejects.toBeInstanceOf(RemoteAuxRefused)
    expect(fetch.mock.calls.map(([path]) => path).filter(path => path.startsWith('/server/aux'))).toEqual([])
    expect(adapter).not.toHaveBeenCalled()

    release()
    await pointAt('http://muon-walnut-8987.local')
    await useAuxApi().ap.apShowCredentialsWifiApShowGet()
    expect(adapter).toHaveBeenCalled()
  })

  it('sends Wi-Fi over Iroh to muon-link own routes, never to /server/aux (KAN-3601)', async () => {
    const adapter = networkAdapter()
    const httpClient = useHttpClient(adapter, 'Bearer cloud')
    const fetch = vi.fn<Parameters<PrinterTransport['fetch']>, ReturnType<PrinterTransport['fetch']>>(async () => new Response(
      JSON.stringify({ result: [] }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    ))
    const release = bindHttpClientToPrinterTransport(httpClient, { fetch, openWebSocket: vi.fn(), close: vi.fn() })
    await pointAt('https://muon-cloud.invalid')

    const wifi = useAuxApi().wifi
    await wifi.wifiScanWifiScanGet(true)
    await wifi.wifiSavedWifiSavedGet()
    await wifi.wifiConnectWifiConnectPost({ ssid: 'Cafe', password: 'pw' })
    await wifi.wifiForgetWifiForgetDelete('Café & Co')
    await wifi.wifiDisconnectWifiDisconnectPost()

    expect(fetch.mock.calls.map(([path, init]) => `${init?.method} ${path}`)).toEqual([
      // The scan takes no query over muon-link: the Aux client's rescan flag is dropped.
      'GET /muon-link/network/wifi/scan',
      'GET /muon-link/network/wifi/saved',
      'POST /muon-link/network/wifi/connect',
      'DELETE /muon-link/network/wifi/forget?ssid=Caf%C3%A9%20%26%20Co',
      'POST /muon-link/network/wifi/disconnect'
    ])
    expect(adapter).not.toHaveBeenCalled()
    release()
  })

  it('refreshes a sign-in about to expire before copying it, as Fluidd\'s own client does', async () => {
    const adapter = networkAdapter()
    const httpClient = useHttpClient(adapter, 'Bearer an-hour-old')
    vi.spyOn(store, 'dispatch').mockImplementation((async (type: string) => {
      if (type === 'auth/checkToken') return true
      if (type === 'auth/refreshTokens') {
        httpClient.defaults.headers.common.Authorization = 'Bearer fresh'
        return 'fresh'
      }
    }) as typeof store.dispatch)
    await pointAt('http://muon-walnut-8987.local')

    await useAuxApi().ap.apShowCredentialsWifiApShowGet()

    const call = adapter.mock.calls
      .map(([config]) => config as InternalAxiosRequestConfig)
      .find(config => config.url?.endsWith('/wifi/ap/show'))
    expect(call?.headers.get('Authorization')).toBe('Bearer fresh')
  })
})
