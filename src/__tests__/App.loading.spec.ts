/**
 * @vitest-environment-options { "url": "http://muon3d.local/hazel-1234" }
 */
import { RouterLinkStub, shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue, { nextTick } from 'vue'
import App from '@/App.vue'
import BluetoothSetupDialog from '@/components/muon-ble/BluetoothSetupDialog.vue'
import { PAGE_AFTER_MS } from '@/services/muon-cloud/secure-tries'
import PrinterOpening from '@/components/muon-cloud/PrinterOpening.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { bluetoothWay, keyOf } from '@/services/muon-cloud/bluetooth-way'
import * as pages from '@/services/printer-pages'
import AppBar from '@/components/layout/AppBar.vue'
import NoWayLine from '@/components/layout/NoWayLine.vue'
import HeaderStop from '@/components/layout/HeaderStop.vue'
import { HttpClientPlugin } from '@/plugins/httpClient'
import { WebSocketClient } from '@/plugins/socketClient'
import { httpClientActions } from '@/api/httpClientActions'
import { moveToNormalPage, openOwnPage } from '@/services/muon-setup/arrival'
import * as stopping from '@/services/control/emergency-stop'

vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/services/printer-pages', async original => ({
  ...await original<object>(),
  activeSlug: () => 'hazel-1234',
  printerOnPage: (slug: string) => ['hazel-1234', 'oak-5678'].includes(slug) ? { kind: 'cloud', printerId: slug, slug } : null,
  resolveSlug: () => null
}))

Vue.component('RouterLink', RouterLinkStub)

const mounted: Array<{ destroy: () => void }> = []
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.destroy()
  stopping.dismissStop()
  stopping.useStopRoutes(null)
  Object.assign(bluetoothWay, { phase: null, key: null })
  pages.printerPagesState.aliases = {}
  pages.printerPagesState.looking = null
  pages.printerPagesState.missing = null
  pages.printerPagesState.notOpened = null
  cloudState.ready = false
  vi.useRealTimers()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

// App's template, creation hook and connection decisions, with just the connecting screen and the routed page drawn.
function visit ({ onReady = (ready: () => void) => ready(), width = 1280, opening = false } = {}) {
  const { render, staticRenderFns, components, created, computed, methods } = (App as any).options
  const route = Vue.observable({ name: 'Overview', path: '/hazel-1234', params: { printer: 'hazel-1234' }, meta: { frame: 'printer' } })
  const state = Vue.observable({
    config: { apiUrl: 'http://hazel.local', uiSettings: { general: {} } }, socket: { connecting: true }, files: {}, printer: { print_stats: { state: 'printing' } }
  })
  const shell = Vue.extend({
    components,
    data: () => ({
      dragState: false,
      showBanner: false,
      cardsOverBand: false,
      coveredByCamera: false,
      showTabBar: false,
      showRail: false,
      flashMessageState: null,
      customBackgroundImageStyle: {},
      fullPage: true,
      columnCount: 1,
      deletionPending: false,
      showPageHeader: false,
      showUpdateBanner: false,
      afterPrintWaitText: '',
      spoolDialogAsked: false,
      routerReady: false,
      otherPrinterRoute: opening,
      foreignPrinterRoute: false,
      managedConsoleRoute: false,
      deletionCloudView: false,
      blankedForLanguage: false,
      authenticated: true,
      socketStalled: false,
      socketConnected: false,
      apiConnected: false,
      socketConnecting: true,
      wasConnected: false
    }),
    computed: { printerFrame: computed.printerFrame, connection: computed.connection, printerIndependentRoute: computed.printerIndependentRoute },
    watch: { '$store.state.config.apiUrl': methods.onPrinterChanged },
    created: created[created.length - 1],
    methods: { onStopKey: methods.onStopKey, emergencyStop: methods.emergencyStop },
    render,
    staticRenderFns
  })
  const top = {
    extends: AppBar,
    computed: {
      phone: () => width < 600,
      printerFrame: () => true,
      sectionContext: () => ({ foreign: false }),
      authenticated: () => true,
      socketConnected: () => true,
      klippyReady: () => true,
      showUploadAndPrint: () => true,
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
    }
  }
  const app = shallowMount(shell, {
    mocks: {
      $router: {
        onReady,
        replace: async (path: string) => {
          route.path = path
          route.params.printer = path.slice(1)
        }
      },
      $route: route,
      $store: { state, getters: { 'config/getCurrentInstance': state.config, 'config/getDisplayName': 'Hazel' } },
      $socket: {},
      $globals: { HEADER_HEIGHT: 64, HEADER_HEIGHT_PHONE: 56 },
      $vuetify: { breakpoint: { mdAndUp: true } },
      $t: (key: string) => key
    },
    stubs: {
      AppBar: top,
      HeaderStop,
      NoWayLine,
      'v-app-bar': { template: '<header><slot /></header>' },
      'v-app': { template: '<div><slot /></div>' },
      'v-main': { template: '<main><slot /></main>' },
      'v-container': { template: '<div><slot /></div>' },
      'router-view': { template: '<div data-page />' },
      PrinterOpening: { extends: PrinterOpening },
      ConnectingScreen: components.ConnectingScreen
    }
  })
  mounted.push(app)
  const connect = (connected: boolean, wasConnected = connected) => app.setData({
    otherPrinterRoute: false, socketConnected: connected, apiConnected: connected, socketConnecting: !connected, wasConnected
  })
  return { app, route, state, connect, stop: () => app.find('[data-tid="header-stop"]:not([inert])').exists() }
}

describe('the printer page and its header', () => {
  it.each(['discovery', 'Bluetooth'])('keeps the stop when %s identifies a printer after another was open', async how => {
    vi.useFakeTimers()
    const learned = Vue.observable({ id: '' })
    vi.spyOn(pages, 'unsavedFor').mockImplementation(slug => slug === 'boxwood-367a' && learned.id
      ? { id: learned.id, name: 'Boxwood', secureName: null }
      : null)
    const { app, route, stop, state, connect } = visit()
    await connect(true)
    await nextTick()
    expect(stop()).toBe(true)
    const slug = 'boxwood-367a'
    route.params.printer = slug
    pages.printerPagesState.looking = slug
    await app.setData({ otherPrinterRoute: true })
    if (how === 'Bluetooth') {
      state.socket.connecting = false
      cloudState.ready = true
      pages.printerPagesState.looking = null
      pages.printerPagesState.missing = slug
      await nextTick()
      expect(app.text()).toContain('No printer called')
      await vi.advanceTimersByTimeAsync(20_000)
      Object.assign(bluetoothWay, { phase: 'connecting', key: keyOf({ name: slug, id: null }) })
      await nextTick()
    }
    expect(stop()).toBe(true)
    learned.id = 'abcd'
    if (how === 'Bluetooth') bluetoothWay.key = learned.id
    await nextTick()
    expect(stop()).toBe(true)
  })

  it('keeps the deadline and all learned identities while the same page is loading', async () => {
    vi.useFakeTimers()
    const record = Vue.observable({ id: 'first' })
    vi.spyOn(pages, 'printerOnPage').mockImplementation(slug => ({
      kind: 'cloud', slug, printerId: slug === 'renamed' ? 'first' : record.id
    }))
    pages.printerPagesState.looking = 'hazel-1234'
    const { route, stop } = visit({ opening: true })
    await nextTick()
    await vi.advanceTimersByTimeAsync(12_000)
    record.id = 'second'
    await nextTick()
    await vi.advanceTimersByTimeAsync(7999)
    expect(stop()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(stop()).toBe(true)
    route.params.printer = 'renamed'
    await nextTick()
    expect(stop()).toBe(true)
  })

  it('shows the stop beside Try again even during a background attempt', async () => {
    const { app, route, stop } = visit({ opening: true })
    await nextTick()
    expect(stop()).toBe(false)
    pages.printerPagesState.notOpened = { slug: route.params.printer, trying: true, line: 'Opening…', ask: false }
    await nextTick()
    expect(app.find('[data-tid="printer-opening-retry"]').exists()).toBe(true)
    expect(stop()).toBe(true)
    pages.printerPagesState.notOpened = null
    await nextTick()
    expect(stop()).toBe(true)
  })

  it('shows the stop beside Connect anyway while the secure connection is still trying', async () => {
    const { app, route, stop } = visit({ opening: true })
    await nextTick()
    pages.printerPagesState.notOpened = {
      slug: route.params.printer,
      trying: true,
      line: 'Opening…',
      ask: false,
      action: 'Connect anyway',
      plain: { id: route.params.printer, label: 'Hazel', hosts: [], reach: 'yes', said: null, looking: true, gaveUp: false }
    }
    await nextTick()
    expect(app.find('[data-tid="printer-opening-anyway"]').exists()).toBe(true)
    expect(app.find('[data-tid="printer-opening-stop-goes"]').exists()).toBe(true)
    expect(stop()).toBe(true)
  })

  it.each(['/', '/setup/find'])('shows the stop on the first frame opened from Bluetooth setup at %s', async path => {
    const { app, route, stop } = visit()
    Object.assign(route, { name: path === '/' ? 'Printers' : 'setup-find', path, params: {} })
    await nextTick()
    const sheet = {
      open: true,
      listPage: '/oak-5678',
      $router: {
        push: async (path: string) => {
          Object.assign(route, { name: 'Overview', path, params: { printer: path.slice(1) } })
          await app.setData({ otherPrinterRoute: true })
        }
      }
    }
    const { openPrinterPage } = (BluetoothSetupDialog as any).options.methods
    openPrinterPage.call(sheet)
    await nextTick()
    expect(sheet.open).toBe(false)
    expect(app.findComponent(PrinterOpening).exists()).toBe(true)
    expect(stop()).toBe(true)
  })

  it('shows the stop when the opening page says how to stop a printer it cannot reach', async () => {
    const none = Vue.observable({ value: false })
    stopping.useStopRoutes({
      connected: () => ({ id: 'oak' }),
      pagePrinter: () => ({ id: 'hazel', name: 'Hazel', apiUrl: 'http://hazel.local', store: null }),
      whoIsAt: async () => ({ who: 'this' }),
      ways: () => [],
      noWay: () => none.value
    })
    const { app, stop } = visit({ opening: true })
    await nextTick()
    expect(stop()).toBe(false)
    none.value = true
    await nextTick()
    expect(app.find('[data-tid="stop-no-way"]').exists()).toBe(true)
    expect(stop()).toBe(true)
  })

  it('shows the stop when Bluetooth is offered beside the spinner', async () => {
    vi.useFakeTimers()
    const { app, stop } = visit({ opening: true })
    await nextTick()
    expect(stop()).toBe(false)
    await vi.advanceTimersByTimeAsync(PAGE_AFTER_MS)
    expect(app.find('[data-tid="printer-opening-long"]').exists()).toBe(true)
    expect(stop()).toBe(true)
  })

  it.each([320, 390, 1280])('reserves the same header space while loading and after connection at %i px', async width => {
    const { app, connect, stop } = visit({ opening: true, width })
    await nextTick()
    expect(app.findComponent(PrinterOpening).exists()).toBe(true)
    expect(stop()).toBe(false)
    const finger = new Event('touchstart', { bubbles: true, cancelable: true })
    app.get('.app-header__end').element.dispatchEvent(finger)
    expect(finger.defaultPrevented).toBe(true)
    const before = app.find('header').classes()
    expect(before).toEqual(expect.arrayContaining(['app-header--stop-space', 'app-header--octagon']))
    const button = app.get('[data-tid="header-stop"]')
    expect(button.element.hasAttribute('inert')).toBe(true)
    expect(button.attributes()).toMatchObject({ tabindex: '-1', 'aria-hidden': 'true' })
    expect(button.text()).toContain('Emergency stop')
    expect((button.element as HTMLElement).style.visibility).toBe('hidden')
    await connect(true)
    expect(app.find('header').classes()).toEqual(before)
    expect(app.get('[data-tid="header-stop"]').element).toBe(button.element)
    for (const attr of ['inert', 'tabindex', 'aria-hidden']) expect(button.attributes(attr)).toBeUndefined()
    expect((button.element as HTMLElement).style.visibility).toBe('')
    expect(app.find('[data-page]').exists()).toBe(true)
    expect(stop()).toBe(true)
    await connect(false)
    expect(stop()).toBe(true)
  })

  // As in the browser: the first route is known only after the app is there, and its screens are drawn after the app itself.
  it('shows the stop as soon as the connecting screen offers Try again', async () => {
    let ready = () => {}
    const { app, stop } = visit({ onReady: later => { ready = later } })
    await nextTick()
    ready()
    await nextTick()
    expect(app.find('[data-tid="connection-try-again"]').exists()).toBe(true)
    expect(app.find('[data-tid="connection-connecting"]').exists()).toBe(true)
    expect(stop()).toBe(true)
    await nextTick()
    expect(stop()).toBe(true)
  })

  it('is still loading while waiting for a token before the socket starts', async () => {
    const client = new WebSocketClient({ url: 'ws://printer/websocket' } as never)
    mounted.push({ destroy: () => client.close() })
    vi.spyOn(httpClientActions, 'accessOneshotTokenGet').mockReturnValueOnce(new Promise(() => {}))
    const { app, stop } = visit()
    client.connect('ws://printer/websocket')
    await app.setData({ socketConnecting: false })
    expect(app.find('[data-tid="connection-connecting"]').exists()).toBe(true)
    expect(stop()).toBe(true)
  })

  it('recognizes a renamed printer by id but starts over for another id at the same address', async () => {
    vi.useFakeTimers()
    vi.spyOn(pages, 'printerOnPage').mockImplementation(slug => ({
      kind: 'local',
      slug,
      instance: {
        apiUrl: 'http://printer.local',
        socketUrl: 'ws://printer.local/websocket',
        active: true,
        name: slug,
        endpointId: slug === 'oak' ? 'abcd' : '1234'
      }
    }))
    const { route, stop } = visit({ opening: true })
    await nextTick()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(stop()).toBe(true)
    route.params.printer = 'renamed'
    await nextTick()
    expect(stop()).toBe(true)
    route.params.printer = 'oak'
    await nextTick()
    expect(stop()).toBe(false)
  })

  it('shares a deadline while looking up an alias and the original name', async () => {
    vi.useFakeTimers()
    const { app, route, stop } = visit({ opening: true })
    route.params.printer = 'alias'
    await nextTick()
    expect(app.findComponent(PrinterOpening).exists()).toBe(true)
    expect(stop()).toBe(false)
    await vi.advanceTimersByTimeAsync(12_000)
    pages.printerPagesState.aliases = { alias: 'hazel-1234' }
    route.params.printer = 'hazel-1234'
    pages.printerPagesState.looking = 'hazel-1234'
    await nextTick()
    await vi.advanceTimersByTimeAsync(7999)
    expect(stop()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(stop()).toBe(true)
    expect(app.findComponent(PrinterOpening).exists()).toBe(true)
  })

  it.each([12_000, 21_000])('continues an unsaved Bluetooth open on its new route at %i ms', async elapsed => {
    vi.useFakeTimers()
    const { app, route, stop } = visit({ opening: true })
    route.params.printer = 'unlisted'
    Object.assign(bluetoothWay, { phase: 'connecting', key: keyOf({ name: 'unlisted', id: null }) })
    await nextTick()
    expect(app.find('[data-tid="printer-opening-bluetooth"]').exists()).toBe(true)
    expect(stop()).toBe(false)
    await vi.advanceTimersByTimeAsync(elapsed)
    expect(stop()).toBe(elapsed >= 20_000)
    const opening = app.findComponent(PrinterOpening).vm as PrinterOpening
    opening.onBluetooth('opened')
    pages.printerPagesState.looking = 'hazel-1234'
    await nextTick()
    expect(route.params.printer).toBe('hazel-1234')
    expect(stop()).toBe(elapsed >= 20_000)
    await vi.advanceTimersByTimeAsync(Math.max(0, 20_000 - elapsed))
    expect(stop()).toBe(true)
    pages.printerPagesState.looking = route.params.printer = 'oak-5678'
    await nextTick()
    await vi.advanceTimersByTimeAsync(19_999)
    expect(stop()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(stop()).toBe(true)
  })

  it('keeps the original deadline through an unknown replacement while still opening', async () => {
    vi.useFakeTimers()
    const { route, stop } = visit({ opening: true })
    await nextTick()
    pages.printerPagesState.looking = route.params.printer
    await vi.advanceTimersByTimeAsync(8000)
    route.params.printer = 'unlisted'
    pages.printerPagesState.looking = 'unlisted'
    await nextTick()
    await vi.advanceTimersByTimeAsync(11999)
    expect(stop()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(stop()).toBe(true)
  })

  it('keeps the stop through a language load and a slow change of address', async () => {
    const { app, connect, state, stop } = visit()
    await connect(true)
    await nextTick()
    await app.setData({ blankedForLanguage: true })
    expect(app.find('header').exists()).toBe(false)
    state.config.apiUrl = 'https://hazel.local'
    await connect(false)
    await app.setData({ blankedForLanguage: false })
    expect(app.find('[data-tid="connection-connecting"]').exists()).toBe(true)
    expect(stop()).toBe(true)
  })

  it('counts the time spent loading a language, including a suspended tab', async () => {
    vi.useFakeTimers()
    const { app, stop } = visit({ opening: true })
    await nextTick()
    pages.printerPagesState.looking = 'hazel-1234'
    await vi.advanceTimersByTimeAsync(8000)
    await app.setData({ blankedForLanguage: true })
    await app.setData({ blankedForLanguage: false })
    expect(stop()).toBe(false)
    vi.setSystemTime(Date.now() + 12000)
    document.dispatchEvent(new Event('visibilitychange'))
    await nextTick()
    expect(stop()).toBe(true)
  })

  it('keeps the stop when Bluetooth replaces an unknown name before the chooser reports', async () => {
    const { app, route, state, stop } = visit()
    state.socket.connecting = false
    cloudState.ready = true
    pages.printerPagesState.missing = route.params.printer = 'unlisted'
    await app.setData({ otherPrinterRoute: true })
    await nextTick()
    expect(app.text()).toContain('No printer called unlisted')
    expect(stop()).toBe(true)
    Object.assign(bluetoothWay, { phase: 'connecting', key: keyOf({ name: 'unlisted', id: null }) })
    await nextTick()
    expect(app.find('[data-tid="printer-opening-bluetooth"]').exists()).toBe(true)
    route.params.printer = 'hazel-1234'
    await app.setData({ otherPrinterRoute: false })
    expect(app.findComponent(PrinterOpening).exists()).toBe(false)
    expect(stop()).toBe(true)
  })

  it('shows the stop immediately after an in-app navigation from setup', async () => {
    const { app, route, stop } = visit()
    Object.assign(route, { name: 'new-printer', path: '/printers/new/1234', params: {} })
    await nextTick()
    Object.assign(route, { name: 'Overview', path: '/hazel-1234', params: { printer: 'hazel-1234' } })
    await app.setData({ otherPrinterRoute: true })
    expect(stop()).toBe(true)
  })

  it('remembers a first token refusal when the HTTP interceptor closes the socket on logout', async () => {
    const { app, state, stop } = visit()
    const client = new WebSocketClient({ url: 'ws://printer/websocket' } as never)
    const dispatch = vi.fn((action: string) => {
      if (action === 'auth/logout') {
        client.close()
        Object.assign(app.vm.$route, { name: 'Login', path: '/login', params: {} })
      }
    })
    const previous = Vue.$httpClient
    HttpClientPlugin.install(Vue, { store: { state, dispatch } as never })
    try {
      Vue.$httpClient.defaults.baseURL = state.config.apiUrl
      Vue.$httpClient.defaults.adapter = async config => {
        throw Object.assign(new Error(), { config, isAxiosError: true, response: { status: 401, data: {} } })
      }
      await client.connect('ws://printer/websocket')
      await app.setData({ socketConnecting: false })
      expect(dispatch).toHaveBeenCalledWith('auth/logout')
      expect(app.text()).toContain('Hazel asks for a sign-in')
      expect(stop()).toBe(true)
    } finally {
      client.close()
      Vue.$httpClient = Vue.prototype.$httpClient = previous
    }
  })

  it('sends one press over every available way while loading and shows the stop immediately', async () => {
    vi.useFakeTimers()
    const sends = Array.from({ length: 3 }, () => vi.fn(async () => 'stopped' as const))
    const ways = vi.fn(() => sends.map(send => ({ send })))
    stopping.useStopRoutes({
      connected: () => ({ id: 'hazel' }),
      pagePrinter: () => undefined,
      whoIsAt: async () => ({ who: 'this' }),
      ways
    })
    const { app, stop } = visit({ opening: true })
    await nextTick()
    expect(stop()).toBe(false)
    for (const repeat of [false, true]) {
      app.vm.onStopKey(new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, repeat }))
    }
    expect(stopping.stopState.phase).toBe('sending')
    await nextTick()
    expect(stop()).toBe(true)
    await vi.advanceTimersByTimeAsync(stopping.CANCEL_AFTER_MS + 1)
    expect(ways).toHaveBeenCalledOnce()
    for (const send of sends) expect(send).toHaveBeenCalledOnce()
  })

  it('shows a refused first token before the socket has started connecting', async () => {
    const client = new WebSocketClient({ url: 'ws://printer/websocket' } as never)
    mounted.push({ destroy: () => client.close() })
    vi.spyOn(httpClientActions, 'accessOneshotTokenGet').mockRejectedValueOnce({ isAxiosError: true, response: { status: 401 } })
    const { app, state, stop } = visit()
    state.socket.connecting = false
    const token = client.connect('ws://printer/websocket')
    await app.setData({ socketConnecting: false })
    await token
    await nextTick()
    expect(app.text()).toContain('Hazel asks for a sign-in')
    expect(stop()).toBe(true)
    client.close()
    await nextTick()
    expect(app.text()).not.toContain('asks for a sign-in')
  })

  it('has no stop while another printer is opened from an open one', async () => {
    const { app, connect, route, stop } = visit()
    await connect(true)
    await nextTick()
    expect(stop()).toBe(true)
    route.path = '/oak-5678'
    route.params.printer = 'oak-5678'
    await app.setData({ otherPrinterRoute: true })
    expect(app.findComponent(PrinterOpening).exists()).toBe(true)
    expect(stop()).toBe(false)
    await nextTick()
    expect(stop()).toBe(false)
  })

  it('keeps the stop through a drop during a print and the switch that follows', async () => {
    const { app, connect, state, stop } = visit()
    await connect(true)
    await connect(false, true)
    expect(app.find('[data-page]').classes()).toContain('muon-stale')
    expect(state.printer.print_stats.state).toBe('printing')
    expect(stop()).toBe(true)
    state.config.apiUrl = 'http://192.168.1.20'
    await nextTick()
    expect(app.find('[data-tid="connection-connecting"]').exists()).toBe(true)
    expect(stop()).toBe(true)
  })

  it('keeps the stop when moving to a better address until another printer opens', async () => {
    const { app, connect, route, state, stop } = visit()
    await connect(true)
    state.config.apiUrl = 'https://hazel.local'
    await connect(false, true)
    expect(stop()).toBe(true)
    route.path = '/oak-5678'
    route.params.printer = 'oak-5678'
    await app.setData({ otherPrinterRoute: true })
    expect(stop()).toBe(false)
  })

  it('keeps a stop already shown on an unreachable screen when trying again', async () => {
    const { app, stop } = visit()
    await app.setData({ socketConnecting: false })
    expect(stop()).toBe(true)
    await app.setData({ socketConnecting: true })
    expect(stop()).toBe(true)
  })

  it('keeps the stop after an answer is dismissed during the first connection', async () => {
    const { stop } = visit({ opening: true })
    await nextTick()
    expect(stop()).toBe(false)
    stopping.stopState.phase = 'failed'
    await nextTick()
    expect(stop()).toBe(true)
    stopping.dismissStop()
    await nextTick()
    expect(stop()).toBe(true)
  })

  it.each(['openOwnPage', 'moveToNormalPage'])('%s keeps the stop from the first connecting screen for one load', async method => {
    const go = vi.fn()
    const location = { href: 'http://muon3d.local/setup', assign: go, replace: go }
    const printer = { name: 'Hazel', suffix: '1234' }
    if (method === 'openOwnPage') openOwnPage(printer, location)
    else await moveToNormalPage(printer, () => true, location, async () => new Response())
    expect(go).toHaveBeenCalledWith(window.location.href)
    const first = visit({ opening: true })
    await nextTick()
    expect(first.stop()).toBe(true)
    first.app.destroy()
    const again = visit({ opening: true })
    await nextTick()
    expect(again.stop()).toBe(false)
  })
})
