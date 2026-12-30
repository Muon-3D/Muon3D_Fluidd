import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import Vue, { nextTick } from 'vue'
import Vuetify from 'vuetify'
import i18n from '@/plugins/i18n'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import * as stop from '@/services/control/emergency-stop'
import StopMenu from '@/components/layout/StopMenu.vue'
import { STOP_HOLD_MS } from '@/components/layout/close-on-stop'
import HomeCard, { homeCardActions } from '../HomeCard.vue'
import TileActions from '../TileActions.vue'

Vue.use(Vuetify)

// KAN-13215 with KAN-13583: Emergency stop in a printer's menu goes as the button goes down, for the printer the entry
// names then, whatever the list does before that press is over.

const tile = activePrintTile('printing', 'viewer')
const $store = { state: { config: { apiUrl: '' } }, getters: {} }
const stubs = { 'printer-still': true, 'route-icons': true, 'tone-pill': true, 'shared-with-row': true, 'timer-pill': true, 'frame-icon': true, 'stop-mark': true }

const mouse = (el: EventTarget, type: string, init: MouseEventInit = {}) =>
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail: 1, ...init }))

/** Each menu is opened at a spot of its own: a quick second press at one spot is a rule of its own (second-press.ts). */
let spot = 0
const elsewhere = () => {
  spot += 50
  return { clientX: spot, clientY: 300 }
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const frames = () => wait(60)

interface Menu {
  /** Opens the menu and gives its Emergency stop. */
  open: () => Promise<HTMLElement>;
  /** The list sorts itself anew: the same place now shows another printer. */
  resort: () => unknown;
  isOpen: () => boolean;
}

function card (): Menu {
  const of = (name: string) => ({ ...tile, name, entry: { ...tile.entry, name } })
  const propsData = { ...homeCardActions.homeCardModel(of('Oak'), true, false, false, false), href: '/oak' }
  const w = mount(HomeCard as any, { i18n, propsData, stubs, mocks: { $store }, attachTo: document.body })
  return {
    open: async () => {
      // The card hands its button to the menu once it is drawn.
      await nextTick()
      mouse(w.get('.hcard__more').element, 'click', elsewhere())
      await frames()
      return w.get('[data-action="estop"]').element as HTMLElement
    },
    resort: () => w.setProps({ tile: of('Maple') }),
    isOpen: () => !!(w.vm as any).menuOpen
  }
}

function row (): Menu {
  const w = mount(TileActions, { vuetify: new Vuetify(), i18n, propsData: { name: 'Oak', actions: [], entry: tile.entry }, stubs, mocks: { $store }, attachTo: document.body })
  return {
    open: async () => {
      mouse(w.get('button').element, 'click', elsewhere())
      await frames()
      return document.querySelector<HTMLElement>('[data-action="estop"]')!
    },
    resort: () => w.setProps({ name: 'Maple', entry: { ...tile.entry } }),
    isOpen: () => (w.vm as any).open
  }
}

function bar (): Menu {
  let open = 'Oak'
  const aim = () => {
    const name = open
    return Object.assign(() => stop.sendStop({ id: null, apiUrl: '', name, store: null }), { printer: name })
  }
  const w = mount(StopMenu, { vuetify: new Vuetify(), propsData: { nameOf: () => open, aim }, stubs, mocks: { $route: { fullPath: '/' } }, attachTo: document.body })
  return {
    open: async () => {
      mouse(w.get('[data-tid="estop-menu"]').element, 'click', elsewhere())
      await frames()
      return document.querySelector<HTMLElement>('.stop-menu__stop')!
    },
    resort: async () => { open = 'Maple' },
    isOpen: () => (w.vm as any).open
  }
}

describe.each([['a card\'s menu', card], ['a list row\'s menu', row], ['the top bar\'s menu', bar]])('Emergency stop in %s', (_, make) => {
  let send: MockInstance<Parameters<typeof stop.sendStop>, ReturnType<typeof stop.sendStop>>
  const names = () => send.mock.calls.map(([target]) => target!.name)

  beforeEach(() => {
    document.body.innerHTML = '<div data-app="true"></div>'
    send = vi.spyOn(stop, 'sendStop').mockResolvedValue('stopped')
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('goes as the button goes down, and closes the menu; the release and its click add nothing', async () => {
    const menu = make()
    const entry = await menu.open()
    expect(send).not.toHaveBeenCalled()
    mouse(entry, 'mousedown')
    expect(names()).toEqual(['Oak'])
    mouse(entry, 'mouseup')
    mouse(entry, 'click')
    expect(names()).toEqual(['Oak'])
    // Still there for a second press, and gone a moment after it.
    await wait(STOP_HOLD_MS - 200)
    expect(menu.isOpen()).toBe(true)
    await wait(400)
    expect(menu.isOpen()).toBe(false)
  })

  it.each(['mouse', 'touch', 'Enter'])('takes a second press by %s: a second stop of the same printer, then closes', async way => {
    const menu = make()
    const entry = await menu.open()
    const press = async () => {
      if (way === 'mouse') {
        for (const type of ['mousedown', 'mouseup', 'click']) mouse(entry, type)
      } else if (way === 'touch') {
        const one = { identifier: 1, target: entry, clientX: 5, clientY: 5 }
        for (const [type, down] of [['touchstart', [one]], ['touchend', []]] as const) {
          const event = new Event(type, { bubbles: true, cancelable: true })
          Object.defineProperties(event, { changedTouches: { value: [one] }, touches: { value: down } })
          entry.dispatchEvent(event)
        }
      } else {
        entry.focus()
        const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
        Object.defineProperty(enter, 'keyCode', { value: 13 })
        entry.dispatchEvent(enter)
      }
      await wait(0)
    }
    await press()
    await wait(150)
    expect(menu.isOpen()).toBe(true)
    await press()
    expect(names()).toEqual(['Oak', 'Oak'])
    // Counted from the last press.
    await wait(STOP_HOLD_MS - 200)
    expect(menu.isOpen()).toBe(true)
    await wait(400)
    expect(menu.isOpen()).toBe(false)
    expect(names()).toEqual(['Oak', 'Oak'])
  })

  it('goes to the printer it named as the button went down, never to the one the list puts there meanwhile', async () => {
    const menu = make()
    const entry = await menu.open()
    mouse(entry, 'pointerdown')
    await menu.resort()
    mouse(entry, 'mousedown')
    mouse(entry, 'mouseup')
    mouse(entry, 'click')
    expect(names()).toEqual(['Oak'])
  })

  it('a finger sends once, as it lands', async () => {
    const menu = make()
    const entry = await menu.open()
    const one = { identifier: 1, target: entry, clientX: 5, clientY: 5 }
    const land = new Event('touchstart', { bubbles: true, cancelable: true })
    Object.defineProperties(land, { changedTouches: { value: [one] }, touches: { value: [one] } })
    entry.dispatchEvent(land)
    expect(names()).toEqual(['Oak'])
    const lift = new Event('touchend', { bubbles: true, cancelable: true })
    Object.defineProperties(lift, { changedTouches: { value: [one] }, touches: { value: [] } })
    entry.dispatchEvent(lift)
    expect(lift.defaultPrevented).toBe(true)
    expect(names()).toEqual(['Oak'])
  })

  it('Enter on it sends once', async () => {
    const entry = await make().open()
    entry.focus()
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    // Vuetify still reads the number.
    Object.defineProperty(enter, 'keyCode', { value: 13 })
    entry.dispatchEvent(enter)
    await frames()
    expect(names()).toEqual(['Oak'])
  })

  it('a press that could not send says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    send.mockImplementation(() => { throw new Error('no') })
    const entry = await make().open()
    mouse(entry, 'mousedown')
    await nextTick()
    await nextTick()
    expect([stop.stopState.phase, stop.stopState.why, stop.stopState.printerName]).toEqual(['failed', 'unsent', 'Oak'])
    stop.dismissStop()
  })
})
