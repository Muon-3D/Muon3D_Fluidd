import { describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import AppBar from '../AppBar.vue'
import barSource from '../AppBar.vue?raw'
import * as stopping from '@/services/control/emergency-stop'
import { nextTick } from 'vue'

/** A real mouse event as the browser sends it (detail 1 = a pointer click), then Vue's next tick. trigger() can't set detail. */
async function mouse (el: { element: Element }, type: 'mousedown' | 'mouseup' | 'click') {
  el.element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail: 1 }))
  await nextTick()
}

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

/** `attached`: in the document, so that window hears its mouse events, as the stop's press listens for its release there. */
function bar (computed: Record<string, unknown> = {}, hosted = false, attached = false) {
  return shallowMount(AppBar, {
    attachTo: attached ? document.body.appendChild(document.createElement('div')) : undefined,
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

  it('has Quick actions and the E-STOP on a printer', () => {
    const w = bar()
    expect(w.find('quickactionsmenu-stub').exists()).toBe(true)
    expect(w.find('[data-tid="estop"]').exists()).toBe(true)
    expect(w.find('[data-tid="estop"]').attributes('disabled')).toBeUndefined()
  })

  it.each([true, false])('shows the stop to everyone with access, whatever the role or route (phone %s)', phone => {
    const w = bar({ phone: () => phone })
    try {
      expect(w.find('[data-tid="estop"]').exists()).toBe(true)
      expect(w.find('[data-tid="estop"]').attributes('disabled')).toBeUndefined()
    } finally {
      w.destroy()
    }
  })

  it.each([true, false])('keeps the E-STOP usable when the connection is lost: the press goes another way (KAN-12607, phone %s)', phone => {
    const w = bar({ phone: () => phone, socketConnected: () => false, klippyReady: () => false })
    const stop = w.find('[data-tid="estop"]')
    expect(stop.exists()).toBe(true)
    expect(stop.attributes('disabled')).toBeUndefined()
  })

  it('down on Oak\'s page, the route changes to Maple\'s, the late click sends nothing to Maple', async () => {
    const send = vi.spyOn(stopping, 'emergencyStop').mockResolvedValue('stopped')
    let open = 'Oak'
    vi.spyOn(stopping, 'openPrinter').mockImplementation(() => ({ name: open }) as ReturnType<typeof stopping.openPrinter>)
    const w = bar()
    const button = w.get('[data-tid="estop"]')
    await mouse(button, 'mousedown')
    window.dispatchEvent(new Event('blur'))
    // The release, then its click.
    window.dispatchEvent(new MouseEvent('mouseup'))
    open = 'Maple'
    await mouse(button, 'click')
    expect(send.mock.calls.map(c => c[1]!.name)).toEqual(['Oak'])
    w.destroy()
    vi.restoreAllMocks()
  })

  it('left down on Oak\'s page, the Back button released with the left held: never a stop for Maple', async () => {
    vi.useFakeTimers()
    const send = vi.spyOn(stopping, 'emergencyStop').mockResolvedValue('stopped')
    let open = 'Oak'
    vi.spyOn(stopping, 'openPrinter').mockImplementation(() => ({ name: open }) as ReturnType<typeof stopping.openPrinter>)
    const w = bar({}, false, true)
    const button = w.get('[data-tid="estop"]')
    await mouse(button, 'mousedown')
    button.element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 3 }))
    open = 'Maple'
    // The Back button's release settles; the press's own 10 s are far off.
    vi.advanceTimersByTime(50)
    await mouse(button, 'mouseup')
    await mouse(button, 'click')
    expect(send.mock.calls.map(c => c[1]!.name)).toEqual(['Oak', 'Oak'])
    w.destroy()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  const states: Array<[string, Record<string, () => unknown>]> = [
    ['Klipper is shut down', { klippyReady: () => false, klippyState: () => 'Shutdown' }],
    ['nobody is signed in to it', { authenticated: () => false }],
    ['another printer is opening, and this state is still the last one\'s', { klippyReady: () => false, klippyState: () => 'Error', socketConnected: () => true }]
  ]
  it.each(states)('never greys the E-STOP: %s', (_why, state) => {
    for (const phone of [true, false]) {
      expect(bar({ phone: () => phone, ...state }).find('[data-tid="estop"]').attributes('disabled')).toBeUndefined()
    }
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
