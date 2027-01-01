import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import Vuetify from 'vuetify/lib'
import { mount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import System from '@/views/System.vue'
import { noteStopPressed } from '@/services/print-start/interrupt'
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

  it.each(['grip', 'Escape', 'yes', 'no'])('%s resolves once and takes no second press of a double one where the sheet was', async way => {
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
    const press = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    await tick(499)
    press(power)
    press(stop)
    expect(power.onclick).not.toHaveBeenCalled()
    expect(stop.onclick).toHaveBeenCalledOnce()
    await tick(1)
    press(power)
    expect(power.onclick).toHaveBeenCalledOnce()
    page.destroy()
  })

  it('starts the wait when the sheet finishes entering even if the last few pixels barely move', async () => {
    const { vm, page } = setup()
    // A moment after it was asked: a command search it came from has closed by then.
    expect(sheet()).toBeNull()
    await tick(60)
    sheet()!.classList.add('bottom-sheet-transition-enter-active')
    await tick(800)
    vm.answerQuestion(true)
    expect(vm.question).toBeTruthy()
    sheet()!.classList.remove('bottom-sheet-transition-enter-active')
    await tick(639)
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

  it('counts the slide as a move, and stays where it opened when the window changes', async () => {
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
    // Turned or widened: the question stays where it opened, ready as it was.
    media.matches = false
    media.dispatchEvent(new Event('change'))
    window.dispatchEvent(new Event('resize'))
    await tick(100)
    expect(sheet()?.contains(question())).toBe(true)
    expect(vm.question).toBe(first)
    vm.answerQuestion(true)
    expect(await answer).toBe(true)
    page.destroy()
  })

  it('takes no yes while something lies over it, nor right after', async () => {
    const { vm, answer, page } = setup()
    await tick(900)
    const button = vm.$refs.yesButton
    button.getBoundingClientRect = () => new DOMRect(0, 300, 150, 46)
    vm.$refs.ask.getBoundingClientRect = () => new DOMRect(0, 100, 300, 300)
    const prompt = document.body.appendChild(document.createElement('div'))
    let over: Element = button
    // Only the lower right corner of it is covered.
    const real = document.elementFromPoint
    document.elementFromPoint = (x: number, y: number) => x > 100 && y > 320 ? over : button
    await tick(700)
    expect(vm.yesReady).toBe(true)
    over = prompt
    await tick(100)
    expect(vm.yesReady).toBe(false)
    await tick(2000)
    vm.answerQuestion(true)
    expect(vm.question).not.toBeNull()
    // The press that closes the prompt, and the second one of a double press.
    over = button
    await tick(200)
    vm.answerQuestion(true)
    expect(vm.question).not.toBeNull()
    await tick(700)
    expect(vm.yesReady).toBe(true)
    vm.answerQuestion(true)
    expect(await answer).toBe(true)
    document.elementFromPoint = real
    page.destroy()
  })

  it('stays in the card while the printer cools for a shut down: nothing lies over "Keep it on"', async () => {
    const { vm, answer, page } = setup()
    vm.answerQuestion(false)
    await answer
    vm.$set(vm.runs, 'shutdown', { phase: 'cooling', title: 'Cooling the hotend: 210 °C', line: '', startedAt: 0 })
    const second = ask(vm)
    await tick(300)
    expect(sheet()).toBeNull()
    expect(page.element.contains(question())).toBe(true)
    vm.answerQuestion(false)
    expect(await second).toBe(false)
    page.destroy()
  })

  it('waits until the command search has closed', async () => {
    const search = document.body.appendChild(document.createElement('div'))
    search.className = 'v-dialog__content--active'
    const { vm, answer, page } = setup()
    await tick(3000)
    expect(vm.question).not.toBeNull()
    expect(sheet()).toBeNull()
    search.className = ''
    await tick(200)
    expect(sheet()?.contains(question())).toBe(true)
    vm.answerQuestion(false)
    expect(await answer).toBe(false)
    page.destroy()
  })

  it('a press that began before the yes took one is none, however late it is let go', async () => {
    const { vm, answer, page } = setup()
    await tick(300)
    const yes = vm.$refs.yesButton as HTMLElement
    const down = () => yes.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    const up = () => yes.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    down()
    await tick(1500)
    expect(vm.yesReady).toBe(true)
    up()
    expect(vm.question).not.toBeNull()
    down()
    up()
    expect(await answer).toBe(true)
    page.destroy()
  })

  it('beside the sheet, the second press of a double one reaches nothing on the page', async () => {
    const { vm, answer, page } = setup()
    await tick(900)
    vm.answerQuestion(false)
    expect(await answer).toBe(false)
    const power = document.body.appendChild(document.createElement('button'))
    power.onclick = vi.fn()
    power.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 200, clientY: 200, detail: 1 }))
    expect(power.onclick).not.toHaveBeenCalled()
    await tick(500)
    power.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 200, clientY: 200, detail: 1 }))
    expect(power.onclick).toHaveBeenCalledOnce()
    page.destroy()
  })

  it('closes as the stop is pressed, so that Try again is in reach', async () => {
    const { vm, answer, page } = setup()
    await tick(900)
    noteStopPressed()
    await tick()
    expect(vm.question).toBeNull()
    expect(await answer).toBe(false)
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
