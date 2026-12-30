/**
 * KAN-15082 / KAN-15084: one clock per open. The opening page and the connecting screen share it, so the top bar has its
 * stop WAIT_SAYS_MS after the first loading screen for a printer, whichever screen stands by then.
 */
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue, { nextTick } from 'vue'
import Vuetify from 'vuetify'

import PrinterOpening from '@/components/muon-cloud/PrinterOpening.vue'
import { tokenRefused } from '@/services/connection/token-refused'
import { networkState } from '@/services/connection/network'
import { WAIT_SAYS_MS } from '@/services/connection/view'
import { forgetLoadingClock, loadingPage } from '@/services/control/loading-page'
import * as stopping from '@/services/control/emergency-stop'
import { activationState } from '@/services/muon-cloud/activate'
import { bluetoothWay, keyOf } from '@/services/muon-cloud/bluetooth-way'
import { cloudState } from '@/services/muon-cloud/state'
import ConnectingScreen from '../ConnectingScreen.vue'
import { bar, hasStop } from './waiting-bar'

const page = vi.hoisted(() => ({ state: null as any }))
vi.mock('@/services/printer-pages', async () => {
  const { default: Vue } = await import('vue')
  page.state = Vue.observable({ active: null as string | null, missing: null, notOpened: null as unknown, reason: null, refused: null, choices: null, looking: null as string | null, targetOf: null as null | ((slug: string) => unknown) })
  const target = (slug: string) => page.state.targetOf ? page.state.targetOf(slug) : ({ kind: 'cloud', printerId: slug === 'oak-1a2b' ? 'p2' : 'p1' })
  return {
    activeSlug: () => page.state.active,
    isForeignSlug: () => false,
    knownPrinters: () => [],
    unsavedFor: () => null,
    openPrinterAt: vi.fn(() => Promise.resolve(true)),
    openChosen: vi.fn(),
    noteOpenStarted: vi.fn(() => 0),
    retryOverSecureName: vi.fn(async () => true),
    printerPagesState: page.state,
    nameOnPage: () => 'Maple',
    printerOnPage: target,
    resolveSlug: target
  }
})
vi.mock('@/services/muon-ble/pairing', () => ({ startPairing: vi.fn() }))
vi.mock('@/services/flags', () => ({ controlHomeV3: () => false, helpEnabled: () => false, searchLabel: () => 'Search' }))
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/init', () => ({ appInit: vi.fn() }))
vi.mock('@/services/people-access/identity', () => ({ connectedEndpointId: vi.fn().mockResolvedValue(null) }))

Vue.use(Vuetify)
const SLUG = 'maple-e5ca'
const LAN = 'https://maple.local'
const mounted: Array<{ destroy: () => void }> = []

function opening (slug = SLUG) {
  const wrapper = shallowMount(PrinterOpening, { vuetify: new Vuetify(), propsData: { slug } })
  mounted.push(wrapper)
  return wrapper
}
function connecting (at?: { route: string, id: string | null }) {
  cloudState.activePrinterId = at ? at.id : 'p1'
  page.state.active = SLUG
  const wrapper = shallowMount(ConnectingScreen, {
    propsData: { state: 'connecting' },
    mocks: {
      ...(at ? { $route: { params: { printer: at.route } } } : {}),
      $store: {
        getters: { 'config/getCurrentInstance': { apiUrl: LAN }, 'config/getDisplayName': 'Maple' },
        state: Vue.observable({ socket: { connecting: true }, files: {}, config: { apiUrl: LAN } })
      },
      $socket: {}
    }
  })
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

function reset () {
  Object.assign(page.state, { active: null, missing: null, notOpened: null, reason: null, refused: null, choices: null, looking: null, targetOf: null })
  Object.assign(bluetoothWay, { key: null, phase: null })
  cloudState.printers = [] as never
  cloudState.status = {}
  cloudState.activePrinterId = null
  activationState.switching = null
  activationState.pairing = null
  activationState.error = null
  networkState.online = true
  tokenRefused.now = false
  loadingPage.pageStands = false
  forgetLoadingClock()
}

beforeEach(() => {
  reset()
  vi.useFakeTimers()
  vi.spyOn(stopping, 'openPrinter').mockImplementation(() => ({ name: 'Maple' }) as ReturnType<typeof stopping.openPrinter>)
})
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.destroy()
  reset()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('KAN-15082 one clock per open', () => {
  it('KAN-15082: a saved printer without an id, opened by an alias: looking 10 s + connecting 10 s = the stop at 20 s', async () => {
    const ALIAS = 'printer-192-168-1-40'
    // Saved here, no id yet: the alias resolves to it, and the connecting screen knows it by its own slug and address.
    page.state.targetOf = (slug: string) => slug === ALIAS || slug === SLUG ? { kind: 'local', slug: SLUG, instance: { apiUrl: LAN } } : null
    page.state.looking = ALIAS
    const first = opening(ALIAS)
    const top = topBar()
    await advance(10_000)
    expect(hasStop(top)).toBe(false)
    first.destroy()
    connecting({ route: ALIAS, id: null })
    await advance(9_900)
    expect(hasStop(top)).toBe(false)
    await advance(100)
    expect(hasStop(top)).toBe(true)
  })

  it('KAN-15082: looking 8 s + opening 8 s + connecting 4 s = the stop at 20 s', async () => {
    page.state.looking = SLUG
    const first = opening()
    const top = topBar()
    await advance(8_000)
    page.state.looking = null
    await advance(8_000)
    expect(hasStop(top)).toBe(false)
    first.destroy()
    const second = connecting()
    await advance(3_900)
    expect(hasStop(top)).toBe(false)
    await advance(100)
    expect(hasStop(top)).toBe(true)
    expect(second.text()).toContain('Can\'t reach')
  })

  it('KAN-15082: Bluetooth pressed at 5 s, the stop at 20 s, connected at 60 s = the page with its stop, no gap', async () => {
    const w = opening()
    const top = topBar()
    await advance(5_000)
    Object.assign(bluetoothWay, { phase: 'connecting', key: keyOf({ id: 'p1', name: 'Maple' }) })
    await advance(WAIT_SAYS_MS - 5_000 - 100)
    expect(hasStop(top)).toBe(false)
    await advance(100)
    expect(hasStop(top)).toBe(true)
    await advance(40_000)
    expect(hasStop(top)).toBe(true)
    // The spinner and its choice are as they were: the words wait for its end.
    expect(w.find('[data-tid="printer-opening-bluetooth"]').exists()).toBe(true)
    expect(w.text()).not.toContain('No answer from')
    expect(bluetoothWay.phase).toBe('connecting')
    w.destroy()
    expect(hasStop(top)).toBe(true)
    loadingPage.pageStands = true
    await nextTick()
    expect(hasStop(top)).toBe(true)
  })

  it('KAN-15082: another printer = a new clock', async () => {
    const w = opening()
    const top = topBar()
    await advance(25_000)
    expect(hasStop(top)).toBe(true)
    await w.setProps({ slug: 'oak-1a2b' })
    await advance(WAIT_SAYS_MS - 100)
    expect(hasStop(top)).toBe(false)
    expect(w.text()).not.toContain('No answer from')
    await advance(100)
    expect(hasStop(top)).toBe(true)
  })

  it('KAN-15082: to All printers and opened anew = a new clock', async () => {
    const first = opening()
    await advance(25_000)
    first.destroy()
    loadingPage.pageStands = true
    await nextTick()
    loadingPage.pageStands = false
    const top = topBar()
    opening()
    await advance(WAIT_SAYS_MS - 100)
    expect(hasStop(top)).toBe(false)
    await advance(100)
    expect(hasStop(top)).toBe(true)
  })

  it('KAN-15082: after 20 s, "Try again" or Bluetooth does not take the stop away again', async () => {
    const w = connecting()
    const top = topBar()
    await advance(WAIT_SAYS_MS)
    await w.find('[data-tid="connection-try-again"]').trigger('click')
    await advance(1_000)
    expect(hasStop(top)).toBe(true)
    w.destroy()
    Object.assign(bluetoothWay, { phase: 'connecting', key: keyOf({ id: 'p1', name: 'Maple' }) })
    opening()
    await advance(1_000)
    expect(loadingPage.count).toBe(1)
    expect(hasStop(top)).toBe(true)
  })

  it('KAN-15082: switching with no network and a plain offer is on the clock too', async () => {
    activationState.switching = 'p1'
    networkState.online = false
    page.state.notOpened = { slug: SLUG, line: 'x', ask: false, link: null, plain: { id: 'p1', label: 'Maple', hosts: [], reach: 'checking', said: null, looking: true, gaveUp: false } }
    opening()
    const top = topBar()
    expect(loadingPage.count).toBe(1)
    await advance(WAIT_SAYS_MS - 100)
    expect(hasStop(top)).toBe(false)
    await advance(100)
    expect(hasStop(top)).toBe(true)
  })

  it('KAN-15082: the connecting screen saying this device is offline is no loading page', () => {
    networkState.online = false
    connecting()
    expect(loadingPage.count).toBe(0)
    expect(hasStop(topBar())).toBe(true)
  })

  it('KAN-15084: a refused token says the printer asks for a sign-in, not that it cannot be reached', async () => {
    const w = connecting()
    tokenRefused.now = true
    await advance(0)
    expect(w.find('h1').text()).toBe('Maple asks for a sign-in')
  })
})
