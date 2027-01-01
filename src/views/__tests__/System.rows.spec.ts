import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import SystemQuestion from '@/views/SystemQuestion.vue'
import System from '@/views/System.vue'
import { askOnSystemPage } from '@/services/system/restart'

vi.mock('@/api/socketActions', () => {
  const calls: Record<string, unknown> = {}
  return { SocketActions: new Proxy({}, { get: (_, name: string) => (calls[name] ??= vi.fn()) }) }
})
vi.mock('@/services/printer-pages', async original => ({ ...await original<Record<string, unknown>>(), activeSlug: () => 'walnut', isActiveSlug: () => true }))

/** The page as it is drawn, for what a press on its rows does (KAN-15200). */
function show (mobile = false) {
  const heaters = [{ name: 'extruder', key: 'extruder', prettyName: 'Extruder', temperature: 210, target: 0 }]
  const printer = { info: {}, heaters: { available_heaters: ['extruder'] }, extruder: heaters[0], print_stats: { state: 'standby' }, idle_timeout: { state: 'Ready' } }
  const state = {
    printer: { printer },
    server: { info: { klippy_state: 'ready' }, system_info: {} },
    socket: { open: true, stalled: false },
    charts: {},
    config: { apiUrl: 'http://walnut.local', instances: [], uiSettings: { general: {} } }
  }
  const getters: Record<string, unknown> = {
    'socket/getConnectionState': true,
    'printer/getKlippyReady': true,
    'printer/getKlippyConnected': true,
    'printer/getPrinterState': 'ready',
    'printer/getHeaters': heaters,
    'server/componentSupport': () => false,
    'server/getIsMinApiVersion': () => false,
    'config/getDisplayName': 'Walnut'
  }
  return shallowMount(System, {
    attachTo: mobile ? document.body : undefined,
    computed: { isMobileViewport: () => mobile, factTiles: () => [], bars: () => [], health: () => ({ tone: '', text: '' }), boards: () => [], activity: () => [], hostFacts: () => [], networkingFacts: () => [] },
    router: new VueRouter(),
    mocks: {
      $store: { state, getters, dispatch: vi.fn(), commit: vi.fn() },
      $httpClient: { get: vi.fn(async () => ({ status: 404 })), post: vi.fn() },
      $confirm: vi.fn(),
      $waits: {}
    },
    stubs: { SystemQuestion, 'router-link': true, 'v-menu': true, 'frame-icon': true, 'tone-pill': true }
  })
}

afterEach(() => { vi.restoreAllMocks() })

describe('KAN-15200: a press where the rows have just moved', () => {
  it('"Keep it on" counts at once, "Shut down now" beside it does not', async () => {
    const page = show()
    const vm = page.vm as any
    vm.coolingFor = { name: 'Walnut', target: vm.target }
    vm.$set(vm.runs, 'shutdown', { phase: 'cooling', title: 'Cooling the hotend: 210 °C', line: '', startedAt: 0 })
    await vm.$nextTick()
    await page.find('[data-tid="system-shutdown-now"]').trigger('click')
    expect(vm.question).toBeNull()
    await page.find('[data-tid="system-keep-on"]').trigger('click')
    expect(vm.runs.shutdown.line).toBe('You called it off, so Walnut stays on.')
    page.destroy()
  })
})

describe('KAN-15204: a restart meant for another printer', () => {
  it('is said on the page', async () => {
    const page = show()
    const vm = page.vm as any
    expect(page.find('[data-tid="system-another-printer"]').exists()).toBe(false)
    // No name and no key: there is nothing that could say it was meant for this printer.
    askOnSystemPage('klipper', null)
    await vm.$nextTick()
    await vm.$nextTick()
    expect(page.find('[data-tid="system-another-printer"]').text()).toBe('This is another printer now. Nothing was sent. To restart this one, choose Restart here.')
    expect(vm.question).toBeNull()
    page.destroy()
  })
})

it('closes Services, focuses Keep printing, and returns focus when the sheet goes', async () => {
  vi.spyOn(history, 'back').mockImplementation(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
  vi.useFakeTimers()
  const page = show(true)
  const vm = page.vm as any
  try {
    const opener = page.get('[data-tid=system-shutdown]').element as HTMLElement
    opener.focus()
    vm.onServiceMenu('klipper', true)
    const answer = vm.inlineQuestion('The print stops.', { title: 'Restart?', buttonFalseText: 'Keep printing', buttonTrueText: 'Restart' })
    await vm.$nextTick()
    const no = document.querySelector<HTMLButtonElement>('[data-tid=system-question-no]')!
    expect(no.textContent).toContain('Keep printing')
    expect(document.activeElement).toBe(no)
    expect(vm.serviceMenu).toBe('')
    vm.onServiceMenu('klipper', true)
    expect(vm.serviceMenu).toBe('')
    no.click()
    expect(await answer).toBe(false)
    await vm.$nextTick()
    expect(document.activeElement).toBe(opener)
    expect(document.querySelector('.system-sheet')).toBeNull()
  } finally {
    page.destroy()
    vi.advanceTimersByTime(500)
    vi.useRealTimers()
  }
})
