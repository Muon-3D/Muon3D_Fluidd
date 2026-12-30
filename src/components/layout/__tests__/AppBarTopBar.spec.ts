import { closeOnStop } from '../close-on-stop'
import { noteStopPressed } from '@/services/print-start/interrupt'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import HeaderStop from '../HeaderStop.vue'
import StopMenu from '../StopMenu.vue'
import CloudAccountMenu from '@/components/muon-cloud/CloudAccountMenu.vue'
import AppBar from '../AppBar.vue'
import NoticesBell from '@/components/muon-cloud/NoticesBell.vue'
import barSource from '../AppBar.vue?raw'
import appSource from '@/App.vue?raw'
import { readFileSync } from 'node:fs'
import * as stopping from '@/services/control/emergency-stop'
import { loadingPage, setLoadingPage } from '@/services/control/loading-page'
import { effectScope, nextTick } from 'vue'

const frameSource = readFileSync('src/scss/muon3d-frame.scss', 'utf8')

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
// The app's router is not installed here: installed, it takes $route from the mocks below and leaves the bar none.
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null, printers: [] } }))
vi.mock('@/services/printer-pages', () => ({
  activeSlug: () => 'hazel-1234',
  isForeignSlug: () => false,
  knownPrinters: () => [],
  resolveSlug: () => null,
  printerPagesState: { notOpened: null }
}))

/** `attached`: in the document, so that window hears its mouse events, as the stop's press listens for its release there. */
function bar (computed: Record<string, unknown> = {}, hosted = false, route?: object, attached = false) {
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
      $route: route ?? { name: 'Overview', path: '/hazel-1234', params: { printer: 'hazel-1234' } },
      $globals: { HEADER_HEIGHT: 64, HEADER_HEIGHT_PHONE: 56 },
      $tc: (key: string) => key,
      $t: (key: string) => key,
      $vuetify: { breakpoint: { mdAndUp: true } }
    },
    stubs: {
      HeaderStop,
      CloudSuiteSelector: { template: '<button data-tid="suite-selector" />' },
      'v-app-bar': { template: '<header><slot /></header>' },
      'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }
    }
  })
}

/** How many stops the bar offers: the octagon, the three-dot menu, or the signed-out account menu's entry. */
function stops (w: ReturnType<typeof bar>): number {
  const account = w.findComponent(CloudAccountMenu)
  return w.findAllComponents(HeaderStop).length + w.findAllComponents(StopMenu).length +
    (account.exists() && account.props('stopNameOf') ? 1 : 0)
}
const stop = (w: ReturnType<typeof bar>) => stops(w) === 1

const ACCOUNT = { name: 'Account', path: '/account', params: {}, meta: { printerIndependent: true } }
const ALL = { name: 'Home', path: '/', params: {} }

describe('the top bar', () => {
  it('sends before closing layers and preserves the result even if closing throws', async () => {
    const send = vi.spyOn(stopping, 'emergencyStop').mockImplementation(() => {
      noteStopPressed()
      return Promise.resolve('stopped')
    })
    vi.spyOn(stopping, 'openPrinter').mockReturnValue(null)
    const w = bar()
    const close = vi.fn(() => { throw new Error('close failed') })
    const scope = effectScope()
    scope.run(() => closeOnStop(() => true, close))
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const press = w.findComponent(HeaderStop).props('aim')()
      expect(close).not.toHaveBeenCalled()
      const result = press()
      expect(send).toHaveBeenCalledOnce()
      expect(close).not.toHaveBeenCalled()
      await expect(result).resolves.toBe('stopped')
      expect(send.mock.invocationCallOrder[0]).toBeLessThan(close.mock.invocationCallOrder[0])
      send.mockImplementationOnce(() => { noteStopPressed(); throw new Error('send failed') })
      expect(press).toThrow('send failed')
      await Promise.resolve()
      expect(close).toHaveBeenCalledTimes(2)
      expect(report).toHaveBeenCalledTimes(2)
    } finally {
      scope.stop()
      vi.restoreAllMocks()
      w.destroy()
    }
  })

  it('is opaque on every page, the banner\'s too, without a scroll condition (KAN-13411, KAN-12451)', () => {
    expect(barSource).toMatch(/\n {2}\.app-header \{[^}]*background-color: var\(--m3d-bg\) !important;/)
    expect(barSource).not.toContain('muon-shell--banner')
    expect(barSource).not.toContain('muon-shell--scrolled')
  })

  it('names the product where a narrow bar has room for one half of the lock-up only: one switch decides (KAN-13411)', () => {
    const selectorSource = readFileSync('public/img/muon/v1/header.css', 'utf8')
    expect(selectorSource).toMatch(/--suite-narrow-mark: none;\s+--suite-narrow-product: inline;/)
    // No rule of the bar hides the name by itself.
    expect(barSource).not.toMatch(/\.suite__product\) \{\s+display: none/)
    expect(barSource.match(/@include narrow-lockup;/g)).toHaveLength(5)
  })

  it('lets the names give way beside the stop on a phone, never a button (KAN-13411)', () => {
    expect(barSource).not.toMatch(/\.suite-switcher\) \{\s+flex: none/)
    expect(barSource).toMatch(/:deep\(\.suite-switcher\) \{\s+flex: 0 1 auto;/)
    expect(barSource).toMatch(/\.app-header__actions,\s+\.app-header__actions :deep\(> \*\) \{\s+flex: none;/)
  })

  it('drops to one name on a page whose stop is in a menu at the width an octagon page does (KAN-13411)', () => {
    for (const page of [':not\\(\\.app-header--printer\\):has\\(\\.app-header__stop\\)', '\\.app-header--printer']) {
      expect(barSource).toMatch(new RegExp(`@media \\(max-width: 420px\\) \\{\\s+\\.app-header--suite\\.app-header--phone${page} \\{[^}]*(\\}[^}]*)?@include narrow-lockup;`))
    }
  })

  it('places everything under the bar by one height, the safe area included (KAN-13411)', () => {
    expect(frameSource).toMatch(/--muon-safe-top: env\(safe-area-inset-top, 0px\);\s+--muon-bar-height: calc\(64px \+ var\(--muon-safe-top\)\);/)
    expect(frameSource).toContain('--muon-bar-height: calc(56px + var(--muon-safe-top));')
    expect(frameSource).toContain('padding-top: var(--muon-bar-height) !important;')
    expect(barSource).toMatch(/height: var\(--muon-bar-height\) !important;\s+padding-top: var\(--muon-safe-top\) !important;/)
    expect(barSource).not.toMatch(/top: (56|64)px/)
    expect(appSource).not.toContain('--muon-header-height')
  })

  it('has an opaque product menu that starts where the bar ends (KAN-13411)', () => {
    const selectorSource = readFileSync('public/img/muon/v1/header.css', 'utf8')
    expect(selectorSource).toMatch(/\.suite-menu \{\s+top: 100%;/)
    expect(selectorSource).toMatch(/\.mh-menu \{[^}]*background:var\(--mh-card\);/)
    expect(selectorSource.match(/--mh-card:#[a-f0-9]{3,6};/g)).toEqual(['--mh-card:#2a2a2a;', '--mh-card:#fff;'])
    expect(selectorSource).not.toContain('backdrop-filter')
    expect(selectorSource).toMatch(/\.suite-switcher \{[^}]*align-self: stretch;/)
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
  })

  it.each([true, false])('has the named menu entry, not the octagon, on an account page with a printer open behind (phone %s)', phone => {
    const w = bar({ phone: () => phone, printerFrame: () => false }, false, ACCOUNT)
    expect(stop(w)).toBe(true)
    expect(w.findComponent(HeaderStop).exists()).toBe(false)
  })

  it('has exactly one stop at every step between a printer page, its account page and back, and none on All printers', async () => {
    for (const phone of [true, false]) {
      const steps: Array<[object | undefined, number, boolean]> = [[undefined, 1, true], [ACCOUNT, 1, false], [undefined, 1, true], [ALL, 0, false]]
      for (const [route, count, octagon] of steps) {
        const w = bar({ phone: () => phone, printerFrame: () => !route }, false, route)
        expect(stops(w)).toBe(count)
        expect(w.findComponent(HeaderStop).exists()).toBe(octagon)
        w.destroy()
      }
    }
  })

  it.each([true, false])('puts the stop right after the bell (phone %s)', phone => {
    const w = bar({ phone: () => phone })
    // By the elements themselves, not by how a stand-in is written out.
    const actions = w.find('.app-header__actions').element
    expect(actions.lastElementChild).toBe(w.findComponent(NoticesBell).element)
    expect(actions.nextElementSibling).toBe(w.findComponent(HeaderStop).element)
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
    const w = bar({}, false, undefined, true)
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
  it.each(states)('never takes the stop away: %s', (_why, state) => {
    for (const phone of [true, false]) {
      expect(stop(bar({ phone: () => phone, ...state }))).toBe(true)
    }
  })

  it('has neither on All printers', () => {
    const w = bar({ printerFrame: () => false }, false, ALL)
    expect(w.find('quickactionsmenu-stub').exists()).toBe(false)
    expect(stops(w)).toBe(0)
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

  it.each([false, true])('uses the same product menu on a printer origin and keeps the printer switch (phone %s)', phone => {
    for (const printer of [true, false]) {
      const w = bar({ phone: () => phone, printerFrame: () => printer, onHome: () => !printer }, false, printer ? undefined : ALL)
      expect(w.findAll('[data-tid="suite-selector"]')).toHaveLength(1)
      expect(w.classes()).toContain('app-header--suite')
      expect(w.find('[data-tid="header-brand"]').exists()).toBe(false)
      expect(w.find('printerswitchbutton-stub').exists()).toBe(printer)
      expect(stops(w)).toBe(printer ? 1 : 0)
      w.destroy()
    }
  })
})

describe('Save and restart in the top bar', () => {
  const { computed, methods } = (AppBar as any).options
  const at = (idle: string) => ({ printerState: 'cancelled', $store: { state: { printer: { printer: { print_stats: { state: 'cancelled' }, idle_timeout: { state: idle } } } } } })

  it('is held back while a script runs, also from the list of pending changes', () => {
    expect(computed.saveRestartBlocked.get.call(at('Printing'))).toBe(true)
    expect(computed.saveRestartBlocked.get.call(at('Ready'))).toBe(false)
    const sendGcode = vi.fn()
    methods.saveConfigAndRestart.call({ saveRestartBlocked: true, sendGcode }, true)
    expect(sendGcode).not.toHaveBeenCalled()
  })
})

describe('KAN-15082 the loading page and the top bar\'s stop', () => {
  const screen = {}

  /** The stop is there, not disabled, and one press of it sends at once. */
  async function pressable (w: ReturnType<typeof bar>, send: { mock: { calls: unknown[] } }) {
    const button = w.find('[data-tid="header-stop"]')
    expect(button.exists()).toBe(true)
    expect(button.attributes('disabled')).toBeUndefined()
    await mouse(button, 'mousedown')
    await mouse(button, 'mouseup')
    await mouse(button, 'click')
    expect(send.mock.calls).toHaveLength(1)
  }

  function spies () {
    vi.spyOn(stopping, 'openPrinter').mockImplementation(() => ({ name: 'Hazel' }) as ReturnType<typeof stopping.openPrinter>)
    return vi.spyOn(stopping, 'emergencyStop').mockResolvedValue('stopped')
  }

  afterEach(() => {
    setLoadingPage(screen, false)
    stopping.stopState.phase = 'idle'
    vi.restoreAllMocks()
  })

  it.each([true, false])('KAN-15082: from the moment the header is drawn the stop is there and pressable at once, no gap between loading screen and page (phone %s)', async phone => {
    const send = spies()
    setLoadingPage(screen, true)
    const w = bar({ phone: () => phone }, false, undefined, true)
    expect(w.find('[data-tid="header-stop"]').exists()).toBe(false)
    expect(stops(w)).toBe(0)
    // The loading screen gives way to the page, in one step.
    setLoadingPage(screen, false)
    await nextTick()
    await pressable(w, send)
    w.destroy()
  })

  it('KAN-15082: a stop on its way or said keeps the bar\'s stop on a loading page', async () => {
    setLoadingPage(screen, true)
    const w = bar()
    expect(stops(w)).toBe(0)
    for (const phase of ['sending', 'stopped', 'failed'] as const) {
      stopping.stopState.phase = phase
      await nextTick()
      expect(stops(w)).toBe(1)
    }
    stopping.stopState.phase = 'idle'
    await nextTick()
    expect(stops(w)).toBe(0)
    w.destroy()
  })

  it('KAN-15082: one screen leaving does not clear what the next one has said', () => {
    const first = {}
    setLoadingPage(first, true)
    setLoadingPage(screen, true)
    setLoadingPage(first, false)
    expect(loadingPage.count).toBe(1)
  })
})
