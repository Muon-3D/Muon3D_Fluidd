/**
 * @vitest-environment-options { "url": "http://muon3d.local/hazel-1234" }
 */
import { RouterLinkStub, shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue, { nextTick } from 'vue'
import App from '@/App.vue'
import { bar, hasStop } from '@/components/layout/__tests__/waiting-bar'
import { forgetLoadingClock, loadingPage, onLoadingPage } from '@/services/control/loading-page'
import { beingOpened } from '@/services/connection/being-opened'
import { moveToNormalPage, openOwnPage } from '@/services/muon-setup/arrival'
import * as stopping from '@/services/control/emergency-stop'

vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/services/printer-pages', async original => ({
  ...await original<object>(),
  activeSlug: () => 'hazel-1234',
  resolveSlug: () => null
}))

Vue.component('RouterLink', RouterLinkStub)

const mounted: Array<{ destroy: () => void }> = []
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.destroy()
  stopping.stopState.phase = 'idle'
  Object.assign(beingOpened, { load: 0, token: false })
  loadingPage.pageStands = false
  forgetLoadingClock()
  sessionStorage.clear()
  vi.restoreAllMocks()
})

// App's template, creation hook and connection decisions, with just the connecting screen and the routed page drawn.
function visit (onReady = (ready: () => void) => ready()) {
  const { render, staticRenderFns, components, created, computed, methods } = (App as any).options
  const route = Vue.observable({ name: 'Overview', path: '/hazel-1234', params: { printer: 'hazel-1234' }, meta: { frame: 'printer' } })
  const state = Vue.observable({
    config: { apiUrl: 'http://hazel.local' }, socket: { connecting: true }, files: {}, printer: { print_stats: { state: 'printing' } }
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
      otherPrinterRoute: false,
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
    computed: { printerFrame: computed.printerFrame, connection: computed.connection, pageStands: computed.pageStands, printerIndependentRoute: computed.printerIndependentRoute },
    watch: { '$store.state.config.apiUrl': methods.onPrinterChanged },
    created: created[created.length - 1],
    render,
    staticRenderFns
  })
  const app = shallowMount(shell, {
    mocks: {
      $router: { onReady },
      $route: route,
      $store: { state, getters: { 'config/getCurrentInstance': state.config, 'config/getDisplayName': 'Hazel' } },
      $socket: {},
      $t: (key: string) => key
    },
    stubs: {
      'v-app': { template: '<div><slot /></div>' },
      'v-main': { template: '<main><slot /></main>' },
      'v-container': { template: '<div><slot /></div>' },
      'router-view': { template: '<div data-page />' },
      ConnectingScreen: components.ConnectingScreen
    }
  })
  mounted.push(app)
  vi.spyOn(stopping, 'openPrinter').mockReturnValue({ name: 'Hazel' } as ReturnType<typeof stopping.openPrinter>)
  const top = bar(route)
  mounted.push(top)
  const connect = (connected: boolean, wasConnected = connected) => app.setData({
    socketConnected: connected, apiConnected: connected, socketConnecting: !connected, wasConnected
  })
  return { app, route, state, connect, stop: () => hasStop(top) }
}

describe('KAN-15082 the printer page and its header', () => {
  it('the page takes over before the connecting screen leaves and keeps its stop on a new connection', async () => {
    const { app, connect, stop } = visit()
    await nextTick()
    expect(app.find('[data-tid="connection-connecting"]').exists()).toBe(true)
    expect(stop()).toBe(false)
    const handover = connect(true)
    expect(loadingPage.count).toBe(1)
    expect(onLoadingPage()).toBe(false)
    await handover
    expect(app.find('[data-page]').exists()).toBe(true)
    expect(loadingPage.count).toBe(0)
    expect(stop()).toBe(true)
    await connect(false)
    expect(loadingPage.count).toBe(1)
    expect(stop()).toBe(true)
  })

  // As in the browser: the first route is known only after the app is there, and its screens are drawn after the app itself.
  it('has no stop while the first connection is made, once the first route is known', async () => {
    let ready = () => {}
    const { app, stop } = visit(later => { ready = later })
    await nextTick()
    expect(loadingPage.count).toBe(0)
    ready()
    await nextTick()
    expect(app.find('[data-tid="connection-connecting"]').exists()).toBe(true)
    expect(stop()).toBe(false)
    await nextTick()
    expect(stop()).toBe(false)
  })

  it.each([['its printer is loaded', { load: 1 }], ['its token is asked for', { token: true }]])('is connecting, with no stop, while %s, before there is a socket', async (_, step) => {
    Object.assign(beingOpened, step)
    const { app, stop } = visit()
    await app.setData({ socketConnecting: false })
    expect(app.find('[data-tid="connection-connecting"]').exists()).toBe(true)
    expect(stop()).toBe(false)
    app.setData({ socketConnecting: true })
    Object.assign(beingOpened, { load: 0, token: false })
    await nextTick()
    await nextTick()
    expect(stop()).toBe(false)
  })

  it('has no stop while another printer is opened from an open one', async () => {
    const { app, connect, route, stop } = visit()
    await connect(true)
    await nextTick()
    expect(stop()).toBe(true)
    route.path = '/oak-5678'
    route.params.printer = 'oak-5678'
    await connect(false)
    expect(app.find('[data-tid="connection-connecting"]').exists()).toBe(true)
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
    const { connect, route, state, stop } = visit()
    await connect(true)
    state.config.apiUrl = 'https://hazel.local'
    await connect(false, true)
    expect(loadingPage.count).toBe(1)
    expect(stop()).toBe(true)
    route.path = '/oak-5678'
    route.params.printer = 'oak-5678'
    await nextTick()
    expect(stop()).toBe(false)
  })

  it('keeps a stop already shown on an unreachable screen when trying again', async () => {
    const { app, stop } = visit()
    await app.setData({ socketConnecting: false })
    expect(stop()).toBe(true)
    await app.setData({ socketConnecting: true })
    expect(loadingPage.count).toBe(1)
    expect(stop()).toBe(true)
  })

  it('keeps the stop after an answer is dismissed during the first connection', async () => {
    const { stop } = visit()
    await nextTick()
    expect(stop()).toBe(false)
    stopping.stopState.phase = 'failed'
    await nextTick()
    expect(stop()).toBe(true)
    stopping.stopState.phase = 'idle'
    await nextTick()
    expect(stop()).toBe(true)
  })

  it.each(['openOwnPage', 'moveToNormalPage'])('%s keeps the stop from the first connecting screen for one load', async method => {
    const go = vi.fn()
    const location = { href: 'http://muon3d.local/setup', assign: go, replace: go }
    const printer = { name: 'Hazel', suffix: '1234' }
    if (method === 'openOwnPage') openOwnPage(printer, location)
    else await moveToNormalPage(printer, location, async () => new Response())
    expect(go).toHaveBeenCalledWith(window.location.href)
    const first = visit()
    await nextTick()
    expect(loadingPage.count).toBe(1)
    expect(first.stop()).toBe(true)
    first.app.destroy()
    const again = visit()
    await nextTick()
    expect(again.stop()).toBe(false)
  })
})
