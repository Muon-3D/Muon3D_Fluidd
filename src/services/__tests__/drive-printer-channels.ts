/**
 * Drives every channel by which Control talks to the open printer, with a canary in every place it keeps or takes a
 * secret, and records everything that would have left the browser (KAN-12442).
 */
import Vue from 'vue'
import { vi } from 'vitest'
import store from '@/store'
import { HttpClientPlugin } from '@/plugins/httpClient'
import { WebSocketClient } from '@/plugins/socketClient'
import { httpClientActions } from '@/api/httpClientActions'
import { createSetupClient } from '@/services/muon-setup/client'

export const CANARY = 'CANARY7f3a'
// A sign-in the store can decode, good for an hour, with the canary as its signature.
const JWT = `${btoa('{}')}.${btoa(JSON.stringify({ username: 'u', exp: Math.floor(Date.now() / 1000) + 3600 }))}.${CANARY}`

export const sent: string[] = []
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
export async function driveEverything (apiUrl: string) {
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
  await quiet(() => httpClientActions.post('/printer/emergency_stop', {}))
  return kept
}

/** Before all: the real client. Before each: nothing sent, nothing stored, and a network that answers everything. */
export function installDriver () { Vue.use(HttpClientPlugin, { store }) }

export function resetDriver () {
  sent.length = 0
  localStorage.clear()
  vi.stubGlobal('WebSocket', FakeSocket)
  Vue.$httpClient.defaults.adapter = async config => {
    record('http', config.method ?? '', config.baseURL ?? '', config.url ?? '', config.params ?? '', config.data ?? '', config.headers.toJSON())
    const result = /oneshot_token|api_key/.test(config.url ?? '') ? CANARY : { username: 'u', token: JWT, refresh_token: JWT, source: 'moonraker', users: [] }
    return { status: 200, statusText: 'OK', headers: {}, config, data: { result } }
  }
}
