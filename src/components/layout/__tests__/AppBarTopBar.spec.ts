import { describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import HeaderStop from '../HeaderStop.vue'
import AppBar from '../AppBar.vue'
import barSource from '../AppBar.vue?raw'

vi.mock('@/services/flags', () => ({
  controlHomeV3: (config?: { hosted?: boolean }) => config?.hosted === true,
  helpEnabled: () => false,
  searchLabel: (config?: { hosted?: boolean }) => config?.hosted === true ? 'Search printers, files and actions' : 'Search or run a command'
}))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null, printers: [] } }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => 'hazel-1234',
  isForeignSlug: () => false,
  knownPrinters: () => []
}))

function bar (computed: Record<string, unknown> = {}, hosted = false, stopName = '') {
  return shallowMount(AppBar, {
    methods: { stopTargetName: () => stopName },
    computed: {
      phone: () => false,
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
      onHome: () => false,
      ...computed
    },
    mocks: {
      $store: { state: { config: { uiSettings: { general: {} } } }, getters: { 'config/getHostConfig': { hosted } } },
      $route: { name: 'Overview', path: '/hazel-1234', params: { printer: 'hazel-1234' } },
      $globals: { HEADER_HEIGHT: 64, HEADER_HEIGHT_PHONE: 56 },
      $tc: (key: string) => key,
      $t: (key: string) => key,
      $vuetify: { breakpoint: { mdAndUp: true } }
    },
    stubs: {
      CloudSuiteSelector: { template: '<button data-tid="suite-selector" />' },
      'v-app-bar': { template: '<header><slot /></header>' },
      'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }
    }
  })
}

/** The bar offers the stop: one button of its own (KAN-13215). */
function stop (w: ReturnType<typeof bar>): boolean {
  return w.findAllComponents(HeaderStop).length === 1
}

describe('the top bar', () => {
  it('uses the tinted background over the banner without a scroll condition (KAN-12451)', () => {
    expect(barSource).toMatch(/\.muon-shell--banner &\s*\{[^}]*background-color: color-mix\(in srgb, var\(--m3d-bg\) 65%, transparent\)/)
    expect(barSource).not.toContain('muon-shell--scrolled')
  })

  it('has no separate keyboard shortcuts button: the account menu holds them', () => {
    const w = bar()
    expect(w.find('[data-tid="keys"]').exists()).toBe(false)
    expect(w.find('[aria-label="Keyboard shortcuts"]').exists()).toBe(false)
  })

  it('has Quick actions and the emergency stop on a printer, and no second stop in a menu', () => {
    const w = bar()
    expect(w.find('quickactionsmenu-stub').exists()).toBe(true)
    expect(stop(w)).toBe(true)
    expect(w.find('stopmenu-stub').exists()).toBe(false)
    expect(w.find('cloudaccountmenu-stub').attributes('stopnameof')).toBeUndefined()
  })

  it.each([true, false])('on an account page with a printer open behind, names that printer beside the stop (phone %s)', phone => {
    const w = bar({ phone: () => phone, printerFrame: () => false, accountOverPrinter: () => true }, false, 'Hazel')
    expect(stop(w)).toBe(true)
    expect(w.get('[data-tid="header-stop-name"]').text()).toBe('Hazel')
  })

  it('has no second name on a printer page, which shows it already', () => {
    expect(bar({}, false, 'Hazel').find('[data-tid="header-stop-name"]').exists()).toBe(false)
  })

  it.each([true, false])('puts the stop right after the bell (phone %s)', phone => {
    const html = bar({ phone: () => phone }).html()
    expect(html).toMatch(/<noticesbell-stub[^>]*><\/noticesbell-stub>\s*<\/div>\s*<headerstop-stub/)
  })

  it.each([true, false])('shows the stop to everyone with access, whatever the role or route (phone %s)', phone => {
    const w = bar({ phone: () => phone })
    try {
      expect(stop(w)).toBe(true)
    } finally {
      w.destroy()
    }
  })

  it.each([true, false])('keeps the stop usable when the connection is lost: the press goes another way (KAN-12607, phone %s)', phone => {
    const w = bar({ phone: () => phone, socketConnected: () => false, klippyReady: () => false })
    expect(stop(w)).toBe(true)
  })

  const states: Array<[string, Record<string, () => unknown>]> = [
    ['Klipper is shut down', { klippyReady: () => false, klippyState: () => 'Shutdown' }],
    ['nobody is signed in to it', { authenticated: () => false }],
    ['another printer is opening, and this state is still the last one\'s', { klippyReady: () => false, klippyState: () => 'Error', socketConnected: () => true }]
  ]
  it.each(states)('never takes the stop away: %s', (_why, state) => {
    for (const phone of [true, false]) {
      expect(stop(bar({ phone: () => phone, ...state }))).toBe(true)
    }
  })

  it('has neither on a page with no printer', () => {
    const w = bar({ printerFrame: () => false })
    expect(w.find('quickactionsmenu-stub').exists()).toBe(false)
    expect(stop(w)).toBe(false)
  })

  it('on a phone, Quick actions take the place of the search icon and the stop stays', () => {
    const w = bar({ phone: () => true })
    expect(w.find('quickactionsmenu-stub').exists()).toBe(true)
    expect(w.find('[data-tid="command-bar-open"]').exists()).toBe(false)
    expect(stop(w)).toBe(true)
  })

  it('on a phone with no printer, search stays', () => {
    const w = bar({ phone: () => true, printerFrame: () => false })
    expect(w.find('[data-tid="command-bar-open"]').exists()).toBe(true)
  })

  it.each([false, true])('uses the suite selector at cloud origins (phone: %s)', phone => {
    const w = bar({ phone: () => phone, printerFrame: () => false }, true)
    expect(w.find('[data-tid="suite-selector"]').exists()).toBe(true)
    expect(w.find('[data-tid="command-bar-open"]').exists()).toBe(true)
    for (const id of ['header-brand', 'header-places', 'header-library', 'header-place-library']) {
      expect(w.find(`[data-tid="${id}"]`).exists()).toBe(false)
    }
  })

  it('the brand link name holds its visible text, and it is the current page only on All printers', () => {
    const onPrinter = bar().find('[data-tid="header-brand"]')
    expect(onPrinter.attributes('aria-label')).toBe('MUON3D Control, all printers')
    expect(onPrinter.attributes('aria-current')).toBeUndefined()
    const home = bar({ onHome: () => true }).find('[data-tid="header-brand"]')
    expect(home.attributes('aria-current')).toBe('page')
    const phone = bar({ phone: () => true, printerFrame: () => false, onHome: () => true }).find('[data-tid="header-brand"]')
    expect(phone.attributes('aria-label')).toBe('MUON3D Control, all printers')
    expect(phone.attributes('aria-current')).toBe('page')
  })
})
