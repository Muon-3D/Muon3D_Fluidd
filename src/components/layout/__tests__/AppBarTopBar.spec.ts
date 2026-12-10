import { describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import AppBar from '../AppBar.vue'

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

function bar (computed: Record<string, unknown> = {}, hosted = false) {
  return shallowMount(AppBar, {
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

describe('the top bar', () => {
  it('has no separate keyboard shortcuts button: the account menu holds them', () => {
    const w = bar()
    expect(w.find('[data-tid="keys"]').exists()).toBe(false)
    expect(w.find('[aria-label="Keyboard shortcuts"]').exists()).toBe(false)
  })

  it('has Quick actions and the E-STOP on a printer', () => {
    const w = bar()
    expect(w.find('quickactionsmenu-stub').exists()).toBe(true)
    expect(w.find('[data-tid="estop"]').exists()).toBe(true)
    expect(w.find('[data-tid="estop"]').attributes('disabled')).toBeUndefined()
  })

  it('keeps the E-STOP in the bar, greyed, when the printer cannot be reached', () => {
    const w = bar({ socketConnected: () => false })
    const stop = w.find('[data-tid="estop"]')
    expect(stop.exists()).toBe(true)
    expect(stop.attributes('disabled')).toBeDefined()
  })

  it('has neither on a page with no printer', () => {
    const w = bar({ printerFrame: () => false })
    expect(w.find('quickactionsmenu-stub').exists()).toBe(false)
    expect(w.find('[data-tid="estop"]').exists()).toBe(false)
  })

  it('on a phone, Quick actions take the place of the search icon and the E-STOP stays', () => {
    const w = bar({ phone: () => true })
    expect(w.find('quickactionsmenu-stub').exists()).toBe(true)
    expect(w.find('[data-tid="command-bar-open"]').exists()).toBe(false)
    expect(w.find('[data-tid="estop"]').exists()).toBe(true)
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

  it.each([false, true])("on Control's own pages the bar has no bell and no light/dark toggle (phone: %s)", phone => {
    const home = bar({ phone: () => phone, printerFrame: () => false }, true)
    expect(home.find('notices-bell-stub').exists()).toBe(false)
    expect(home.find('themetoggle-stub').exists()).toBe(false)
    expect(home.find('cloud-account-menu-stub').exists()).toBe(true)
    // A printer's pages (hosted or served by it) keep its alerts; a printer's own origin keeps the toggle.
    expect(bar({ phone: () => phone }, true).find('notices-bell-stub').exists()).toBe(true)
    expect(bar({ phone: () => phone, printerFrame: () => false }, false).find('notices-bell-stub').exists()).toBe(true)
    if (!phone) expect(bar({}, false).find('themetoggle-stub').exists()).toBe(true)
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
