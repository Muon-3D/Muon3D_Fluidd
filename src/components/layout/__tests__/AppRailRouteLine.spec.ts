import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import AppRail from '../AppRail.vue'
import { sectionOf } from '@/router/printerSections'

// The route line at the foot of the rail says what the connection is now.
const open = vi.hoisted(() => ({ slug: 'hazel-1234' }))

vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => open.slug,
  isForeignSlug: () => false,
  knownPrinters: () => []
}))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null } }))
vi.mock('@/services/muon-cloud/directory', () => ({ hostOf: () => 'hazel.local' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ probeSlicer: () => Promise.resolve(false) }))
vi.mock('../HotspotCount.vue', () => ({ default: { template: '<span />' } }))
vi.mock('@/services/wifi/current-poller', () => ({ startWifiCurrentPoll: () => () => undefined }))
vi.mock('@/components/muon-cloud/CloudAccountMenu.vue', () => ({ default: { template: '<div />' } }))

function rail (socketUp: boolean, page: string) {
  return shallowMount(AppRail, {
    computed: {
      sectionContext: () => ({ slicer: false, camera: null, history: true, timelapse: false, diagnostics: false, foreign: false }),
      currentSection: () => sectionOf('/configure'),
      isMobileViewport: () => false
    },
    mocks: {
      $store: {
        state: { config: { apiUrl: 'http://192.168.1.20:7125', uiSettings: { general: { enableKeyboardShortcuts: true } } } },
        getters: { 'socket/getConnectionState': socketUp, 'auth/getAuthenticated': true }
      },
      $route: { name: 'Configure', path: `/${page}/configure`, fullPath: `/${page}/configure`, params: { printer: page } },
      $router: { push: vi.fn().mockResolvedValue(undefined) },
      $vuetify: { breakpoint: { mdAndDown: false } },
      $globals: { RAIL_WIDTH: 232, RAIL_WIDTH_COMPACT: 72 }
    },
    stubs: {
      'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' },
      'v-navigation-drawer': { template: '<div><slot /></div>' },
      NetworkQuickMenu: true,
      CloudAccountMenu: true
    }
  })
}

const line = (wrapper: ReturnType<typeof rail>) => wrapper.find('.app-rail__route-name').text()
const icon = (wrapper: ReturnType<typeof rail>) => wrapper.find('[data-tid="route-icon"]')

afterEach(() => { open.slug = 'hazel-1234' })

describe('the rail route line follows the live connection (KAN-12955)', () => {
  it('says Connected locally while the socket to the open printer is up', () => {
    const wrapper = rail(true, 'hazel-1234')
    expect(line(wrapper)).toBe('Connected locally')
    expect(icon(wrapper).classes()).not.toContain('app-rail__route-icon--dim')
  })

  it('says Not connected, and greys the icon, once the socket is down', () => {
    const wrapper = rail(false, 'hazel-1234')
    expect(line(wrapper)).toBe('Not connected')
    expect(icon(wrapper).classes()).toContain('app-rail__route-icon--dim')
  })
})
