import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import * as stop from '@/services/control/emergency-stop'
import { openingPress, pressCardStop, secondClick } from '@/services/control/card-stop'
import LockedPrinterCard from '@/components/share/LockedPrinterCard.vue'
import FoundList from '../FoundList.vue'
import OfflineList from '../OfflineList.vue'
import PrintingNowCard from '../PrintingNowCard.vue'
import StopMark from '../StopMark.vue'
import TileActions from '../TileActions.vue'
import i18n from '@/plugins/i18n'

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
