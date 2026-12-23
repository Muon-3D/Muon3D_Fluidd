import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import CommandBar from '@/components/layout/CommandBar.vue'
import HomeCommand from '../HomeCommand'
import StateMixin from '@/mixins/state'
import { EventBus } from '@/eventBus'
import { getters as printerGetters } from '@/store/printer/getters'
import { HOLD_MS, clearHeld, clearNotice } from '@/services/control/hand-queue'
import { headStatus, scriptsInFlight } from '@/services/control/safe-move'
import { clearPending, partsGate } from '@/services/setup-anim/gate'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { panelStore, waits } from './panel-fixture'

// KAN-13113: Shift+H and the command bar's Home all make Control's own press, with its checks.
const send = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: send, serverFilesListRoot: vi.fn() } }))
vi.mock('@/services/printer-pages', async original => ({ ...(await original<object>()), activeSlug: () => 'hazel-1234', isActiveSlug: (slug: string) => slug === 'hazel-1234', isForeignSlug: () => false, knownPrinters: () => [] }))

type State = 'idle' | 'printing' | 'paused' | 'busy' | 'busy after a cancelled print' | 'not known yet'
const STATUS: Record<State, [string, string]> = {
  idle: ['Ready', 'standby'],
  printing: ['Printing', 'printing'],
  paused: ['Ready', 'paused'],
  busy: ['Printing', 'complete'],
  'busy after a cancelled print': ['Printing', 'cancelled'],
  'not known yet': ['', '']
}

const said: string[] = []
const hear = (m: { text?: string }) => { said.push(m.text ?? '') }
let store: ReturnType<typeof panelStore>
let mounted: Array<{ destroy: () => void }> = []

const mocks = () => ({ $store: store, $waits: waits, $route: { params: { printer: 'hazel-1234' }, fullPath: '/hazel-1234', meta: {} }, $vuetify: { breakpoint: {} } })

function printerIs (state: State) {
  const [idle, job] = STATUS[state]
  Vue.set(store.state.printer.printer, 'idle_timeout', { state: idle })
  Vue.set(store.state.printer.printer, 'print_stats', { state: job })
}

const lacks = (...codes: string[]) => Vue.set(store.state.printer.printer, 'm1_machine', { missing: { home_z: codes, home_xy: [] } })

function viewer () {
  store.state.config.apiUrl = 'https://muon-cloud.invalid'
  cloudState.activePrinterId = 'hazel'
  cloudState.printers = [{ id: 'hazel', name: 'Hazel', role: 'viewer', online: true } as never]
  printerTransportBinding.remote = true
}

function pressKey (repeat = false, route: { printer?: string, frame?: boolean } = { printer: 'hazel-1234' }) {
  const page = shallowMount(Vue.extend({
    mixins: [StateMixin],
    data: () => ({ enableKeyboardShortcuts: true, connection: { stale: false }, foreignPrinterRoute: false }),
    computed: { connectedPrinterPage: () => (App as any).options.computed.connectedPrinterPage.get.call({ printerFrame: !!route.printer && route.frame !== false, $route: { params: route } }) },
    methods: { handleGoKey: () => false },
    render: h => h('div')
  }), { mocks: mocks() })
  mounted.push(page)
  const event = new KeyboardEvent('keydown', { key: 'H', shiftKey: true, repeat, cancelable: true })
  ;(App as any).options.methods.handleKeyDown.call(page.vm, event)
}

function homeInBar () {
  const bar = shallowMount(CommandBar, {
    computed: { isMobileViewport: () => false, sectionContext: () => ({ foreign: false, camera: null }), results: () => [] },
    mocks: mocks(),
    stubs: { 'v-dialog': true }
  })
  mounted.push(bar)
  return () => (bar.vm as CommandBar).doCommands.find(c => c.id === 'home')
}

beforeEach(() => {
  store = panelStore()
  headStatus.fresh = true
  store.state.config.uiSettings.general.enableKeyboardShortcuts = true
  Object.assign(store.getters, { 'config/getDisplayName': 'Hazel', 'files/getRootFiles': () => [], 'macros/getVisibleMacros': [] })
  Object.defineProperty(store.getters, 'printer/getPrinterState', { get: () => (printerGetters as any).getPrinterState(store.state.printer) })
  printerIs('idle')
  EventBus.bus.$on('flashMessage', hear)
  mounted.push(shallowMount(HomeCommand, { mocks: mocks() }))
})

afterEach(() => {
  mounted.forEach(w => w.destroy())
  mounted = []
  said.length = 0
  EventBus.bus.$off('flashMessage', hear)
  clearPending()
  clearHeld()
  clearNotice()
  scriptsInFlight.count = 0
  Object.assign(cloudState, { activePrinterId: null, printers: [] })
  printerTransportBinding.remote = false
  send.mockReset()
  vi.useRealTimers()
})

describe('Shift+H', () => {
  it('homes an idle printer once, however long it is held down', () => {
    pressKey()
    for (let i = 0; i < 5; i++) pressKey(true)
    // Unflagged: Klipper's own refusal is then a message on every page.
    expect(send.mock.calls).toEqual([['G28', waits.onHomeAll]])
    expect(said).toEqual([])
  })

  it.each([
    ['paused', 'Not while a print is paused.'],
    ['printing', 'Not while printing.'],
    ['busy', 'The printer is busy. Moving comes back when it finishes.'],
    ['busy after a cancelled print', 'The printer is busy. Moving comes back when it finishes.'],
    ['not known yet', 'Wait for the printer status.']
  ] as const)('%s: sends nothing and says why', (state, words) => {
    printerIs(state)
    pressKey()
    expect(send).not.toHaveBeenCalled()
    expect(said).toEqual([words])
  })

  it('just after a reconnect, before the printer has reported again: sends nothing and says why', () => {
    headStatus.fresh = false
    pressKey()
    expect(send).not.toHaveBeenCalled()
    expect(said).toEqual(['Wait for the printer status.'])
  })

  it('a part is missing: sends nothing and the pop-up asks for it', () => {
    lacks('plate_absent')
    pressKey()
    expect(send).not.toHaveBeenCalled()
    expect(partsGate.pending?.action).toBe('home')
  })

  it('a viewer: sends nothing and says why', () => {
    viewer()
    pressKey()
    expect(send).not.toHaveBeenCalled()
    expect(said).toEqual(['Connect to a printer you can control first.'])
  })

  it.each([
    ['All printers', {}],
    ['another printer that is still being opened', { printer: 'oak-5678' }],
    ['a page that is no printer\'s', { printer: 'hazel-1234', frame: false }]
  ])('does nothing on %s', (_, route) => {
    pressKey(false, route)
    expect(send).not.toHaveBeenCalled()
    expect(said).toEqual([])
  })

  it('a press that waited too long for the printer says so', async () => {
    vi.useFakeTimers()
    scriptsInFlight.count = 1
    pressKey()
    await vi.advanceTimersByTimeAsync(HOLD_MS + 200)
    expect(send).not.toHaveBeenCalled()
    expect(said).toEqual(['That press waited too long for the printer, so it was not sent. Press it again.'])
  })
})

describe('Home on the Control page just after a reconnect', () => {
  it.each([['idle', 1], ['paused', 0]] as const)('waits for the printer to report, then is checked: %s', async (state, sent) => {
    vi.useFakeTimers()
    headStatus.fresh = false
    ;(mounted[0] as unknown as { vm: HomeCommand }).vm.home()
    await vi.advanceTimersByTimeAsync(500)
    expect(send).not.toHaveBeenCalled()
    printerIs(state)
    headStatus.fresh = true
    await vi.advanceTimersByTimeAsync(500)
    expect(send).toHaveBeenCalledTimes(sent)
  })
})

describe('Home all in the command bar', () => {
  it('homes an idle printer', () => {
    homeInBar()()!.run()
    expect(send.mock.calls).toEqual([['G28', waits.onHomeAll]])
  })

  it.each(['paused', 'printing', 'busy', 'busy after a cancelled print'] as const)('%s: is not offered, and one opened before is not sent', state => {
    const home = homeInBar()
    const before = home()!
    printerIs(state)
    expect(home()).toBeUndefined()
    before.run()
    expect(send).not.toHaveBeenCalled()
  })

  it('a part is missing: sends nothing and the pop-up asks for it', () => {
    lacks('column_unlocked')
    homeInBar()()!.run()
    expect(send).not.toHaveBeenCalled()
    expect(partsGate.pending?.action).toBe('home')
  })

  it('nothing is sent before the printer has said what it does', () => {
    printerIs('not known yet')
    homeInBar()()?.run()
    expect(send).not.toHaveBeenCalled()
  })

  it('a viewer: is not offered', () => {
    viewer()
    expect(homeInBar()()).toBeUndefined()
  })
})
