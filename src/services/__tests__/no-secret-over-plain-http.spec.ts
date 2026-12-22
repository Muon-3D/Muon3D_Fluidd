/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: from the https page, no secret ever leaves for a printer at a plain http address. A canary is planted in
 * every place Control keeps or takes one, every channel that talks to a printer is driven, and everything that would
 * have left the browser is searched for it. The same run against a secure name must find it, or the search proves nothing.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import store from '@/store'
import { HttpClientPlugin } from '@/plugins/httpClient'
import { WebSocketClient } from '@/plugins/socketClient'
import { httpClientActions } from '@/api/httpClientActions'
import { createSetupClient } from '@/services/muon-setup/client'
import { carriesSecret, plainAddress } from '../printer-credentials'

const CANARY = 'CANARY7f3a'
const PLAIN = 'http://192.168.137.177'
const SECURE = 'https://abcdefghijklmnopqrst.muonlan.net'
// A sign-in the store can decode, good for an hour, with the canary as its signature.
const JWT = `${btoa('{}')}.${btoa(JSON.stringify({ username: 'u', exp: Math.floor(Date.now() / 1000) + 3600 }))}.${CANARY}`

const sent: string[] = []
const record = (channel: string, ...parts: unknown[]) => {
  sent.push(`${channel} ${parts.map(p => typeof p === 'string' ? p : JSON.stringify(p)).join(' ')}`)
}

class FakeSocket {
  static last: FakeSocket
  readyState = 1
  constructor (url: string) { record('ws-open', url); FakeSocket.last = this }
  addEventListener () {}
  send (text: string) { record('ws-send', text) }
  close () {}
}

/** Drives everything that talks to the printer at `apiUrl`, with the canary wherever a secret can be. */
async function driveEverything (apiUrl: string) {
  const quiet = (work: () => unknown) => Promise.resolve().then(work).catch(() => {})
  const http = Vue.$httpClient
  http.defaults.baseURL = apiUrl
  await store.dispatch('config/onInitApiConfig', { apiUrl, socketUrl: `${apiUrl.replace(/^http/, 'ws')}/websocket` })
  const keys = store.getters['config/getTokenKeys'] as Record<string, string>
  localStorage.setItem(keys['user-token'], JWT)
  localStorage.setItem(keys['refresh-token'], JWT)
  await quiet(() => store.dispatch('auth/initAuth'))
  const kept = [localStorage.getItem(keys['user-token']), localStorage.getItem(keys['refresh-token'])]

  // A header left by the printer open before this one.
  http.defaults.headers.common.Authorization = `Bearer ${JWT}`
  await quiet(() => http.get('/server/info'))
  await quiet(() => http.get('/server/info', { params: { token: CANARY }, headers: { 'X-Api-Key': CANARY } }))
  await quiet(() => http.get(`${apiUrl}/server/files/gcodes/a.gcode?token=${CANARY}`))
  await quiet(() => httpClientActions.accessLoginPost('u', CANARY))
  await quiet(() => httpClientActions.accessRefreshJwtPost(CANARY))
  await quiet(() => httpClientActions.accessUserPost('u', CANARY))
  await quiet(() => httpClientActions.accessUserPasswordPost(CANARY, CANARY))
  await quiet(() => store.dispatch('auth/login', { username: 'u', password: CANARY, source: 'moonraker' }))
  await quiet(() => store.dispatch('auth/refreshTokens'))
  await quiet(() => store.dispatch('auth/checkTrust'))
  await quiet(() => store.dispatch('auth/addUser', { username: 'u', password: CANARY }))

  // The Aux API: Wi-Fi and hotspot keys.
  const { setAuxApiBasePath, useAuxApi } = await import('@/aux_api/useAuxApi')
  setAuxApiBasePath(apiUrl)
  await Vue.nextTick()
  http.defaults.headers.common.Authorization = `Bearer ${JWT}`
  await quiet(() => useAuxApi().wifi.wifiConnectWifiConnectPost({ ssid: 'Home', password: CANARY }))
  await quiet(() => useAuxApi().apChange({ ssid: 'Muon', password: CANARY }))

  // First set-up from the hosted page.
  const setup = createSetupClient({
    origin: apiUrl,
    fetchImpl: (async (url: string, init?: RequestInit) => { record('setup', url, init?.body ?? ''); return new Response('{"result":{}}') }) as typeof fetch
  })
  await quiet(() => setup.post('network', { ssid: 'Home', psk: CANARY }))

  // The download link, with its one-time token.
  const { default: FilesMixin } = await import('@/mixins/files')
  const files = (FilesMixin as unknown as { options: { methods: Record<string, (...a: unknown[]) => unknown> } }).options.methods
  await quiet(async () => record('link', await files.createFileUrlWithToken.call({ apiUrl, isTrustedUser: false, createFileUrl: files.createFileUrl }, 'a.gcode', 'gcodes')))

  // The socket: its address, and what is asked on it.
  const socket = new WebSocketClient({ url: '', store: { state: { socket: {}, files: {}, config: { apiUrl } }, dispatch: vi.fn(), commit: vi.fn() } } as never)
  await socket.connect(`${apiUrl.replace(/^http/, 'ws')}/websocket`)
  socket.emit('access.post_user', { params: { username: 'u', password: CANARY } } as never)
  socket.emit('server.connection.identify', { params: { client_name: 'c', access_token: CANARY } } as never)
  socket.emit('server.database.post_item', { params: { namespace: 'x', value: { wifi: { psk: CANARY } } } } as never)
  socket.emit('printer.emergency_stop')
  await quiet(() => httpClientActions.post('/printer/emergency_stop'))
  return kept
}

beforeAll(() => { Vue.use(HttpClientPlugin, { store }) })

beforeEach(() => {
  sent.length = 0
  localStorage.clear()
  vi.stubGlobal('WebSocket', FakeSocket)
  Vue.$httpClient.defaults.adapter = async config => {
    record('http', config.method ?? '', config.baseURL ?? '', config.url ?? '', config.params ?? '', config.data ?? '', config.headers.toJSON())
    const result = /oneshot_token|api_key/.test(config.url ?? '') ? CANARY : { username: 'u', token: JWT, refresh_token: JWT, source: 'moonraker', users: [] }
    return { status: 200, statusText: 'OK', headers: {}, config, data: { result } }
  }
})

describe('a printer at a plain address, from the https page', () => {
  it('is sent no password, stored sign-in, key or one-time code, by any channel; and can still be stopped', async () => {
    const kept = await driveEverything(PLAIN)
    expect(sent.filter(s => s.includes(CANARY))).toEqual([])
    // Nor is a sign-in kept for an address it can never be sent to.
    expect(kept).toEqual([null, null])
    expect(sent.filter(s => s.includes('emergency_stop')).map(s => s.split(' ')[0])).toEqual(['ws-send', 'http'])
    // What needs no secret still goes.
    expect(sent.some(s => s.startsWith('http get') && s.includes('/server/info'))).toBe(true)
    expect(sent.some(s => s.startsWith('ws-open ws://192.168.137.177/websocket'))).toBe(true)
  })

  it('the search is real: over a secure name every one of those channels does carry it', async () => {
    await driveEverything(SECURE)
    for (const channel of ['http post', 'http get', 'setup', 'link', 'ws-open', 'ws-send']) {
      expect(sent.some(s => s.startsWith(channel) && s.includes(CANARY)), channel).toBe(true)
    }
  })
})

describe('what is a plain address, and what is a secret', () => {
  it('http and ws from an https page, never loopback, Muon3D\'s own route or an encrypted one', () => {
    for (const url of [PLAIN, 'ws://muon-ferret-80ed.local/websocket', 'http://[fd00::1]/']) expect(plainAddress(url), url).toBe(true)
    for (const url of [SECURE, 'wss://x.muonlan.net', 'https://muon-cloud.invalid', 'http://localhost:7125', 'http://127.0.0.1', '', null, '/server/info']) expect(plainAddress(url), String(url)).toBe(false)
    // A printer's own http page has its own rules: its set-up takes a Wi-Fi key.
    expect(plainAddress(PLAIN, { protocol: 'http:', href: 'http://192.168.137.177/' })).toBe(false)
  })

  it('by name, at any depth, in objects, JSON text, forms and queries; not in ordinary requests', () => {
    const form = new FormData()
    form.append('password', 'x')
    for (const v of [{ password: 'x' }, { a: [{ psk: 'x' }] }, '{"refresh_token":"x"}', form, new URLSearchParams('token=x'), { access_token: 'x' }, { api_key: 'x' }, { claim: 'x' }]) expect(carriesSecret(v)).toBe(true)
    for (const v of [{ password: '' }, { password: undefined }, { script: 'G28' }, { filename: 'password.gcode' }, 'password=x', null, { ssid: 'Home' }, { tokens: { a: 1 } }]) expect(carriesSecret(v)).toBe(false)
  })
})
