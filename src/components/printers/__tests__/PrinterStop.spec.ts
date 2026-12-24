import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import * as stop from '@/services/control/emergency-stop'
import LockedPrinterCard from '@/components/share/LockedPrinterCard.vue'
import FoundList from '../FoundList.vue'
import HomeCard, { homeCardActions } from '../HomeCard.vue'
import OfflineList from '../OfflineList.vue'
import PrintingNowCard from '../PrintingNowCard.vue'
import PrinterStop from '../PrinterStop.vue'
import PrinterDetailsDialog from '../PrinterDetailsDialog.vue'
import i18n from '@/plugins/i18n'
import { nextTick } from 'vue'

/** A real mouse event as the browser sends it (detail 1 = a pointer click), then Vue's next tick. trigger() can't set detail. */
async function mouse (el: { element: Element }, type: 'mousedown' | 'mouseup' | 'click') {
  el.element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail: 1 }))
  await nextTick()
}

const tile = activePrintTile('printing', 'viewer')
const stubs = { 'printer-still': true, 'printer-stage': true, 'route-icons': true, 'tone-pill': true, 'shared-with-row': true, 'timer-pill': true, 'frame-icon': true, 'printer-access-request': true }

afterEach(() => { vi.restoreAllMocks() })

describe('emergency stop on the printers page (KAN-12733)', () => {
  it('one press sends it, with no question, and the card under it hears nothing', async () => {
    const send = vi.spyOn(stop, 'sendStop').mockResolvedValue('stopped')
    const under = vi.fn()
    const wrapper = mount({
      components: { PrinterStop },
      data: () => ({ entry: tile.entry }),
      methods: { under },
      template: '<div @click="under" @mousedown="under"><printer-stop :entry="entry" name="Hazel" /></div>'
    }, { mocks: { $store: { state: { config: { apiUrl: '' } }, getters: {} } } })
    const button = wrapper.get('button')
    await mouse(button, 'mousedown')
    await mouse(button, 'click')
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toMatchObject({ name: 'Hazel' })
    expect((button.element as HTMLButtonElement).disabled).toBe(false)
    expect(under).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('down on Oak, the list re-sorts, the late click sends nothing more, never to Maple', async () => {
    const send = vi.spyOn(stop, 'sendStop').mockResolvedValue('stopped')
    const wrapper = mount(PrinterStop, { propsData: { entry: tile.entry, name: 'Oak' }, mocks: { $store: { state: { config: { apiUrl: '' } }, getters: {} } } })
    const button = wrapper.get('button')
    await button.trigger('pointerdown')
    await mouse(button, 'mousedown')
    window.dispatchEvent(new Event('blur'))
    // The release, then its click.
    window.dispatchEvent(new MouseEvent('mouseup'))
    await wrapper.setProps({ entry: { ...tile.entry }, name: 'Maple' })
    await mouse(button, 'click')
    expect(send.mock.calls.map(c => c[0]!.name)).toEqual(['Oak'])
    wrapper.destroy()
  })

  const offline = { ...tile, state: 'offline' as const }
  it.each([
    ['a card, offline, for a viewer', HomeCard, { ...homeCardActions.homeCardModel(offline, true, false, false, false), href: '/hazel' }],
    ['a nearby row', FoundList, { tiles: [tile], actionsFor: () => [], busyKey: null }],
    ['a nearby card', FoundList, { tiles: [tile], actionsFor: () => [], busyKey: null, cards: true }],
    ['an offline row', OfflineList, { tiles: [offline], actionsFor: () => [] }],
    ['a locked card', LockedPrinterCard, { name: 'Hazel', printerKey: tile.key, entry: tile.entry }],
    ['the Printing now card', PrintingNowCard, { tile, variant: 'card', controllable: false }]
  ])('is on %s', (_, component, propsData) => {
    const wrapper = mount(component as any, { i18n, propsData, stubs })
    expect(wrapper.find('[data-tid^="printer-stop-"]').exists()).toBe(true)
    wrapper.destroy()
  })

  it('a failed press says so on its own card, though another printer was stopped after it; the next press clears it', async () => {
    let failAsh: (o: 'failed') => void = () => {}
    const send = vi.spyOn(stop, 'sendStop')
      .mockImplementationOnce(() => new Promise(resolve => { failAsh = resolve }))
      .mockResolvedValue('stopped')
    const mocks = { $store: { state: { config: { apiUrl: '' } }, getters: {} } }
    const card = (id: string) => mount(PrinterStop, { propsData: { entry: { ...tile.entry, key: id, endpointId: id, cloud: null }, name: id, printerKey: id }, mocks })
    const ash = card('ash')
    const hazel = card('hazel')
    await ash.get('button').trigger('click')
    await hazel.get('button').trigger('click')
    failAsh('failed')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(ash.text()).toContain('NOT confirmed')
    expect(hazel.text()).not.toContain('NOT confirmed')
    // Redrawn elsewhere (it went Offline, say), the card still says it.
    const again = card('ash')
    expect(again.text()).toContain('NOT confirmed')
    await again.get('button').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(again.text()).not.toContain('NOT confirmed')
    expect(send).toHaveBeenCalledTimes(3)
    for (const w of [ash, hazel, again]) w.destroy()
  })

  it('is in the Details dialog too', () => {
    const wrapper = mount(PrinterDetailsDialog, { i18n, propsData: { tile }, stubs: { M3Dialog: { template: '<div><slot /></div>' } } })
    expect(wrapper.find('[data-tid^="printer-stop-details-"]').exists()).toBe(true)
    wrapper.destroy()
  })

  // jsdom applies no layout: the stylesheet rules themselves are checked.
  it('keeps its place and its look: the list rule is for ⋯ only, above the card menu, 44 px on phones', () => {
    const read = (file: string) => readFileSync(`src/components/printers/${file}`, 'utf8')
    expect(read('HomeListRow.vue')).not.toContain(':deep(button)')
    expect(read('HomeCard.vue')).toContain('.hcard .hcard__stop { position: absolute; top: 14px; left: 14px; }')
    expect(read('PrinterStop.vue')).toContain('.pstop { height: 44px; }')
  })
})
