import Vue from 'vue'
import { mount, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localSession } from '@/services/muon-cloud/local-session'
import { useStopRoutes } from '@/services/control/emergency-stop'
import { stopRoutes } from '@/services/control/stop-ways'
import CloudAccountMenu from '@/components/muon-cloud/CloudAccountMenu.vue'
import AppBar from '../AppBar.vue'
import HeaderStop from '../HeaderStop.vue'
import StopMenu from '../StopMenu.vue'
import ConnectingScreen from '../ConnectingScreen.vue'
import { noSocketOpens } from '../../../../tests/unit/nothing-answers'

// The stop's own connection has its tests in stop-own-connection.spec.ts. Here none opens.
noSocketOpens()

// KAN-13215: the no-access screen under the real top bar. Exactly one stop, and a press on it goes to that printer's
// address at once, with the sign-in the page has for it.

const LAN = 'http://newt.local'
const STOP = `${LAN}/printer/emergency_stop`

const m = vi.hoisted(() => {
  const store = {
    state: { config: { apiUrl: 'http://newt.local', instances: [], uiSettings: { general: {} } }, socket: { connecting: false, connectionId: 1 } },
    getters: {
      'config/getHostConfig': { hosted: false },
      'config/getCurrentInstance': { apiUrl: 'http://newt.local' },
      'config/getDisplayName': 'Newt',
      'config/getInstances': [],
      'auth/getCurrentUser': null as null | { username: string }
    }
  }
  return { store, route: { path: '/newt-1234', params: {} as Record<string, string>, meta: {} }, lanFetch: vi.fn(), post: vi.fn(), socket: vi.fn(), identity: vi.fn() }
})
vi.mock('@/store', () => ({ default: m.store }))
vi.mock('@/router', () => ({ default: { currentRoute: m.route } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerEmergencyStop: m.socket } }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { post: m.post, defaults: { baseURL: 'http://newt.local', headers: { common: {} } } } }))
vi.mock('@/init', () => ({ appInit: vi.fn() }))
vi.mock('@/services/flags', () => ({ controlHomeV3: () => false, helpEnabled: () => false, searchLabel: () => 'Search' }))
vi.mock('@/services/muon-cloud/activate', () => ({ activateCloudPrinter: vi.fn(), activationState: { switching: null, checking: null, error: null } }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null, printers: [], config: null }, heldConnection: async () => null, accessForStop: vi.fn() }))
vi.mock('@/services/muon-cloud/discovery', () => ({ discoveryState: { cloud: [], found: [] }, refreshCloudNearby: async () => {}, lanFetch: m.lanFetch, localNetworkPermission: async () => 'granted' }))
vi.mock('@/services/muon-cloud/endpoint-hooks', async original => ({ ...await original<object>(), cloudRouteOpen: () => false }))
vi.mock('@/services/muon-cloud/identity-check', () => ({ verifyLocalIdentity: m.identity }))
vi.mock('@/services/muon-cloud/known-addresses', () => ({ knownAddresses: () => [] }))
vi.mock('@/services/muon-ble/link', () => ({ backgroundBluetoothFor: () => false, wantsBluetoothFor: () => false, remoteRouteLabel: () => '' }))
vi.mock('@/services/people-access/identity', () => ({ connectedEndpointId: async () => null }))
vi.mock('@/services/connection/network', () => ({ deviceOffline: () => false, offlineLine: () => '' }))
vi.mock('@/services/recovery/nearby-stop', () => ({ nearbyStopOffered: async () => true }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => 'newt-1234',
  isActiveSlug: () => true,
  isForeignSlug: () => false,
  plainHostsOnPage: (): string[] => [],
  resolveSlug: () => null,
  pageTarget: () => ({ target: null, lost: false }),
  unsavedFor: () => null,
  knownPrinters: () => [],
  noteOpenStarted: vi.fn(),
  retryOverSecureName: vi.fn(),
  printerPagesState: { reason: null }
}))

const flush = () => new Promise(resolve => setTimeout(resolve, 20))

/** The bar as the app draws it, with the real octagon; its other parts are stand-ins. */
function bar (phone: boolean, printerFrame: boolean) {
  return shallowMount(AppBar, {
    computed: {
      phone: () => phone,
      printerFrame: () => printerFrame,
      sectionContext: () => ({ foreign: false }),
      authenticated: () => false,
      socketConnected: () => false,
      klippyReady: () => false,
      showUploadAndPrint: () => false,
      enableKeyboardShortcuts: () => true,
      topNavPowerToggle: () => null,
      inLayout: () => false,
      printerPrinting: () => false,
      printerPaused: () => false,
      uploadTooltip: () => '',
      gcodeAccept: () => '',
      places: () => [],
      placeName: () => 'Printers',
      onLibrary: () => false,
      onHome: () => false
    },
    mocks: {
      $store: m.store,
      $route: m.route,
      $globals: { HEADER_HEIGHT: 64, HEADER_HEIGHT_PHONE: 56 },
      $tc: (key: string) => key,
      $t: (key: string) => key,
      $vuetify: { breakpoint: { mdAndUp: true } }
    },
    stubs: {
      HeaderStop,
      CloudSuiteSelector: true,
      'v-app-bar': { template: '<header><slot /></header>' },
      'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }
    }
  })
}

const screen = () => mount(ConnectingScreen, {
  propsData: { state: 'unreachable' },
  mocks: { $store: m.store, $route: m.route, $socket: {} },
  stubs: { PrinterAccessRequest: true, PrinterThumb: true, RouterLink: true, StopMenu: true }
})

type Bar = ReturnType<typeof bar>

/** Every stop offered on the two together, as the way to press it. */
function offered (top: Bar, under: ReturnType<typeof screen> | null): Array<() => unknown> {
  const account = top.findComponent(CloudAccountMenu)
  return [
    ...(top.find('[data-tid="header-stop"]').exists() ? [() => top.find('[data-tid="header-stop"]').trigger('click')] : []),
    ...top.findAllComponents(StopMenu).wrappers.map(w => () => w.props('aim')()()),
    ...(account.exists() && account.props('stopNameOf') ? [() => account.props('aimStop')!()()] : []),
    ...(under?.find('[data-tid="nearby-stop"]').exists() ? [() => {}] : [])
  ]
}

const OWN = { path: '/newt-1234', params: { printer: 'newt-1234' }, meta: {} }
const SETTINGS = { path: '/settings', params: {}, meta: { printerIndependent: true } }

beforeEach(() => {
  // An older printer: it answers that it can't say who it is.
  m.identity.mockResolvedValue({ verdict: 'unknown', cannot: true })
  useStopRoutes(stopRoutes)
  m.lanFetch.mockResolvedValue(new Response(JSON.stringify({ result: 'ok' })))
  m.post.mockResolvedValue({ status: 401, data: null })
  // The answer takes a moment, as over a network: the other ways have gone by then.
  m.socket.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve('ok'), 5)))
  ;(Vue as any).$socket = { connection: { readyState: 1 }, retryNow: vi.fn() }
  m.store.getters['auth/getCurrentUser'] = null
})

afterEach(() => {
  localSession.refused = null
  useStopRoutes(null)
  delete (Vue as any).$socket
  vi.clearAllMocks()
})

describe('KAN-13215 the stop on the no-access screen', () => {
  const places = [
    ['its own page', OWN, true],
    ['another page with it open behind', SETTINGS, false]
  ] as const

  it.each([
    // Refused, approval asked for and waiting, and access taken away while the page was open: the same refusal.
    ['refused, the printer named', { apiUrl: LAN, printerId: 'newt' }],
    ['refused, the printer not named (approval pending, access withdrawn)', { apiUrl: LAN, printerId: null }]
  ])('%s: one stop everywhere, sent at once to that address as for the open printer', async (_case, refusal) => {
    for (const [, route, printerFrame] of places) {
      for (const phone of [false, true]) {
        vi.clearAllMocks()
        m.identity.mockResolvedValue({ verdict: 'unknown', cannot: true })
        m.lanFetch.mockResolvedValue(new Response(JSON.stringify({ result: 'ok' })))
        Object.assign(m.route, route)
        localSession.refused = { ...refusal }
        const top = bar(phone, printerFrame)
        const under = screen()
        await flush()
        const stops = offered(top, under)
        expect(stops).toHaveLength(1)
        await stops[0]()
        await flush()
        expect(m.lanFetch).toHaveBeenCalledWith(STOP, expect.objectContaining({ method: 'POST', credentials: 'omit' }))
        // The page's own client and its open socket carry it too.
        expect(m.socket).toHaveBeenCalled()
        expect(m.post).toHaveBeenCalled()
        top.destroy()
        under.destroy()
      }
    }
  })

  it.each([
    ['signed out', null],
    ['a wrong password (still signed out, its login refused)', { username: '_TRUSTED_USER_' }]
  ])('%s, with no refusal: one stop, and it reaches the printer', async (_case, user) => {
    m.store.getters['auth/getCurrentUser'] = user
    // Nothing is connected for someone not signed in.
    ;(Vue as any).$socket.connection.readyState = 3
    for (const [, route, printerFrame] of places) {
      for (const phone of [false, true]) {
        vi.clearAllMocks()
        m.lanFetch.mockResolvedValue(new Response(JSON.stringify({ result: 'ok' })))
        m.post.mockResolvedValue({ status: 401, data: null })
        // As the real one does with no open socket: nothing was sent.
        m.socket.mockResolvedValue(undefined)
        Object.assign(m.route, route)
        const top = bar(phone, printerFrame)
        const stops = offered(top, null)
        expect(stops).toHaveLength(1)
        await stops[0]()
        await flush()
        expect(m.lanFetch).toHaveBeenCalledWith(STOP, expect.objectContaining({ method: 'POST', credentials: 'omit' }))
        top.destroy()
      }
    }
  })

  it.each([
    ['an id the refusal names, and another printer at the address: the first stop has gone, and once', 'older', { verdict: 'mismatch', foundId: 'newt', foundName: 'Newt' }],
    ['no id yet', null, { verdict: 'unknown' }]
  ])('%s', async (_case, printerId, identity) => {
    // Even an answer heard at once does not take the first stop away.
    m.identity.mockResolvedValue(identity)
    Object.assign(m.route, OWN)
    localSession.refused = { apiUrl: LAN, printerId }
    const top = bar(false, true)
    await offered(top, null)[0]()
    await flush()
    const stops = m.lanFetch.mock.calls.filter(c => c[0] === STOP)
    expect(stops).toHaveLength(1)
    top.destroy()
  })
})
