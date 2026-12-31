/**
 * KAN-15084: the connecting screen's bar turned for ever. After WAIT_SAYS_MS it says what "Can't reach" says, while the
 * trying goes on.
 */
import { shallowMount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue, { nextTick } from 'vue'
import { appInit } from '@/init'
import { WebSocketClient } from '@/plugins/socketClient'
import { tokenRefused } from '@/services/connection/token-refused'
import { connectionView, WAIT_SAYS_MS } from '@/services/connection/view'
import { forgetLoadingClock, loadingPage } from '@/services/control/loading-page'
import * as stopping from '@/services/control/emergency-stop'
import { bluetoothWay } from '@/services/muon-cloud/bluetooth-way'
import ConnectingScreen from '../ConnectingScreen.vue'
import { bar, hasStop } from './waiting-bar'

const token = vi.hoisted(() => vi.fn())
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { accessOneshotTokenGet: token } }))
vi.mock('@/services/flags', () => ({ controlHomeV3: () => false, helpEnabled: () => false, searchLabel: () => 'Search' }))
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/init', () => ({ appInit: vi.fn() }))
vi.mock('@/services/muon-cloud/activate', () => ({ activateCloudPrinter: vi.fn(), webTransportReopen: () => null, activationState: { switching: null, error: null } }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null, printers: [] } }))
vi.mock('@/services/muon-ble/link', () => ({ remoteRouteLabel: () => '' }))
vi.mock('@/services/people-access/identity', () => ({ connectedEndpointId: vi.fn().mockResolvedValue(null) }))
vi.mock('@/services/connection/network', () => ({ deviceOffline: () => false, offlineLine: () => '' }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => 'newt-1234',
  isForeignSlug: () => false,
  knownPrinters: () => [],
  resolveSlug: () => null,
  noteOpenStarted: vi.fn(() => 0),
  retryOverSecureName: vi.fn(async () => false),
  printerPagesState: { reason: null, notOpened: null }
}))

const LAN = 'https://newt.local'
const SOCKET = 'wss://abcdefghijklmnopqrst.muonlan.net/websocket'
const mounted: Array<{ destroy: () => void }> = []

const store = (connecting = true) => ({
  getters: { 'config/getCurrentInstance': { apiUrl: LAN }, 'config/getDisplayName': 'Newt' },
  state: Vue.observable({ socket: { connecting }, files: {}, config: { apiUrl: LAN } }),
  dispatch: vi.fn(),
  commit: vi.fn()
})
const socket = () => ({ close: vi.fn(), connect: vi.fn(), retryNow: vi.fn(), releaseTransportSocket: vi.fn() })

function screen ($socket: unknown = socket(), $store = store()) {
  const wrapper = shallowMount(ConnectingScreen, { propsData: { state: 'connecting' }, mocks: { $store, $socket } })
  mounted.push(wrapper)
  return wrapper
}
function topBar () {
  const wrapper = bar()
  mounted.push(wrapper)
  return wrapper
}
const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms)
  await nextTick()
}
const spinning = (w: ReturnType<typeof screen>) => w.find('[role="progressbar"]').exists()

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(stopping, 'openPrinter').mockImplementation(() => ({ name: 'Newt' }) as ReturnType<typeof stopping.openPrinter>)
  token.mockReset()
  tokenRefused.now = false
  Object.assign(bluetoothWay, { key: null, phase: null })
})
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.destroy()
  tokenRefused.now = false
  Object.assign(bluetoothWay, { key: null, phase: null })
  forgetLoadingClock()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('KAN-15084 the connecting screen does not wait for ever without saying so', () => {
  it('KAN-15084: the bar turns until 20 s, then "Can\'t reach" with the stop in the top bar in the same step', async () => {
    const w = screen()
    const top = topBar()
    await advance(WAIT_SAYS_MS - 100)
    expect(spinning(w)).toBe(true)
    expect(w.text()).toContain('Connecting to')
    expect(loadingPage.count).toBe(1)
    expect(hasStop(top)).toBe(false)
    await advance(100)
    expect(spinning(w)).toBe(false)
    expect(w.text()).toContain('Can\'t reach')
    expect(loadingPage.count).toBe(0)
    expect(hasStop(top)).toBe(true)
  })

  it('KAN-15084: nothing being tried is stopped, and a printer that answers at 25 s opens by itself', async () => {
    const $socket = socket()
    const $store = store()
    const facts = Vue.observable({ socketConnected: false, apiConnected: false })
    const host = mount({
      render (h) {
        const view = connectionView({ ...facts, authenticated: true, socketConnecting: true, wasConnected: false, stalled: false, printerIndependent: false, otherPrinter: false })
        return view.screen ? h(ConnectingScreen, { props: { state: view.screen } }) : h('div', { attrs: { 'data-tid': 'printer-page' } })
      }
    }, { mocks: { $store, $socket }, stubs: { PrinterStill: true, BluetoothWay: true, RouterLink: true } })
    mounted.push(host)
    await advance(25_000)
    expect(host.text()).toContain('Can\'t reach')
    for (const call of Object.values($socket)) expect(call).not.toHaveBeenCalled()
    expect($store.dispatch).not.toHaveBeenCalled()
    expect($store.commit).not.toHaveBeenCalled()
    Object.assign(facts, { socketConnected: true, apiConnected: true })
    await nextTick()
    expect(host.find('[data-tid="printer-page"]').exists()).toBe(true)
    expect(loadingPage.count).toBe(0)
  })

  it('KAN-15084: a refused token says so at once, and "Try again" asks for a new one', async () => {
    token.mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 } })
    token.mockResolvedValue({ data: { result: 't' } })
    vi.stubGlobal('WebSocket', class { readyState = 0; addEventListener () {} send () {} close () {} })
    vi.mocked(appInit).mockResolvedValue({ apiConfig: { apiUrl: LAN, socketUrl: SOCKET }, apiConnected: true, apiAuthenticated: true } as never)
    const $store = store()
    const client = new WebSocketClient({ url: SOCKET, reconnectEnabled: true, store: $store } as never)
    const w = screen(client, $store)
    await client.connect()
    await advance(0)
    expect(token).toHaveBeenCalledTimes(1)
    expect(client.retryPending).toBe(false)
    expect(w.text()).toContain('Newt asks for a sign-in')
    expect(loadingPage.count).toBe(0)
    await w.find('[data-tid="connection-try-again"]').trigger('click')
    await advance(0)
    expect(token).toHaveBeenCalledTimes(2)
    expect(tokenRefused.now).toBe(false)
    client.close()
  })

  it('KAN-15084: a Bluetooth choice under way is not written over', async () => {
    bluetoothWay.phase = 'choosing'
    const w = screen()
    const top = topBar()
    await advance(25_000)
    expect(spinning(w)).toBe(true)
    expect(loadingPage.count).toBe(1)
    expect(hasStop(top)).toBe(true)
    bluetoothWay.phase = null
    await advance(0)
    expect(w.text()).toContain('Can\'t reach')
  })
})
