import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import * as stop from '@/services/control/emergency-stop'
import { openingPress, pressCardStop, secondClick, swallowedClick, underPress } from '@/services/control/card-stop'
import LockedPrinterCard from '@/components/share/LockedPrinterCard.vue'
import FoundList from '../FoundList.vue'
import OfflineList from '../OfflineList.vue'
import PrintingNowCard from '../PrintingNowCard.vue'
import StopMark from '../StopMark.vue'
import TileActions from '../TileActions.vue'
import i18n from '@/plugins/i18n'
import Vuetify from 'vuetify'
import Vue from 'vue'

Vue.use(Vuetify)

const tile = activePrintTile('printing', 'viewer')
const stubs = { 'printer-still': true, 'printer-stage': true, 'route-icons': true, 'tone-pill': true, 'frame-icon': true, 'printer-access-request': true, 'tile-actions': true }

afterEach(() => { vi.restoreAllMocks() })

describe('every kind of card has the menu that ends in Emergency stop (KAN-12956)', () => {
  const offline = { ...tile, state: 'offline' as const }
  it.each([
    ['a nearby row', FoundList, { tiles: [tile], actionsFor: () => [], busyKey: null }],
    ['a nearby card', FoundList, { tiles: [tile], actionsFor: () => [], busyKey: null, cards: true }],
    ['an offline row', OfflineList, { tiles: [offline], actionsFor: () => [] }],
    ['a locked card', LockedPrinterCard, { name: 'Hazel', printerKey: tile.key, entry: tile.entry }],
    ['the Printing now card', PrintingNowCard, { tile, variant: 'card', controllable: false }]
  ])('%s', (_, component, propsData) => {
    const wrapper = mount(component as any, { i18n, propsData, stubs })
    expect(wrapper.findComponent(TileActions).props('entry')).toBe(tile.entry)
    wrapper.destroy()
  })

  it('only the second click of a double click is dropped: soon after, and where the first was', () => {
    const at = (detail: number, x: number, y: number) => ({ detail, clientX: x, clientY: y }) as MouseEvent
    const opened = openingPress(at(1, 100, 100))
    expect(secondClick(at(2, 100, 100), opened)).toBe(true)
    expect(secondClick(at(1, 106, 94), opened)).toBe(true)
    // Elsewhere, later, or by a key: taken at once.
    expect(secondClick(at(1, 100, 160), opened)).toBe(false)
    expect(secondClick(at(0, 100, 100), opened)).toBe(false)
    expect(secondClick(at(1, 100, 100), { ...opened!, at: Date.now() - 600 })).toBe(false)
    expect(openingPress(at(0, 0, 0))).toBeNull()
    expect(secondClick(at(1, 0, 0), null)).toBe(false)
  })

  it('a failed press says so on its own card, though another printer was stopped after it; the next press clears it', async () => {
    let failAsh: (o: 'failed') => void = () => {}
    const send = vi.spyOn(stop, 'sendStop')
      .mockImplementationOnce(() => new Promise(resolve => { failAsh = resolve }))
      .mockResolvedValue('stopped')
    const store = { state: { config: { apiUrl: '' } }, getters: {} }
    const entry = (id: string) => ({ ...tile.entry, key: id, endpointId: id, cloud: undefined })
    const mark = (id: string) => mount(StopMark, { propsData: { entry: entry(id), printerKey: id } })
    const ash = mark('ash')
    const hazel = mark('hazel')
    pressCardStop(entry('ash'), 'ash', store)
    pressCardStop(entry('hazel'), 'hazel', store)
    failAsh('failed')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(ash.text()).toContain('NOT confirmed')
    expect(hazel.text()).not.toContain('NOT confirmed')
    // Redrawn elsewhere (it went Offline, say), the card still says it.
    expect(mark('ash').text()).toContain('NOT confirmed')
    await pressCardStop(entry('ash'), 'ash', store)
    expect(ash.text()).not.toContain('NOT confirmed')
    expect(send).toHaveBeenCalledTimes(3)
  })
})

describe('KAN-13215 a press on the stop is never dropped', () => {
  const press = (target: Element) => ({ detail: 2, clientX: 100, clientY: 100, target }) as unknown as MouseEvent
  const opened = { at: Date.now(), x: 100, y: 100 }

  it('drops the second click of a double click on another entry, never on the stop', () => {
    document.body.innerHTML = '<div data-action="estop"><span id="words">Emergency stop</span></div><div data-action="open" id="open" />'
    expect(swallowedClick(press(document.getElementById('open')!), { ...opened, at: Date.now() })).toBe(true)
    expect(swallowedClick(press(document.getElementById('words')!), { ...opened, at: Date.now() })).toBe(false)
    document.body.innerHTML = ''
  })

  it('knows when the stop would lie under the press that opened the menu', () => {
    const box = { left: 40, right: 240, top: 90, bottom: 134 }
    expect(underPress(box, opened)).toBe(true)
    expect(underPress({ ...box, right: 80 }, opened)).toBe(false)
    expect(underPress(box, null)).toBe(false)
  })
})

describe('the menu with the stop never opens over the point that opened it (KAN-13215)', () => {
  // The three dots near each corner of a phone and of a computer window.
  const corners = [360, 1280].flatMap(win => [[12, 60], [win - 56, 60], [12, 700], [win - 56, 700]].map(([x, y]) => [win, x, y]))

  it.each(corners)('a %i px window, the dots at %i, %i', async (win, x, y) => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(win)
    const wrapper = mount(TileActions, { vuetify: new Vuetify(), i18n, propsData: { name: 'Hazel', actions: [], entry: tile.entry }, stubs })
    const dots = wrapper.find('button')
    dots.element.getBoundingClientRect = () => ({ left: x, right: x + 44, top: y, bottom: y + 44, width: 44, height: 44 }) as DOMRect
    // A real event: `detail`, which tells a press from a key, can only be given when it is made.
    dots.element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: x + 22, clientY: y + 22 }))
    await wrapper.vm.$nextTick()
    const menu = wrapper.findComponent({ name: 'v-menu' }).props()
    const width = Number(menu.maxWidth)
    const from = menu.right ? x + Number(menu.nudgeRight) : x + 44 - width - Number(menu.nudgeLeft)
    expect(width).toBeGreaterThanOrEqual(200)
    expect(Number(menu.minWidth)).toBe(width)
    expect(from).toBeGreaterThanOrEqual(0)
    expect(from + width).toBeLessThanOrEqual(win)
    // Farther than a double click reaches from the press.
    expect(x + 22 < from - 10 || x + 22 > from + width + 10).toBe(true)
    wrapper.destroy()
  })
})
