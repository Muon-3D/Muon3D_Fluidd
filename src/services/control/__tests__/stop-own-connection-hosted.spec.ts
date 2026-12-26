/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-14154: the stop's own connection from the hosted page: to a printer's secure name, never to a plain address.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { httpClientActions } from '@/api/httpClientActions'
import { CANCEL_AFTER_MS, dismissStop, sendStop, stopState, useStopRoutes, type StopTarget } from '../emergency-stop'
import { stopRoutes } from '../stop-ways'
import { socketOf } from '../stop-socket'
import { FakeSocket, names, useFakeSockets } from './own-connection'

const page = vi.hoisted(() => ({ config: { apiUrl: '', instances: [] as Array<Record<string, unknown>>, uiSettings: { general: {} } }, cloud: [] as Array<Record<string, unknown>> }))

vi.mock('@/store', () => ({
  default: { state: { config: page.config, socket: {} }, getters: { get 'config/getInstances' () { return page.config.instances } }, commit: () => {}, dispatch: async () => {} }
}))
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/services/printer-pages', () => ({ plainHostsOnPage: (): string[] => [] }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverMuonIdentity: () => new Promise(() => {}), printerEmergencyStop: async (): Promise<undefined> => undefined } }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { defaults: { baseURL: '', headers: { common: {} } }, get: () => new Promise(() => {}), post: () => new Promise(() => {}) } }))
vi.mock('@/services/muon-cloud/state', () => ({
  cloudState: { activePrinterId: null, printers: [], config: null, account: null },
  heldConnection: (): null => null,
  accessForStop: () => new Promise(() => {})
}))
vi.mock('@/services/muon-cloud/discovery', () => ({
  discoveryState: { get cloud () { return page.cloud }, found: [] },
  refreshCloudNearby: () => new Promise(() => {}),
  lanAddresses: (): string[] => [],
  lanFetch: () => new Promise(() => {}),
  localNetworkPermission: async () => 'granted'
}))
vi.mock('@/services/muon-cloud/endpoint-hooks', () => ({ cloudRouteOpen: () => false }))
vi.mock('@/services/muon-cloud/known-addresses', () => ({ knownAddresses: () => ['192.168.1.20'] }))
vi.mock('@/services/muon-ble/link', () => ({ backgroundBluetoothFor: () => false, wantsBluetoothFor: () => false }))

const SECURE = 'https://abcdefghijklmnopqrst.muonlan.net'
const SOCKET = 'wss://abcdefghijklmnopqrst.muonlan.net/websocket'
const target = (over: Partial<StopTarget> = {}): StopTarget => ({ id: 'hazel', apiUrl: SECURE, name: 'Hazel', store: null, ...over })
const past = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const before = Vue.$socket

beforeEach(() => {
  vi.useFakeTimers()
  useFakeSockets()
  Object.assign(page, { cloud: [] })
  page.config.instances = []
  Object.assign(httpClientActions.defaults, { baseURL: '', headers: { common: {} } })
  Vue.$socket = { connection: null, retryNow: vi.fn() } as never
  useStopRoutes(stopRoutes)
})
afterEach(async () => {
  await past(CANCEL_AFTER_MS)
  dismissStop()
  useStopRoutes(null)
  Vue.$socket = before
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('from the hosted page', () => {
  it('KAN-14154: a press reaches the printer at its secure name and is confirmed while no request is answered', async () => {
    FakeSocket.at = url => url === SOCKET ? names('hazel') : undefined
    let outcome = ''
    sendStop(target()).then(o => { outcome = o })
    await past(20)
    expect(outcome).toBe('stopped')
    expect(stopState.phase).toBe('stopped')
    expect(FakeSocket.stops).toEqual([SOCKET])
  })

  it('goes to the secure name the nearby list has, where the printer is only known by its id', async () => {
    page.cloud = [{ printerId: 'hazel', name: 'Hazel', localAddrs: ['192.168.1.20'], secureName: 'abcdefghijklmnopqrst.muonlan.net' }]
    FakeSocket.at = url => url === SOCKET ? names('hazel') : undefined
    sendStop(target({ apiUrl: '' }))
    await past(20)
    expect(FakeSocket.stops).toEqual([SOCKET])
  })

  it('opens none to a plain address, whatever is known or listed', async () => {
    page.config.instances = [{ name: 'Hazel', apiUrl: 'http://hazel.local', endpointId: 'hazel' }]
    page.cloud = [{ printerId: 'hazel', name: 'Hazel', localAddrs: ['192.168.1.20'] }]
    sendStop(target({ apiUrl: 'http://192.168.1.20' }))
    await past(CANCEL_AFTER_MS)
    expect(FakeSocket.all).toEqual([])
    expect(socketOf('http://192.168.1.20')).toBeNull()
  })

  it('carries the page\'s sign-in where the page already sends it, and tells no other address', async () => {
    const OTHER = 'https://zyxwvutsrqponmlkjihg.muonlan.net'
    Object.assign(httpClientActions.defaults, { baseURL: SECURE, headers: { common: { Authorization: 'Bearer word' } } })
    page.config.instances = [{ name: 'Hazel', apiUrl: OTHER, endpointId: 'hazel' }]
    // It takes the stop only from someone signed in.
    FakeSocket.at = () => {
      let signedIn = false
      return (method, params) => {
        if (method === 'server.connection.identify') {
          signedIn = params?.access_token === 'word'
          return { result: {} }
        }
        return method === 'server.muon.identity' || signedIn ? names('hazel')(method) : { error: { code: -32602, message: 'Unauthorized' } }
      }
    }
    sendStop(target())
    await past(50)
    expect(stopState.phase).toBe('stopped')
    const said = (url: string) => FakeSocket.all.filter(s => s.url === url).flatMap(s => s.sent)
    expect(said(SOCKET).map(c => c.method)).toContain('server.connection.identify')
    expect(JSON.stringify(said(`${OTHER.replace('https', 'wss')}/websocket`))).not.toContain('word')
  })
})
