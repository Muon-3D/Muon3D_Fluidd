/* eslint-disable vue/one-component-per-file -- small ones, for the tests */
import Vue from 'vue'
import { shallowMount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import HomeCommand from '@/components/control/HomeCommand'
import StateMixin from '@/mixins/state'
import { EventBus } from '@/eventBus'
import { clearNotice } from '@/services/control/hand-queue'
import { scriptsInFlight } from '@/services/control/safe-move'
import { panelStore, waits } from '@/components/control/__tests__/panel-fixture'
import stopPress from '@/directives/stop-press'
import { calledFor, opened } from '../late'

// KAN-13865: from the press that opens the search on, what is typed belongs to it. The page's own keys home the printer
// (Shift+H), pause and resume a print (Shift+P): while the search is still being fetched, none of that may reach them.
const send = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: send, serverFilesListRoot: vi.fn() } }))
vi.mock('@/services/printer-pages', async original => ({ ...(await original<object>()), activeSlug: () => 'hazel-1234', isActiveSlug: (slug: string) => slug === 'hazel-1234', isForeignSlug: () => false, knownPrinters: () => [] }))

const Box = Vue.extend({
  data: () => ({ open: false }),
  created () { EventBus.bus.$on('search', this.show) },
  beforeDestroy () { EventBus.bus.$off('search', this.show) },
  methods: {
    show () {
      this.open = true
      setTimeout(() => (this.$refs.box as HTMLInputElement).focus(), 50) // as CommandBar does
    }
  },
  render (h) { return this.open ? h('input', { ref: 'box' }) : h() }
})

const said: string[] = []
const hear = (m: { text?: string }) => { said.push(m.text ?? '') }
const stopKey = vi.fn()
let mounted: Array<{ destroy: () => void }> = []
let arrive: (part?: { default: typeof Vue }) => void
let fail: (error: Error) => void
const load = vi.fn(() => new Promise<{ default: typeof Vue }>((resolve, reject) => { arrive = resolve as typeof arrive; fail = reject }))

function key (name: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}
const ctrlK = () => key('k', { ctrlKey: true })
const typeH = (target?: EventTarget) => key('H', { shiftKey: true }, target)
const homed = () => send.mock.calls.filter(([script]) => script === 'G28').length
const search = () => calledFor(load, ['search'], { key: event => event.ctrlKey && event.key === 'k' ? 'search' : null, keys: true })

/** The page itself: its real key handler, listening as App does, and the real "Home all". */
function openPage () {
  const store = panelStore()
  store.state.config.uiSettings.general.enableKeyboardShortcuts = true
  Object.assign(store.getters, { 'config/getDisplayName': 'Hazel', 'printer/getPrinterState': 'ready' })
  Vue.set(store.state.printer.printer, 'idle_timeout', { state: 'Ready' })
  Vue.set(store.state.printer.printer, 'print_stats', { state: 'standby' })
  const mocks = { $store: store, $waits: waits, $route: { params: { printer: 'hazel-1234' }, fullPath: '/hazel-1234', meta: {} }, $vuetify: { breakpoint: {} } }
  const page = shallowMount(Vue.extend({
    mixins: [StateMixin],
    data: () => ({ enableKeyboardShortcuts: true, connection: { stale: false }, foreignPrinterRoute: false, connectedPrinterPage: true }),
    methods: { handleGoKey: () => false },
    render: h => h('div')
  }), { mocks })
  const onKey = (event: KeyboardEvent) => (App as any).options.methods.handleKeyDown.call(page.vm, event)
  const onStop = (event: KeyboardEvent) => { if (event.ctrlKey && event.shiftKey && event.key === 'E') stopKey() }
  window.addEventListener('keydown', onStop, true)
  window.addEventListener('keydown', onKey, false)
  mounted.push(page, shallowMount(HomeCommand, { mocks }), { destroy: () => { window.removeEventListener('keydown', onStop, true); window.removeEventListener('keydown', onKey, false) } })
}

function add (component: any, options: object = {}) {
  const wrapper = mount(component, { attachTo: document.body, ...options })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers()
  EventBus.bus.$on('flashMessage', hear)
  openPage()
})
afterEach(async () => {
  mounted.forEach(w => w.destroy())
  await vi.advanceTimersByTimeAsync(2000) // what is still dropped or looked for ends here, not in the next test
  mounted = []
  said.length = 0
  EventBus.bus.$off('flashMessage', hear)
  clearNotice()
  scriptsInFlight.count = 0
  vi.clearAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('Ctrl K, then typing, while the search is still being fetched', () => {
  it('H alone homes the printer: the page\'s keys are the real ones', () => {
    add(search())
    typeH()
    expect(homed()).toBe(1)
  })

  it('nothing is sent, as long as it takes, until the box has the focus', async () => {
    const wrapper = add(search())
    ctrlK()
    for (let i = 0; i < 9; i++) {
      expect(typeH().defaultPrevented).toBe(true)
      key('P', { shiftKey: true })
      key('u')
      await vi.advanceTimersByTimeAsync(1000)
    }
    arrive({ default: Box })
    await vi.advanceTimersByTimeAsync(40)
    // Drawn, but the box has no focus yet.
    expect(wrapper.find('input').exists()).toBe(true)
    typeH()
    await vi.advanceTimersByTimeAsync(100)
    expect(document.activeElement?.tagName).toBe('INPUT')
    expect(typeH(document.activeElement!).defaultPrevented).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it('from a text box too: Enter there does not send what stands in it', () => {
    const line = document.body.appendChild(document.createElement('input'))
    const entered = vi.fn()
    line.addEventListener('keydown', entered)
    line.focus()
    add(search())
    key('k', { ctrlKey: true }, line)
    entered.mockClear()
    expect(key('Enter', {}, line).defaultPrevented).toBe(true)
    expect(key('Enter', { ctrlKey: true }, line).defaultPrevented).toBe(true)
    expect(entered).not.toHaveBeenCalled()
  })

  it('the emergency stop\'s key gets through', () => {
    add(search())
    ctrlK()
    key('E', { ctrlKey: true, shiftKey: true })
    expect(stopKey).toHaveBeenCalledOnce()
  })

  it('it says that it is opening; Esc gives up, and then it does not come after all', async () => {
    const wrapper = add(search())
    ctrlK()
    await vi.advanceTimersByTimeAsync(400)
    expect(wrapper.find('[role="status"]').text()).toContain('Opening…')
    key('Escape')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    typeH()
    expect(homed()).toBe(1)
    arrive({ default: Box })
    await vi.advanceTimersByTimeAsync(600)
    expect(wrapper.find('input').exists()).toBe(false)
  })

  // The next Ctrl K comes at once here, and is not one of the keys that are dropped.
  it.each([
    ['cannot be fetched', () => fail(new Error('offline'))],
    ['is answered with nothing by the page\'s own recovery', () => arrive(undefined)]
  ])('its file %s: that is said, the page has its keys again, and the next press asks again', async (_, end) => {
    const wrapper = add(search())
    ctrlK()
    end()
    await vi.advanceTimersByTimeAsync(0)
    expect(said).toEqual(["Couldn't load this. Try again."])
    ctrlK()
    expect(load).toHaveBeenCalledTimes(2)
    arrive({ default: Box })
    await vi.advanceTimersByTimeAsync(600)
    expect(wrapper.find('input').exists()).toBe(true)
    expect(said).toHaveLength(1)
  })

  it('a file fetched ahead that fails says nothing: nobody asked for it', async () => {
    add(search())
    fail(new Error('offline'))
    await vi.advanceTimersByTimeAsync(0)
    expect(said).toEqual([])
  })
})

/** The emergency stop's own button, with its real directive; Enter and Space press it as a browser does, unless they are taken. */
function stopButton (html = '<button v-stop-press="aim">Stop</button>') {
  const sent = vi.fn()
  const wrapper = add({ directives: { stopPress }, methods: { aim: () => sent }, template: `<div>${html}</div>` })
  const button = wrapper.find('button').element as HTMLButtonElement
  button.focus()
  const press = (name: string) => {
    const down = key(name, {}, button)
    const up = new KeyboardEvent('keyup', { key: name, bubbles: true, cancelable: true })
    button.dispatchEvent(up)
    if (!down.defaultPrevented && !up.defaultPrevented) button.click()
  }
  return { sent, button, press }
}

/** At an ordinary speed; capitals with Shift. */
async function type (text: string, target?: EventTarget) {
  for (const letter of text) {
    key(letter, { shiftKey: letter !== letter.toLowerCase() }, target)
    await vi.advanceTimersByTimeAsync(180)
  }
}
const commands = () => send.mock.calls.length

describe('the stop is never held up by a file', () => {
  const states: Array<[string, () => Promise<void>]> = [
    ['is on its way', async () => { ctrlK() }],
    ['has just failed', async () => { ctrlK(); fail(new Error('offline')); await vi.advanceTimersByTimeAsync(0) }]
  ]

  it.each(states.flatMap(([when, start]) => ['Enter', ' '].map(name => [name === ' ' ? 'Space' : name, when, name, start] as const)))(
    '%s on the focused stop sends it while a file %s', async (_, _when, name, start) => {
      const { sent, press } = stopButton()
      add(search())
      await start()
      press(name)
      expect(sent).toHaveBeenCalledOnce()
    })

  it.each(states)('the dots that hold the stop open, and Tab leads there, while a file %s', async (_, start) => {
    const { button } = stopButton('<button data-stop-menu><i>…</i></button>')
    add(search())
    await start()
    const heard = vi.fn()
    button.addEventListener('keydown', heard)
    for (const name of ['Enter', ' ', 'ArrowDown']) expect(key(name, {}, button.firstElementChild!).defaultPrevented).toBe(false)
    expect(heard).toHaveBeenCalledTimes(3)
    expect(key('Tab').defaultPrevented).toBe(false)
    expect(key('Tab', { shiftKey: true }).defaultPrevented).toBe(false)
  })

  it.each(states)('a card\'s three dots on All printers and the menu they open lead to its stop, while a file %s', async (_, start) => {
    const wrapper = add({
      template: `<div>
      <button class="hcard__more printer-more"><i>…</i></button>
      <div class="home-card-menu"><button class="cards">Stop print</button></div>
      <div class="v-menu__content menu-with-stop"><button class="list">Stop print</button></div>
    </div>`
    })
    add(search())
    await start()
    const through = (name: string, at: string) => !key(name, {}, wrapper.find(at).element).defaultPrevented
    for (const name of ['Enter', ' ', 'ArrowDown']) expect(through(name, '.printer-more i')).toBe(true)
    for (const at of ['.cards', '.list']) {
      for (const name of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) expect(through(name, at)).toBe(true)
      // Another entry is not the stop: pressing that waits, as everything else does.
      for (const name of ['Enter', ' ']) expect(through(name, at)).toBe(false)
    }
    for (const at of ['.printer-more', '.cards', '.list']) await type('Cool down Home', wrapper.find(at).element)
    expect(commands()).toBe(0)
  })

  it.each(states)('but a word typed with the focus on the stop is still not the page\'s, while a file %s', async (_, start) => {
    const { sent, button } = stopButton()
    add(search())
    await start()
    await type('Cool down Home', button)
    expect(commands()).toBe(0)
    // Its spaces press the stop, as on any button; this one has no browser under it that would.
    expect(sent).not.toHaveBeenCalled()
  })
})

describe('after a file that failed', () => {
  it('a whole sentence can be typed to its end; the page has its keys back after a second of quiet', async () => {
    add(search())
    ctrlK()
    fail(new Error('offline'))
    await vi.advanceTimersByTimeAsync(0)
    await type('Cool down PLA, Home and Pause')
    expect(commands()).toBe(0)
    await vi.advanceTimersByTimeAsync(1000)
    typeH()
    expect(homed()).toBe(1)
  })

  it('a press elsewhere ends that: what is typed in another box from then on is that box\'s', async () => {
    const line = document.body.appendChild(document.createElement('input'))
    add(search())
    ctrlK()
    fail(new Error('offline'))
    await vi.advanceTimersByTimeAsync(0)
    expect(key('a', {}, line).defaultPrevented).toBe(true)
    line.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(key('a', {}, line).defaultPrevented).toBe(false)
  })

  it('asked again at once and there: the first letters are the box\'s, not dropped for the failure before', async () => {
    add(search())
    ctrlK()
    fail(new Error('offline'))
    await vi.advanceTimersByTimeAsync(0)
    ctrlK()
    arrive({ default: Box })
    await vi.advanceTimersByTimeAsync(100)
    expect(document.activeElement?.tagName).toBe('INPUT')
    expect(key('c', {}, document.activeElement!).defaultPrevented).toBe(false)
  })
})

describe('giving up without a keyboard', () => {
  it('a press anywhere: the keys are free, and the search does not come after all', async () => {
    const wrapper = add(search())
    ctrlK()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    typeH()
    expect(homed()).toBe(1)
    arrive({ default: Box })
    await vi.advanceTimersByTimeAsync(600)
    expect(wrapper.find('input').exists()).toBe(false)
    expect(said).toEqual([])
  })

  it('ten seconds: said in words, and it does not come after all', async () => {
    const wrapper = add(search())
    ctrlK()
    await vi.advanceTimersByTimeAsync(9_900)
    expect(said).toEqual([])
    await vi.advanceTimersByTimeAsync(100)
    expect(said).toEqual(["Couldn't load this. Try again."])
    // Still being typed: held as after a failure.
    typeH()
    expect(commands()).toBe(0)
    await vi.advanceTimersByTimeAsync(1000)
    typeH()
    expect(homed()).toBe(1)
    arrive({ default: Box })
    await vi.advanceTimersByTimeAsync(600)
    expect(wrapper.find('input').exists()).toBe(false)
    ctrlK()
    await vi.advanceTimersByTimeAsync(600)
    expect(said).toHaveLength(1)
  })
})

describe('a dialog that is opened by a press, "Sign in" among them', () => {
  const Form = Vue.extend({ props: { value: Boolean, initialMode: { type: String, default: '' } }, mounted () { (this.$el as HTMLElement).focus() }, render (h) { return h('input', { attrs: { 'data-mode': this.initialMode } }) } })
  const button = (options = {}) => Vue.extend({
    components: { late: opened(load, options) },
    data: () => ({ open: false }),
    template: '<div><button @click="open = true" /><late v-if="open" v-model="open" initial-mode="sign-in" /></div>'
  })

  it('"Harry" typed at once homes nothing, and the dialog gets what it is given', async () => {
    const wrapper = add(button())
    await wrapper.find('button').trigger('click')
    typeH()
    arrive({ default: Form })
    await vi.advanceTimersByTimeAsync(600)
    expect(send).not.toHaveBeenCalled()
    expect(wrapper.find('input').attributes('data-mode')).toBe('sign-in')
  })

  it('a file that cannot be fetched: said in words, closed again, and the next press works', async () => {
    const wrapper = add(button())
    await wrapper.find('button').trigger('click')
    fail(new Error('offline'))
    await vi.advanceTimersByTimeAsync(0)
    expect(said).toEqual(["Couldn't load this. Try again."])
    expect((wrapper.vm as any).open).toBe(false)
    // It failed at once, and "Harry" is still being typed.
    typeH()
    await vi.advanceTimersByTimeAsync(900)
    typeH()
    expect(send).not.toHaveBeenCalled()
    key('E', { ctrlKey: true, shiftKey: true })
    expect(stopKey).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1000) // a second of quiet
    typeH()
    expect(homed()).toBe(1)
    await wrapper.find('button').trigger('click')
    arrive({ default: Form })
    await vi.advanceTimersByTimeAsync(600)
    expect(load).toHaveBeenCalledTimes(2)
    expect(wrapper.find('input').exists()).toBe(true)
  })

  it('a tap on the dialog that has just come does not close it again', async () => {
    const wrapper = add(button())
    await wrapper.find('button').trigger('click')
    arrive({ default: Form })
    await vi.advanceTimersByTimeAsync(10)
    wrapper.find('input').element.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(600)
    expect((wrapper.vm as any).open).toBe(true)
    expect(wrapper.find('input').exists()).toBe(true)
  })

  it('a menu that stays in the page is asked for again each time it opens', async () => {
    const menu = Vue.extend({ components: { late: opened(load, { inline: true }) }, data: () => ({ open: true }), template: '<late :visible="open" @input="open = false" />' })
    const wrapper = add(menu)
    fail(new Error('offline'))
    await vi.advanceTimersByTimeAsync(0)
    expect((wrapper.vm as any).open).toBe(false)
    ;(wrapper.vm as any).open = true
    await wrapper.vm.$nextTick()
    expect(load).toHaveBeenCalledTimes(2)
    arrive({ default: Form })
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('input').exists()).toBe(true)
  })
})
