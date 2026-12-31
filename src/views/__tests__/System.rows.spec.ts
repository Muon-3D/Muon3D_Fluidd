import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import System from '@/views/System.vue'
import { askOnSystemPage } from '@/services/system/restart'

vi.mock('@/api/socketActions', () => {
  const calls: Record<string, unknown> = {}
  return { SocketActions: new Proxy({}, { get: (_, name: string) => (calls[name] ??= vi.fn()) }) }
})
vi.mock('@/services/printer-pages', async original => ({ ...await original<Record<string, unknown>>(), activeSlug: () => 'walnut', isActiveSlug: () => true }))

/** The page as it is drawn, for what a press on its rows does (KAN-15200). */
function show () {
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
    computed: { isMobileViewport: () => false, factTiles: () => [], bars: () => [], health: () => ({ tone: '', text: '' }), boards: () => [], activity: () => [], hostFacts: () => [], networkingFacts: () => [] },
    router: new VueRouter(),
    mocks: {
      $store: { state, getters, dispatch: vi.fn(), commit: vi.fn() },
      $httpClient: { get: vi.fn(async () => ({ status: 404 })), post: vi.fn() },
      $confirm: vi.fn(),
      $waits: {}
    },
    stubs: ['router-link', 'v-menu', 'frame-icon', 'tone-pill']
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

describe('KAN-15384: a press belongs to the place where it began', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('at 320×640 a touch at the former Keep printing position cannot restart the printer', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const root = document.documentElement
    vi.spyOn(root, 'clientWidth', 'get').mockReturnValue(320)
    vi.spyOn(root, 'clientHeight', 'get').mockReturnValue(640)
    const bar = document.body.appendChild(document.createElement('nav'))
    bar.className = 'app-tab-bar__tabs'
    bar.getBoundingClientRect = () => new DOMRect(0, 575, 320, 65)
    const page = show()
    try {
      const vm = page.vm as any
      vm.printAtStake = () => true
      vm.lookForUpdate = vi.fn()
      vm.stillMeant = vi.fn(async () => true)
      vm.hostReboot = vi.fn()
      vm.restartPrinter()
      await vm.$nextTick()
      const yes = page.find('[data-tid="system-question-yes"]')
      expect(page.find('[data-tid="system-question-no"]').text()).toBe('Keep printing')
      const ask = vm.$refs.ask
      let top = 100
      ask.getBoundingClientRect = () => new DOMRect(0, top, 320, 300)
      ask.scrollIntoView = () => { top = 575 - 8 - 300 }
      // Two 44 px answers with an 8 px gap, sticky just above the tabs.
      const yesTop = () => Math.min(top + 300 - 23, 575 - 8) - 44
      vm.$refs.yesButton.getBoundingClientRect = () => new DOMRect(100, yesTop(), 180, 44)
      await vi.advanceTimersByTimeAsync(1500)
      top = 350
      expect(yesTop() - 52).toBe(471)
      await vi.advanceTimersByTimeAsync(400)
      expect(yesTop()).toBe(500)
      await vi.advanceTimersByTimeAsync(250)
      await yes.trigger('touchstart', { touches: [{ clientY: 508 }] })
      await vi.advanceTimersByTimeAsync(460)
      expect(vm.yesReady).toBe(true)
      await yes.trigger('touchend', { touches: [] })
      await yes.trigger('click', { clientY: 508 })
      expect(vm.stillMeant).not.toHaveBeenCalled()
      expect(vm.hostReboot).not.toHaveBeenCalled()
      expect(vm.question).not.toBeNull()
    } finally {
      page.destroy()
      bar.remove()
    }
  })

  it.each(['touch', 'pointer', 'Space', 'held Space', 'pointer then touch'])('%s starts during the wait and ends after it', async input => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
    const page = show()
    try {
      const vm = page.vm as any
      const answer = vm.inlineQuestion('Stop the print?', { title: 'Restart?', buttonTrueText: 'Restart' })
      await vm.$nextTick()
      const yes = page.find('[data-tid="system-question-yes"]')
      await vi.advanceTimersByTimeAsync(1000)
      const space = input.endsWith('Space')
      if (space) vm.yesMovedAt = performance.now()
      else if (input === 'touch') vm.shownAt = performance.now()
      else vm.onRowsMoved()
      await vi.advanceTimersByTimeAsync(250)
      const key = { key: ' ', keyCode: 32 }
      if (space) await yes.trigger('keydown', key)
      else await yes.trigger(input === 'touch' ? 'touchstart' : 'pointerdown')
      await vi.advanceTimersByTimeAsync(input === 'held Space' ? 3200 : 460)
      if (input === 'pointer then touch') await yes.trigger('touchstart')
      if (space) await yes.trigger('keyup', key)
      else await yes.trigger(input === 'touch' ? 'touchend' : 'pointerup')
      await yes.trigger('click')
      expect(vm.question).not.toBeNull()
      // A fresh activation without a preceding press uses its own time.
      await yes.trigger('click')
      expect(await answer).toBe(true)
    } finally {
      page.destroy()
    }
  })
})
