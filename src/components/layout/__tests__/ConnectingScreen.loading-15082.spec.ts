/**
 * KAN-15082: the connecting screen is a loading page to the top bar, which then has no stop, only while it is connecting,
 * with no refusal, for as long as it is.
 */
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { localSession } from '@/services/muon-cloud/local-session'
import { forgetLoadingClock, loadingPage } from '@/services/control/loading-page'
import ConnectingScreen from '../ConnectingScreen.vue'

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
  noteOpenStarted: vi.fn(),
  retryOverSecureName: vi.fn(),
  printerPagesState: { reason: null }
}))

const LAN = 'http://newt.local'
const mounted: Array<{ destroy: () => void }> = []

function screen (state: 'connecting' | 'unreachable') {
  const wrapper = shallowMount(ConnectingScreen, {
    propsData: { state },
    mocks: {
      $store: {
        getters: { 'config/getCurrentInstance': { apiUrl: LAN }, 'config/getDisplayName': 'Newt' },
        state: { socket: { connecting: false }, config: { apiUrl: LAN } }
      },
      $socket: {}
    }
  })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => { localSession.refused = null })
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.destroy()
  localSession.refused = null
  forgetLoadingClock()
})

describe('KAN-15082 when the connecting screen is a loading page', () => {
  it('connecting is one, and it is cleared as the screen goes', () => {
    const w = screen('connecting')
    expect(loadingPage.count).toBe(1)
    w.destroy()
    expect(loadingPage.count).toBe(0)
  })

  it('"Can\'t reach" is none, also after connecting', async () => {
    screen('unreachable')
    expect(loadingPage.count).toBe(0)
    const w = screen('connecting')
    await w.setProps({ state: 'unreachable' })
    expect(loadingPage.count).toBe(0)
  })

  it('a refusal card is none', async () => {
    const w = screen('connecting')
    localSession.refused = { apiUrl: LAN, printerId: 'newt' }
    await nextTick()
    expect(loadingPage.count).toBe(0)
    w.destroy()
    screen('connecting')
    expect(loadingPage.count).toBe(0)
  })
})
