import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLocalVue, shallowMount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import store from '@/store'

const discovery = vi.hoisted(() => ({
  abortSweep: vi.fn(),
  discoverPrinters: vi.fn(async () => {}),
  refreshCloudNearby: vi.fn(async () => {}),
  refreshKnownPrinters: vi.fn(async () => {}),
  refreshLanStatus: vi.fn(async () => {}),
  lanAddresses: vi.fn(() => []),
  lanFetch: vi.fn(),
  pageIsSecure: vi.fn(() => false),
  unfinishedSearch: vi.fn(() => ''),
  searchedThrough: () => false,
  askedOnlyListed: () => false,
  discoveryState: { scanning: false, network: '', found: [], cloud: [], cloudChecked: false, finishedAt: 0, blockedByPage: false }
}))
vi.mock('@/services/muon-cloud/discovery', () => discovery)
const idle = vi.hoisted(() => ({ afterFirstPaint: vi.fn() }))
vi.mock('@/services/startup/idle', () => idle)
vi.mock('@/services/foreign-printers/live', () => ({
  liveForeign: { records: [], status: {} },
  loadForeign: vi.fn(async () => {}),
  connectAll: vi.fn(async () => {}),
  forget: vi.fn(async () => {})
}))
vi.mock('@/services/muon-ble/nearby', () => ({
  nearbyState: { printers: [], support: 'unsupported', radio: 'on' },
  startNearby: vi.fn(async () => {}),
  stopNearby: vi.fn(),
  lookNearby: vi.fn(),
  isPrinter: vi.fn(() => false)
}))

const { default: Printers } = await import('../Printers.vue')

describe('the Printers page on its first load', () => {
  it('announces only current replies, including a zero millisecond answer', () => {
    const localVue = createLocalVue()
    localVue.use(VueRouter)
    const foundShown = [undefined, 0, 400].map((answerMs, i) => ({ entry: { lan: { host: 'printer' + i, answerMs } } }))
    // Who answered is on the page, too.
    const page = { printingNow: [], groups: [], found: foundShown, offline: [], other: [], counts: { printers: 0, found: 3 } }
    const wrapper = shallowMount(Printers, {
      localVue,
      router: new VueRouter({ mode: 'abstract', routes: [] }),
      computed: { isMobileViewport: () => false, showWelcome: () => false, searching: () => true, page: () => page, foundShown: () => foundShown },
      mocks: { $store: store, $vuetify: { breakpoint: { mobile: false } } }
    })
    expect(wrapper.get('[data-tid="mdns-answers"]').text()).toBe('printer1 answered in under 0.1 s · printer2 answered in 0.4 s')
    // It goes away by itself: under the printers, where that moves none of them (KAN-13648).
    const grid = wrapper.get('printer-tile-grid-stub').element
    expect(grid.compareDocumentPosition(wrapper.get('[data-tid="mdns-answers"]').element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    wrapper.destroy()
  })

  it('asks the console which printers are here at once, and sweeps the network only after the first paint', () => {
    // 14 Oct: every load of app.muon3d.com sent 500+ LAN requests while the
    // page was still loading.
    const localVue = createLocalVue()
    localVue.use(VueRouter)
    const wrapper = shallowMount(Printers, {
      localVue,
      router: new VueRouter({ mode: 'abstract', routes: [] }),
      computed: { isMobileViewport: () => false },
      mocks: { $store: store, $vuetify: { breakpoint: { mobile: false } } }
    })

    expect(discovery.refreshCloudNearby).toHaveBeenCalledOnce()
    expect(discovery.discoverPrinters).not.toHaveBeenCalled()
    const painted = idle.afterFirstPaint.mock.calls[0][0] as () => void
    painted()
    // The console was asked already: once a mount, not twice (Codex on #79).
    expect(discovery.discoverPrinters).toHaveBeenCalledWith(false, { nearby: false })
    wrapper.destroy()
    expect(discovery.abortSweep).toHaveBeenCalledOnce()
  })

  it('re-reads the known printers every 15 s while open, and stops when the page is left (KAN-9445)', () => {
    vi.useFakeTimers()
    try {
      const localVue = createLocalVue()
      localVue.use(VueRouter)
      const wrapper = shallowMount(Printers, {
        localVue,
        router: new VueRouter({ mode: 'abstract', routes: [] }),
        computed: { isMobileViewport: () => false },
        mocks: { $store: store, $vuetify: { breakpoint: { mobile: false } } }
      })
      discovery.refreshKnownPrinters.mockClear()
      vi.advanceTimersByTime(15_000)
      expect(discovery.refreshKnownPrinters).toHaveBeenCalledTimes(1)
      wrapper.destroy()
      vi.advanceTimersByTime(60_000)
      expect(discovery.refreshKnownPrinters).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})
