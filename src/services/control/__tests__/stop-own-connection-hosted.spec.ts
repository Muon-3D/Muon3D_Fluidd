/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-14154: the stop's own connection from the hosted page: to a printer's secure name, never to a plain address.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { httpClientActions } from '@/api/httpClientActions'
import { cloudState } from '@/services/muon-cloud/state'
import { CANCEL_AFTER_MS, dismissStop, sendStop, stopState, useStopRoutes, type StopTarget } from '../emergency-stop'
import { stopRoutes } from '../stop-ways'
import { socketOf } from '../stop-socket'
import { FakeSocket, names, useFakeSockets } from './own-connection'

const page = vi.hoisted(() => ({ config: { apiUrl: '', instances: [] as Array<Record<string, unknown>>, uiSettings: { general: {} } }, cloud: [] as Array<Record<string, unknown>>, says: '' }))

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
  lanFetch: () => page.says ? Promise.resolve(new Response(JSON.stringify({ result: { endpoint_id: page.says } }))) : new Promise(() => {}),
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
  Object.assign(page, { cloud: [], says: '' })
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

  it('its secure name is proof enough: "Stopped" stays though a request there said another printer', async () => {
    page.says = 'oak'
    FakeSocket.at = url => url === SOCKET ? names('hazel') : undefined
    sendStop(target())
    await past(CANCEL_AFTER_MS)
    expect(stopState.phase).toBe('stopped')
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

  describe('the page\'s sign-in', () => {
    const REFUSED = { error: { code: -32602, message: 'Unauthorized' } }
    /** What went to the printer's own address, by its names. */
    const frames = (url = SOCKET) => FakeSocket.all.filter(s => s.url === url).flatMap(s => s.sent)
    const methods = () => frames().map(c => c.method)
    const secrets = () => FakeSocket.all.flatMap(s => s.sent).filter(c => JSON.stringify(c).includes('word'))
    const signedInAt = (apiUrl: string) => Object.assign(httpClientActions.defaults, { baseURL: apiUrl, headers: { common: { Authorization: 'Bearer word' } } })
    beforeEach(() => { signedInAt(SECURE) })

    it('goes once the printer has said it is this one, and the stop right behind it, not waiting for an answer', async () => {
      FakeSocket.at = () => method => method === 'server.connection.identify' ? undefined : names('hazel')(method)
      sendStop(target())
      await past(20)
      expect(methods()).toEqual(['server.muon.identity', 'server.connection.identify', 'printer.emergency_stop'])
      expect(frames()[1].params).toMatchObject({ access_token: 'word' })
      expect(stopState.phase).toBe('stopped')
    })

    it.each([
      ['another printer answers', names('oak', 'Oak')],
      ['an id nobody knows answers', names('new-id')],
      ['it stays silent', (method: string) => method === 'server.muon.identity' ? undefined : { result: 'ok' }],
      ['it cannot say', (method: string) => method === 'server.muon.identity' ? { error: { code: -32601, message: 'Method not found' } } : { result: 'ok' }]
    ])('never leaves where %s', async (_, says) => {
      FakeSocket.at = () => says
      sendStop(target())
      await past(CANCEL_AFTER_MS)
      expect(methods()).toContain('server.muon.identity')
      expect(secrets()).toEqual([])
      expect(stopState.phase).toBe('failed')
    })

    it('goes to a printer that refuses to say who it is at its own secure name: then it is asked again, and gets the stop', async () => {
      FakeSocket.at = () => {
        let signedIn = false
        return (method, params) => {
          if (method === 'server.connection.identify') signedIn = params?.access_token === 'word'
          return signedIn ? names('hazel')(method) : REFUSED
        }
      }
      sendStop(target())
      await past(20)
      expect(methods()).toEqual(['server.muon.identity', 'server.connection.identify', 'server.muon.identity', 'printer.emergency_stop'])
      expect(stopState.phase).toBe('stopped')
    })

    it('goes there, and another printer says it is there after all: no stop', async () => {
      cloudState.printers = [{ id: 'oak', name: 'Oak' }] as never
      FakeSocket.at = () => {
        let signedIn = false
        return method => {
          if (method === 'server.connection.identify') signedIn = true
          return signedIn ? names('oak', 'Oak')(method) : REFUSED
        }
      }
      sendStop(target())
      await past(CANCEL_AFTER_MS)
      expect(FakeSocket.stops).toEqual([])
      cloudState.printers = []
    })

    it('does not go to one that refuses at an address that is no printer\'s secure name: it gets the stop alone', async () => {
      const ELSEWHERE = 'https://printer.example.net'
      signedInAt(ELSEWHERE)
      FakeSocket.at = () => () => REFUSED
      sendStop(target({ apiUrl: ELSEWHERE }))
      await past(20)
      expect(frames('wss://printer.example.net/websocket').map(c => c.method)).toEqual(['server.muon.identity', 'printer.emergency_stop'])
      expect(secrets()).toEqual([])
    })

    it('does not go to another address of the printer', async () => {
      const OTHER = 'https://zyxwvutsrqponmlkjihg.muonlan.net'
      page.config.instances = [{ name: 'Hazel', apiUrl: OTHER, endpointId: 'hazel' }]
      FakeSocket.at = url => url === SOCKET ? undefined : names('hazel')
      sendStop(target())
      await past(20)
      expect(FakeSocket.stops).toEqual([`${OTHER.replace('https', 'wss')}/websocket`])
      expect(secrets()).toEqual([])
    })
  })
})
