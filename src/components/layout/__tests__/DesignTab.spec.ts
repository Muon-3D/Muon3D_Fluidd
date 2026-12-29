import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import { designFrame } from '@/services/suite/design-frame'
import KeyboardShortcutsDialog from '@/components/common/KeyboardShortcutsDialog.vue'
import { slicerPresence } from '@/services/slicer-bridge/slicerUrl'
import Design from '@/views/Design.vue'
import AppRail from '../AppRail.vue'
import AppRailLink from '../AppRailLink.vue'
import AppTabBar from '../AppTabBar.vue'

vi.mock('@/services/suite/design-frame', () => ({ designFrame: { allowed: false }, probeDesign: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'maple-e5ca', isActiveSlug: () => true, isForeignSlug: (slug: string) => slug === 'other-make', knownPrinters: () => [] }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null } }))
vi.mock('@/services/muon-cloud/directory', () => ({ hostOf: () => 'maple.local' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ probeSlicer: () => Promise.resolve(false), slicerPresence: { state: 'absent' } }))
vi.mock('../HotspotCount.vue', () => ({ default: { template: '<span />' } }))
vi.mock('@/services/wifi/current-poller', () => ({ startWifiCurrentPoll: () => () => undefined }))
vi.mock('../NetworkQuickMenu.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/muon-cloud/CloudAccountMenu.vue', () => ({ default: { template: '<div />' } }))

function show (component: typeof AppRail | typeof AppTabBar | typeof Design, printer = 'maple-e5ca', page = '', pageKey = vi.fn()) {
  return shallowMount(component, {
    attachTo: document.body,
    provide: { pageKey },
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
      $route: { name: 'Overview', path: `/${printer}${page}`, fullPath: `/${printer}`, params: { printer }, meta: {} },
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

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
  designFrame.allowed = false
  slicerPresence.state = 'absent'
  document.body.replaceChildren()
})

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

it('selects the scoped Design section in the rail and More, with the rail key', async () => {
  vi.stubEnv('VITE_CONTROL_DESIGN_TAB', 'true')
  designFrame.allowed = true
  const rail = show(AppRail, undefined, '/design')
  expect(rail.get('[data-tid=rail-design]').props()).toMatchObject({ active: true, keys: 'G D', to: '/maple-e5ca/design' })
  const phone = show(AppTabBar, undefined, '/design')
  expect(phone.get('[data-tid=tab-more]').classes()).toContain('app-tab-bar__tab--on')
  await phone.get('[data-tid=tab-more]').trigger('click')
  expect(phone.get('[data-tid=more-design]').attributes()).toMatchObject({ 'aria-current': 'page', to: '/maple-e5ca/design' })
})

it.each([true, false])('only reveals a frame after its own trusted ready signal (answers %s)', async answers => {
  vi.useFakeTimers()
  vi.stubEnv('VITE_CONTROL_DESIGN_TAB', 'true')
  designFrame.allowed = true
  const w = show(Design)
  await Promise.resolve()
  await w.vm.$nextTick()
  const frame = w.get('iframe')
  expect(frame.attributes()).toMatchObject({ src: LINK, referrerpolicy: 'no-referrer', sandbox: 'allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox' })
  const source = (frame.element as HTMLIFrameElement).contentWindow!
  const send = (origin: string, from: Window) => window.dispatchEvent(new MessageEvent('message', { origin, source: from, data: 'muon3d-design-ready' }))
  const origin = 'https://design.muon3d.com'
  send(origin, window)
  send('null', source)
  await frame.trigger('load')
  expect(frame.isVisible()).toBe(false)
  expect(w.get('a').attributes()).toMatchObject({ href: LINK, rel: 'noopener noreferrer', target: '_blank' })
  if (answers) send(origin, source)
  vi.advanceTimersByTime(8000)
  await w.vm.$nextTick()
  expect(w.find('iframe').exists()).toBe(answers)
  expect(w.find('a').exists()).toBe(!answers)
  if (answers) expect(frame.isVisible()).toBe(true)
  expect(designFrame.allowed).toBe(answers)
  w.destroy()
})

it('lists G D in shortcut help only in a Design build', () => {
  for (const enabled of [false, true]) {
    vi.stubEnv('VITE_CONTROL_DESIGN_TAB', String(enabled))
    const w = shallowMount(KeyboardShortcutsDialog, {
      mocks: {
        $store: { state: { config: { uiSettings: { general: { enableKeyboardShortcuts: true } } } }, getters: {} },
        $vuetify: { breakpoint: { mobile: false } }
      },
      stubs: { 'v-dialog': { template: '<div><slot /></div>' } }
    })
    const rows = w.findAll('.keys-sheet__row').wrappers.map(row => row.text().replace(/\s/g, ''))
    expect(rows.includes('GLSlice')).toBe(true)
    expect(rows.includes('GDDesign')).toBe(enabled)
    w.destroy()
  }
})

it.each(['present', 'absent'] as const)('on All printers Design follows Slice (%s)', state => {
  vi.stubEnv('VITE_CONTROL_DESIGN_TAB', 'true')
  slicerPresence.state = state
  const w = show(AppRail, '')
  expect(w.find('[data-tid=rail-design]').exists()).toBe(state === 'present')
  expect(w.find('[data-tid=rail-slice]').exists()).toBe(state === 'present')
  w.destroy()
})

it('connects the Design shortcut on ready and disconnects when leaving', async () => {
  vi.stubEnv('VITE_CONTROL_DESIGN_TAB', 'true')
  designFrame.allowed = true
  const key = vi.fn()
  const w = show(Design, undefined, '', key)
  await Promise.resolve()
  await w.vm.$nextTick()
  const source = (w.get('iframe').element as HTMLIFrameElement).contentWindow!
  const origin = new URL(LINK).origin
  const send = (data: string) => window.dispatchEvent(new MessageEvent('message', { source, origin, data }))
  send('muon3d-stop')
  expect(key).not.toHaveBeenCalled()
  send('muon3d-design-ready')
  send('muon3d-design-ready')
  send('muon3d-stop')
  expect(key).toHaveBeenCalledOnce()
  w.destroy()
  send('muon3d-stop')
  expect(key).toHaveBeenCalledOnce()
})
