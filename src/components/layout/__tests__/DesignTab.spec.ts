import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import AppRail from '../AppRail.vue'
import AppRailLink from '../AppRailLink.vue'
import AppTabBar from '../AppTabBar.vue'

vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'maple-e5ca', isActiveSlug: () => true, isForeignSlug: (slug: string) => slug === 'other-make', knownPrinters: () => [] }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null } }))
vi.mock('@/services/muon-cloud/directory', () => ({ hostOf: () => 'maple.local' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ probeSlicer: () => Promise.resolve(false), slicerPresence: { state: 'absent' } }))
vi.mock('../HotspotCount.vue', () => ({ default: { template: '<span />' } }))
vi.mock('@/services/wifi/current-poller', () => ({ startWifiCurrentPoll: () => () => undefined }))
vi.mock('../NetworkQuickMenu.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/muon-cloud/CloudAccountMenu.vue', () => ({ default: { template: '<div />' } }))

function show (component: typeof AppRail | typeof AppTabBar, printer = 'maple-e5ca') {
  return shallowMount(component, {
    mocks: {
      $store: {
        state: { config: { apiUrl: 'http://192.168.1.5', uiSettings: { general: { enableKeyboardShortcuts: true } } }, webcams: { listed: true }, protection: { supported: null, status: null } },
        getters: {
          'config/getDisplayName': 'muon-maple-e5ca',
          'printer/getBedSize': { minX: 0, minY: 0, maxX: 220, maxY: 220 },
          'printer/getActiveExtruder': { config: { nozzle_diameter: 0.4 } },
          'webcams/getEnabledWebcams': [],
          'webcams/getVisibleWebcams': [],
          'server/componentSupport': () => true
        }
      },
      $route: { name: 'Overview', path: `/${printer}`, fullPath: `/${printer}`, params: { printer }, meta: {} },
      $vuetify: { breakpoint: { mdAndDown: false } },
      $globals: { RAIL_WIDTH: 232, RAIL_WIDTH_COMPACT: 72 }
    },
    stubs: {
      'router-link': true,
      'v-navigation-drawer': { template: '<div><slot /></div>' },
      'v-bottom-sheet': { props: ['value'], template: '<div v-if="value"><slot /></div>' }
    }
  })
}

const LINK = 'https://design.muon3d.com/#printer=Maple&bed=220x220&nozzle=0.4'

afterEach(() => { vi.unstubAllEnvs() })

describe('the Design tab in the navigation (KAN-13416)', () => {
  it('is nowhere while the build does not turn it on', async () => {
    const rail = show(AppRail)
    expect(rail.find('[data-tid="rail-control"]').exists()).toBe(true)
    expect(rail.html()).not.toContain('esign')
    const phone = show(AppTabBar)
    await phone.find('[data-tid="tab-more"]').trigger('click')
    expect(phone.html()).not.toContain('esign')
  })

  it('opens Design for this printer: its name, bed and nozzle, and no address', async () => {
    vi.stubEnv('VITE_CONTROL_DESIGN_TAB', 'true')
    expect(show(AppRail).find('[data-tid="rail-design"]').props('href')).toBe(LINK)
    const phone = show(AppTabBar)
    await phone.find('[data-tid="tab-more"]').trigger('click')
    const row = phone.find('[data-tid="more-design"]')
    expect([row.attributes('href'), row.attributes('rel')]).toEqual([LINK, 'noopener noreferrer'])
  })

  it('is not offered on a printer of another make', () => {
    vi.stubEnv('VITE_CONTROL_DESIGN_TAB', 'true')
    expect(show(AppRail, 'other-make').find('[data-tid="rail-design"]').exists()).toBe(false)
  })

  it('is a plain link out in the rail, and every other entry still goes through the router', () => {
    const at = (propsData: Record<string, unknown>) => mount(AppRailLink, {
      propsData: { icon: 'design', label: 'Design', ...propsData },
      stubs: { 'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }, 'router-link': { props: ['to'], template: '<a :data-to="to"><slot /></a>' } }
    }).find('a').attributes()
    expect(at({ href: LINK })).toMatchObject({ href: LINK, target: '_blank', rel: 'noopener noreferrer' })
    expect(at({ to: '/maple-e5ca/control' })['data-to']).toBe('/maple-e5ca/control')
  })
})
