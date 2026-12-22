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
import i18n from '@/plugins/i18n'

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
    await button.trigger('mousedown')
    await button.trigger('click')
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toMatchObject({ name: 'Hazel' })
    expect((button.element as HTMLButtonElement).disabled).toBe(false)
    expect(under).not.toHaveBeenCalled()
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
})
