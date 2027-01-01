import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuetify from 'vuetify/lib'
import { mount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import System from '@/views/System.vue'
import { askOnSystemPage } from '@/services/system/restart'

Vue.use(Vuetify)

vi.mock('@/api/socketActions', () => {
  const calls: Record<string, unknown> = {}
  return { SocketActions: new Proxy({}, { get: (_, name: string) => (calls[name] ??= vi.fn()) }) }
})
vi.mock('@/services/printer-pages', async original => ({ ...await original<Record<string, unknown>>(), activeSlug: () => 'walnut', isActiveSlug: () => true }))

/** The page as it is drawn, for what a press on its rows does (KAN-15200). */
function show (mobile = () => false) {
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
  return mount(System, {
    vuetify: new Vuetify(),
    attachTo: document.body,
    computed: { isMobileViewport: mobile, factTiles: () => [], bars: () => [], health: () => ({ tone: '', text: '' }), boards: () => [], activity: () => [], hostFacts: () => [], networkingFacts: () => [] },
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

describe('where the System question is answered', () => {
  const sheet = () => document.querySelector('.v-bottom-sheet.v-dialog--active')
  const question = () => document.querySelector('[data-tid="system-question"]')
  const ask = (vm: any) => vm.inlineQuestion('Printing', { title: 'Restart?', buttonTrueText: 'Restart' })
  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

  function setup (mobile = () => true) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] })
    document.body.setAttribute('data-app', 'true')
    const page = show(mobile)
    const vm = page.vm as any
    return { vm, answer: ask(vm), page }
  }

  afterEach(async () => {
    await tick(500)
    vi.useRealTimers()
    document.body.classList.remove('muon-stale')
    document.body.removeAttribute('data-app')
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  it.each(['grip', 'Escape', 'yes', 'no'])('%s resolves once and pauses taps on exposed controls for 400 ms', async way => {
    const { page, answer } = setup()
    await tick(1000)
    expect(sheet()?.contains(question())).toBe(true)
    expect(document.activeElement).toBe(question()!.querySelector('[data-tid=system-question-no]'))
    if (way === 'Escape') {
      question()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }))
    } else {
      question()!.querySelector<HTMLElement>(way === 'grip' ? '.sys__grip' : `[data-tid="system-question-${way}"]`)!.click()
    }
    await tick()
    expect(question()).toBeNull()
    expect(await answer).toBe(way === 'yes')
    const power = document.body.appendChild(document.createElement('button'))
    const stop = document.body.appendChild(document.createElement('button'))
    stop.className = 'header-stop'
    power.onclick = vi.fn()
    stop.onclick = vi.fn()
    await tick(399)
    power.click()
    stop.click()
    expect(power.onclick).not.toHaveBeenCalled()
    expect(stop.onclick).toHaveBeenCalledOnce()
    await tick(1)
    power.click()
    expect(power.onclick).toHaveBeenCalledOnce()
    page.destroy()
  })

  it('starts the wait when the sheet finishes entering even if the last few pixels barely move', async () => {
    const { vm, page } = setup()
    await tick()
    sheet()!.classList.add('bottom-sheet-transition-enter-active')
    await tick(800)
    vm.answerQuestion(true)
    expect(vm.question).toBeTruthy()
    sheet()!.classList.remove('bottom-sheet-transition-enter-active')
    await tick(699)
    vm.answerQuestion(true)
    expect(vm.question).toBeTruthy()
    await tick(1)
    expect(vm.yesReady).toBe(true)
    vm.answerQuestion(false)
    page.destroy()
  })

  it('keeps the card and ordinary clicks on a computer', async () => {
    const { page, answer } = setup(() => false)
    await tick()
    expect(question()?.parentElement).toBe(page.find('[data-tid=system-restart]').element)
    expect(sheet()).toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(await answer).toBe(false)
    const other = document.body.appendChild(document.createElement('button'))
    other.onclick = vi.fn()
    other.click()
    expect(other.onclick).toHaveBeenCalledOnce()
    page.destroy()
  })

  it('counts the slide and both changes of place as moves of the same question', async () => {
    const media = new EventTarget() as EventTarget & { matches: boolean }
    media.matches = true
    vi.stubGlobal('matchMedia', (query: string) => query.includes('any-pointer: coarse') ? media : { matches: false })
    const { vm, answer, page } = setup(() => false)
    await tick(300)
    const first = vm.question
    expect(sheet()?.contains(question())).toBe(true)
    const button = vm.$refs.yesButton
    let top = 300
    button.getBoundingClientRect = () => ({ left: 0, top, width: 150, height: 46 })
    await tick(100)
    top = 120
    await tick(699)
    vm.answerQuestion(true)
    expect(vm.question).toBe(first)
    await tick(1)
    expect(vm.yesReady).toBe(true)
    for (const matches of [false, true]) {
      media.matches = matches
      media.dispatchEvent(new Event('change'))
      await tick()
      expect(!!sheet()).toBe(matches)
      expect(page.element.contains(question())).toBe(!matches)
      await tick(599)
      vm.answerQuestion(true)
      expect(vm.question).toBe(first)
      await tick(101)
      expect(vm.yesReady).toBe(true)
    }
    vm.answerQuestion(true)
    expect(await answer).toBe(true)
    page.destroy()
  })

  it('cannot confirm through a sheet when the route has gone stale', async () => {
    const { page, vm, answer } = setup()
    await tick(900)
    page.element.parentElement!.classList.add('muon-stale')
    vm.$refs.yesButton.click()
    await tick()
    expect(vm.question).toBeNull()
    expect(await answer).toBe(false)
    page.destroy()
  })
})
