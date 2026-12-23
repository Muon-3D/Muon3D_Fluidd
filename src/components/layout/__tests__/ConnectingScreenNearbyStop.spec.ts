import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localSession } from '@/services/muon-cloud/local-session'
import ConnectingScreen from '../ConnectingScreen.vue'

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))
const svc = vi.hoisted(() => ({ nearbyStopOffered: vi.fn() }))
vi.mock('@/services/recovery/nearby-stop', () => svc)
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/init', () => ({ appInit: vi.fn() }))
vi.mock('@/services/muon-cloud/activate', () => ({ activateCloudPrinter: vi.fn() }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null, printers: [] } }))
vi.mock('@/services/muon-ble/link', () => ({ remoteRouteLabel: () => '' }))
vi.mock('@/services/people-access/identity', () => ({ connectedEndpointId: vi.fn().mockResolvedValue(null) }))
vi.mock('@/services/connection/network', () => ({ deviceOffline: () => false, offlineLine: () => '' }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => 'newt-1234',
  noteOpenStarted: vi.fn(),
  retryOverSecureName: vi.fn(),
  printerPagesState: { reason: null }
}))

const LAN = 'http://newt.local'

function screen (state: 'connecting' | 'unreachable' = 'unreachable') {
  return mount(ConnectingScreen, {
    propsData: { state },
    mocks: {
      $store: {
        getters: { 'config/getCurrentInstance': { apiUrl: LAN }, 'config/getDisplayName': 'Newt' },
        state: { socket: { connecting: false }, config: { uiSettings: { general: { confirmOnEstop: false } } } }
      },
      $socket: {}
    },
    stubs: {
      PrinterAccessRequest: { template: '<p data-tid="no-access-stub">You don\'t have access to this printer</p>' },
      PrinterStill: true,
      RouterLink: true
    }
  })
}

beforeEach(() => {
  localSession.refused = null
  svc.nearbyStopOffered.mockResolvedValue(true)
})
afterEach(() => {
  localSession.refused = null
  vi.clearAllMocks()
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
  it('is today\'s still of the printer, not the old photo', () => {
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
    expect(w.find('img').attributes('src')).toContain('m1-card-empty-dark')
  })
})
