import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localSession } from '@/services/muon-cloud/local-session'
import { connectedEndpointId } from '@/services/people-access/identity'
import { forgetAddresses, seenThere } from '@/services/control/connection-proof'
import ConnectingScreen from '../ConnectingScreen.vue'

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))
const svc = vi.hoisted(() => ({ nearbyStopOffered: vi.fn() }))
vi.mock('@/services/recovery/nearby-stop', () => svc)
// The app's router is not installed here: installed, it takes $route from the mocks below and leaves the bar none.
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/init', () => ({ appInit: vi.fn() }))
vi.mock('@/services/muon-cloud/activate', () => ({ activateCloudPrinter: vi.fn() }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null, printers: [] } }))
vi.mock('@/services/muon-ble/link', () => ({ remoteRouteLabel: () => '' }))
vi.mock('@/services/people-access/identity', () => ({ connectedEndpointId: vi.fn().mockResolvedValue(null) }))
vi.mock('@/services/connection/network', () => ({ deviceOffline: () => false, offlineLine: () => '' }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => 'newt-1234',
  resolveSlug: () => null,
  pageTarget: () => ({ target: null, lost: false }),
  noteOpenStarted: vi.fn(),
  retryOverSecureName: vi.fn(),
  printerPagesState: { reason: null }
}))

const LAN = 'http://newt.local'

// The bar has no stop on All printers: there the screen's own is the one.
const ALL = { path: '/', params: {} }
const OWN_PAGE = { path: '/newt-1234', params: { printer: 'newt-1234' } }

/** Closed after each test: one still on the screen answers a later test's refusal, too. */
const mounted: Array<{ destroy: () => void }> = []
function screen (state: 'connecting' | 'unreachable' = 'unreachable', route: object = ALL, asksAt = LAN) {
  const wrapper = mount(ConnectingScreen, {
    propsData: { state },
    mocks: {
      $route: route,
      $store: {
        getters: { 'config/getCurrentInstance': { apiUrl: LAN }, 'config/getDisplayName': 'Newt' },
        state: { socket: { connecting: false }, config: { uiSettings: { general: { confirmOnEstop: false } } } }
      },
      $socket: {},
      $httpClient: { defaults: { baseURL: asksAt } }
    },
    stubs: {
      PrinterAccessRequest: { template: '<p data-tid="no-access-stub">You don\'t have access to this printer</p>' },
      PrinterStill: true,
      RouterLink: true
    }
  })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => {
  localSession.refused = null
  svc.nearbyStopOffered.mockResolvedValue(true)
})
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.destroy()
  localSession.refused = null
  vi.clearAllMocks()
})

describe('whose id the stop beside the refusal goes by (KAN-14344)', () => {
  it.each([
    ['the refusal names it', 'newt', false],
    ['only the address said so', null, true]
  ])('%s', async (_, printerId, heard) => {
    vi.mocked(connectedEndpointId).mockResolvedValue('newt')
    localSession.refused = { apiUrl: LAN, printerId }
    const w = screen()
    await flushPromises()
    await flushPromises()
    expect(w.findComponent({ name: 'NearbyStop' }).props()).toMatchObject({ printerId: 'newt', heard })
    vi.mocked(connectedEndpointId).mockResolvedValue(null)
  })
})

describe('KAN-12442 no-access screen with the nearby stop', () => {
  it('shows no access and the stop on a real refusal when the printer offers the stop', async () => {
    localSession.refused = { apiUrl: LAN, printerId: 'newt' }
    const w = screen()
    await flushPromises()
    expect(w.find('[data-tid="no-access-stub"]').exists()).toBe(true)
    expect(svc.nearbyStopOffered).toHaveBeenCalledWith(LAN)
    expect(w.find('[data-tid="nearby-stop-button"]').exists()).toBe(true)
  })

  it.each([[LAN, true], ['http://oak.local', false]])('the id it gives when asked at %s is a sighting there: %s', async (asksAt, seen) => {
    forgetAddresses()
    vi.mocked(connectedEndpointId).mockResolvedValue('newt')
    localSession.refused = { apiUrl: LAN, printerId: null }
    screen('unreachable', ALL, asksAt)
    await flushPromises()
    expect(localSession.refused).toMatchObject({ reportedId: 'newt' })
    expect(seenThere('newt', LAN)).toBe(seen)
    vi.mocked(connectedEndpointId).mockResolvedValue(null)
  })

  it('leaves the stop to the top bar where the bar has it: one is enough (KAN-13215, NoAccessStop proves it)', async () => {
    localSession.refused = { apiUrl: LAN, printerId: 'newt' }
    const w = screen('unreachable', OWN_PAGE)
    await flushPromises()
    expect(w.find('[data-tid="no-access-stub"]').exists()).toBe(true)
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
  })

  it('shows no access without the stop when the printer does not offer it', async () => {
    svc.nearbyStopOffered.mockResolvedValue(false)
    localSession.refused = { apiUrl: LAN, printerId: 'newt' }
    const w = screen()
    await flushPromises()
    expect(w.find('[data-tid="no-access-stub"]').exists()).toBe(true)
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
  })

  it('shows neither no access nor the stop on a network error or a timeout (no refusal was recorded)', async () => {
    const w = screen('unreachable')
    await flushPromises()
    expect(w.find('[data-tid="no-access-stub"]').exists()).toBe(false)
    expect(w.text()).toContain("Can't reach")
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
    expect(svc.nearbyStopOffered).not.toHaveBeenCalled()
  })

  it('does not treat another printer\'s refusal as this one\'s', async () => {
    localSession.refused = { apiUrl: 'http://other.local', printerId: 'other' }
    const w = screen('connecting')
    await flushPromises()
    expect(w.find('[data-tid="no-access-stub"]').exists()).toBe(false)
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
    expect(svc.nearbyStopOffered).not.toHaveBeenCalled()
  })
})

describe('the picture while it reconnects (KAN-12889)', () => {
  it('is today\'s printer with no background of its own, not the old photo', () => {
    const w = mount(ConnectingScreen, {
      propsData: { state: 'connecting' },
      mocks: {
        $store: {
          getters: { 'config/getCurrentInstance': { apiUrl: LAN }, 'config/getDisplayName': 'Newt' },
          state: { socket: { connecting: false }, config: { uiSettings: { theme: { isDark: true }, general: { confirmOnEstop: false } } } }
        },
        $socket: {}
      },
      stubs: { PrinterAccessRequest: true, RouterLink: true }
    })
    mounted.push(w)
    expect(w.find('img').attributes('src')).toContain('m1-cutout')
  })
})
