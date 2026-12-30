import { describe, expect, it } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import PrintersHeader from '../PrintersHeader.vue'
import PrintersSection from '../PrintersSection.vue'
import FoundList from '../FoundList.vue'
import TileActions from '../TileActions.vue'
import PrintersWelcome from '../PrintersWelcome.vue'
import AddPrinterSheet from '../AddPrinterSheet.vue'
import OfflineList from '../OfflineList.vue'
import PrintingNowCard from '../PrintingNowCard.vue'

const found = (over: Record<string, unknown> = {}) => ({
  key: 'found:hazel',
  name: 'Hazel',
  state: 'ready',
  tone: 'ok',
  label: 'Ready',
  detail: '',
  entry: { host: '192.168.1.37', row: { action: 'open' } },
  ...over
}) as never

describe('the page header', () => {
  it('shows Connect over Bluetooth only where Web Bluetooth exists, else one quiet line (KAN-2470)', async () => {
    const yes = shallowMount(PrintersHeader, { propsData: { bluetoothSearch: true } })
    const button = yes.find('[data-tid="connect-bluetooth"]')
    expect(button.attributes('aria-label')).toBe('Connect over Bluetooth')
    expect(button.findComponent(FrameIcon).props('name')).toBe('bluetooth')
    await yes.find('[data-tid="connect-bluetooth"]').trigger('click')
    expect(yes.emitted('connect-bluetooth')).toHaveLength(1)
    expect(yes.find('[data-tid="bluetooth-needs-chrome"]').exists()).toBe(false)
    const no = mount(PrintersHeader, { propsData: { bluetoothSearch: false } })
    expect(no.find('[data-tid="connect-bluetooth"]').exists()).toBe(false)
    expect(no.find('[data-tid="bluetooth-needs-chrome"]').text()).toMatch(/can't use Bluetooth/)
  })

  it('keeps Bluetooth available without a scan button (KAN-12444)', () => {
    const w = shallowMount(PrintersHeader, { propsData: { bluetoothSearch: true } })
    expect(w.find('[data-tid="connect-bluetooth"]').exists()).toBe(true)
    expect(w.find('[data-tid="scan-printers"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Scan for printers')
  })

  it('shows the view switch without search or Add printer (KAN-12445), and says the count only to a screen reader (KAN-13415)', async () => {
    const w = shallowMount(PrintersHeader, { propsData: { summary: '7 printers', showView: true } })
    expect(w.find('h1').text()).toBe('All printers')
    const count = w.find('[data-tid="printers-summary"]')
    expect([count.text(), count.attributes('role')]).toEqual(['7 printers', 'status'])
    await w.setProps({ summary: '8 printers' })
    // The same element, changed: that is what a screen reader announces.
    expect(w.find('[data-tid="printers-summary"]').element).toBe(count.element)
    expect(count.text()).toBe('8 printers')
    expect(w.find('input').exists()).toBe(false)
    expect(w.find('[data-tid="add-printer"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Add printer')
    await w.find('[data-tid="view-list"]').trigger('click')
    expect(w.emitted('update:view')![0]).toEqual(['list'])
  })

  it('hides the view switch when there are no saved printers', () => {
    const w = shallowMount(PrintersHeader, { propsData: {} })
    expect(w.find('input').exists()).toBe(false)
    expect(w.find('.seg').exists()).toBe(false)
  })
})

describe('a section', () => {
  it('has its title, a muted count and a note', () => {
    const w = shallowMount(PrintersSection, { propsData: { title: 'Lab', count: 1, note: 'Walnut is printing, shown above' } })
    expect(w.find('h2').text()).toBe('Lab')
    expect(w.find('[data-tid="section-count"]').text()).toBe('1')
    expect(w.text()).toContain('Walnut is printing, shown above')
  })
})

describe('the found list', () => {
  it('puts Open on the row for a printer it can open (it opens it, it does not just save it), and sends its id', async () => {
    const tile = found()
    const w = shallowMount(FoundList, {
      propsData: { tiles: [tile], actionsFor: () => [{ id: 'connect', label: 'Connect', icon: '' }] },
      stubs: { 'v-progress-circular': true }
    })
    expect(w.text()).toContain('192.168.1.37')
    const add = w.find('[data-tid="found-connect"]')
    expect(add.text()).toContain('Open')
    expect(add.text()).not.toContain('Add')
    await add.trigger('click')
    expect(w.emitted('action')![0]).toEqual([tile, 'connect'])
  })

  it('offers its set-up for a printer that is new, and nothing else beside it; nothing for one with no action', () => {
    const more = () => [{ id: 'link', label: 'Link to my account', icon: '' }, { id: 'save', label: 'Save', icon: '' }]
    for (const cards of [true, false]) {
      const fresh = shallowMount(FoundList, { propsData: { cards, tiles: [found({ state: 'new', label: 'New', tone: 'info' })], actionsFor: more } })
      expect(fresh.find('[data-tid="found-set-up"]').exists()).toBe(true)
      expect(fresh.find('[data-tid="found-set-up"]').text()).toBe(cards ? 'Set up Wi-Fi' : 'Set it up')
      expect(fresh.findAll('button')).toHaveLength(1)
    }
    const none = shallowMount(FoundList, { propsData: { tiles: [found()], actionsFor: () => [] } })
    expect(none.find('.btn--primary').exists()).toBe(false)
  })

  it('offers Connect over Bluetooth, not Set it up, for a chooser pick with no advertisement (KAN-4828)', () => {
    for (const cards of [true, false]) {
      const pick = shallowMount(FoundList, { propsData: { cards, tiles: [found({ state: 'nearby', entry: { row: { action: 'set-up', checkFirst: true, nearby: {} } } })], actionsFor: () => [] } })
      expect(pick.find('[data-tid="found-set-up"]').text()).toContain('Connect over Bluetooth')
      // The list's words and the cards' words: neither may slip through.
      expect(pick.text()).not.toContain('Set it up')
      expect(pick.text()).not.toContain('Set up')
    }
  })

  it('has one button for a chooser pick, too: what else there is stands in its menu', () => {
    const link = { id: 'link', label: 'Link to my account', icon: '' }
    const pick = shallowMount(FoundList, { propsData: { cards: true, tiles: [found({ state: 'nearby', entry: { row: { action: 'set-up', checkFirst: true, nearby: {} } } })], actionsFor: () => [link] } })
    expect(pick.findAll('button')).toHaveLength(1)
    expect(pick.findComponent(TileActions).props('actions')).toEqual([link])
  })
})

describe('a printer found over Bluetooth that is set up already (KAN-2123)', () => {
  const tile = (endpointId: string | null) => found({
    entry: { row: { action: 'nearby-info', nearby: { endpointId } } }
  })

  it('offers Pair over Bluetooth, not just what it is, when its id is known (signed in or not)', async () => {
    const t = tile('cafe'.repeat(16))
    const w = shallowMount(FoundList, { propsData: { tiles: [t], actionsFor: () => [] } })
    const primary = w.find('.btn--primary')
    expect(primary.text()).toContain('Pair over Bluetooth')
    expect(primary.text()).toContain('$bluetooth')
    await primary.trigger('click')
    expect(w.emitted('action')![0]).toEqual([t, 'pair-bluetooth'])
  })

  it('still only says what it is when the sighting has no id to pair with', () => {
    const w = shallowMount(FoundList, { propsData: { tiles: [tile(null)], actionsFor: () => [] } })
    expect(w.find('.btn--primary').text()).toContain('What is this?')
  })
})

describe('the found row text', () => {
  it('keeps the printer own detail line', () => {
    const w = shallowMount(FoundList, { propsData: { tiles: [found({ entry: { host: '192.168.1.37', detail: '192.168.1.37 · not linked to an account', row: { action: 'open' } } })], actionsFor: () => [] } })
    expect(w.text()).toContain('not linked to an account')
  })
})

describe('the offline row', () => {
  const offline = (seen: number) => ({ key: 'cloud:pine', name: 'Pine', state: 'offline', tone: 'off', label: 'Offline', detail: 'Offline', groupName: 'Workshop', entry: { cloud: { last_seen: seen } } }) as never

  it('says when it was last seen, and in which group', () => {
    const w = shallowMount(OfflineList, { propsData: { tiles: [offline(Date.now() / 1000 - 3 * 86400)], actionsFor: () => [] }, stubs: { 'v-menu': true } })
    expect(w.find('[data-tid="offline-reason"]').text()).toContain('Last seen 3 days ago · Workshop')
  })

  it('falls back to what the page knows when no time is known', () => {
    const w = shallowMount(OfflineList, { propsData: { tiles: [offline(0)], actionsFor: () => [] }, stubs: { 'v-menu': true } })
    expect(w.find('[data-tid="offline-reason"]').text()).toContain('Offline · Workshop')
  })
})

describe('the printing card', () => {
  const printing = (label: string, state = 'printing') => ({ key: 'a', entry: { key: 'a', name: 'Boxwood', saved: [] }, name: 'Boxwood', state, tone: 'run', label, detail: 'bracket', remote: false, groupName: null, job: { file: 'bracket.gcode', progress: 44, secondsLeft: 600 } }) as never
  const mountCard = (propsData: Record<string, unknown>) => shallowMount(PrintingNowCard, { propsData, stubs: { 'v-icon': true, 'frame-icon': true } })

  it('reads its pill from the label: Paused for a paused print, Printing when the label is the percent', () => {
    expect(mountCard({ tile: printing('Paused', 'paused'), variant: 'card' }).findComponent({ name: 'TonePill' }).text()).toBe('Paused')
    expect(mountCard({ tile: printing('44%'), variant: 'card' }).findComponent({ name: 'TonePill' }).text()).toBe('Printing')
  })

  it('waits while a control is busy, so a second click is not sent', () => {
    const w = mountCard({ tile: printing('44%'), variant: 'card', controllable: true, busy: true })
    expect(w.find('[data-tid="printing-now-pause"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-tid="printing-now-stop"]').attributes('disabled')).toBeDefined()
  })
})

describe('the empty state', () => {
  it('names what is missing, and asks to search again, add by address and sign in', async () => {
    const w = shallowMount(PrintersWelcome, { propsData: { bluetoothSearch: true }, stubs: { 'v-progress-circular': true } })
    expect(w.find('h1').text()).toBe('No printers yet')
    await w.find('[data-tid="search-again"]').trigger('click')
    await w.find('[data-tid="enter-address"]').trigger('click')
    await w.find('[data-tid="sign-in"]').trigger('click')
    await w.find('[data-tid="look-nearby"]').trigger('click')
    expect(w.emitted('rescan')).toHaveLength(1)
    expect(w.emitted('address')).toHaveLength(1)
    expect(w.emitted('sign-in')).toHaveLength(1)
    expect(w.emitted('look-nearby')).toHaveLength(1)
  })

  it('leaves the Sign in way out for someone signed in', () => {
    const w = shallowMount(PrintersWelcome, { propsData: { signedIn: true } })
    expect(w.find('[data-tid="sign-in"]').exists()).toBe(false)
    expect(w.find('[data-tid="enter-address"]').exists()).toBe(true)
  })

  it('keeps the Bluetooth row when Bluetooth is off, as Turn on Bluetooth search', () => {
    const w = shallowMount(PrintersWelcome, { propsData: { bluetoothSearch: true, bluetoothOff: true } })
    expect(w.find('[data-tid="look-nearby"]').text()).toBe('Turn on Bluetooth search')
    expect(w.find('[data-tid="bluetooth-off"]').exists()).toBe(true)
  })
})

describe('the Add printer sheet', () => {
  const mount = (propsData: Record<string, unknown>) => shallowMount(AddPrinterSheet, {
    propsData: { value: true, ...propsData },
    mocks: { $vuetify: { breakpoint: { xsOnly: false } } },
    stubs: { 'v-dialog': { template: '<div><slot /></div>' } }
  })

  it('offers the network and an address, and Bluetooth when the browser has it', () => {
    expect(mount({}).find('[data-tid="look-nearby"]').exists()).toBe(false)
    const w = mount({ bluetoothSearch: true, found: 2 })
    expect(w.find('[data-tid="look-nearby"]').exists()).toBe(true)
    expect(w.text()).toContain('2 found')
    expect(w.find('[data-tid="enter-address"]').exists()).toBe(true)
  })

  it('searches again from the sheet, but not while it is looking', async () => {
    const w = mount({ searching: true })
    expect(w.find('[data-tid="search-again"]').attributes('disabled')).toBeDefined()
    const idle = mount({})
    await idle.find('[data-tid="search-again"]').trigger('click')
    expect(idle.emitted('rescan')).toHaveLength(1)
  })
})

// A LAN discovery is ready for setup even with no Bluetooth advertisement.
it('KAN-14760: the network card names its setup action and keeps the selected row', async () => {
  const tile = found({ state: 'new', entry: { row: { action: 'set-up', cloudId: 'ab'.repeat(32) } } })
  const w = shallowMount(FoundList, { propsData: { tiles: [tile], cards: true, actionsFor: () => [] } })
  const button = w.find('[data-tid="found-set-up"]')
  expect(button.text()).toBe('Set up')
  await button.trigger('click')
  expect(w.emitted('action')![0]).toEqual([tile, 'set-up'])
})

it('shows textual heater states on print cards, discovered rows and offline rows', () => {
  const heaterLines = ['Nozzle 75° Cooling', 'Bed — Unknown']
  const tile = found({ state: 'printing', job: { progress: 10, nozzle: 75, bed: null }, heaterLines })
  const propsData = { tile, tiles: [tile], variant: 'wide', actionsFor: () => [] }
  for (const component of [PrintingNowCard, FoundList, OfflineList]) {
    const w = shallowMount(component as typeof PrintingNowCard, { propsData, stubs: { 'v-icon': true, 'frame-icon': true } })
    expect(w.text()).toContain(heaterLines[0])
    expect(w.text()).toContain(heaterLines[1])
    w.destroy()
  }
})

it('puts the filters right of the view and Bluetooth buttons (KAN-14843) and keeps the summary last', () => {
  const w = shallowMount(PrintersHeader, {
    propsData: { showView: true, bluetoothSearch: true },
    slots: { default: '<div data-tid="printers-strip" />' }
  })
  expect(w.get('.phead__bar').findAll('[data-tid]').wrappers.map(item => item.attributes('data-tid')))
    .toEqual(['page-title', 'view-grid', 'view-list', 'connect-bluetooth', 'printers-strip', 'printers-summary'])
})

it('reserves the view switch space before counts without offering hidden actions', async () => {
  const w = shallowMount(PrintersHeader)
  const grid = w.get('[data-tid=view-grid]')
  expect(grid.attributes('disabled')).toBeDefined()
  expect(w.get('.phead__reserve').attributes('aria-hidden')).toBe('true')
  await w.setProps({ showView: true })
  expect(w.get('.seg [data-tid=view-grid]').element).toBe(grid.element)
  expect(grid.attributes('disabled')).toBeUndefined()
})

it('KAN-14835: an offline list row and Printing now show the same dated pause', () => {
  const label = 'Offline · Paused 43%, 2 min. ago'
  const tile = found({ stale: true, state: 'offline', lastPrint: 'paused', lastContactAt: Date.now() - 120000, label })
  const propsData = { tile, tiles: [tile], variant: 'wide', controllable: true, actionsFor: () => [] }
  const list = shallowMount(OfflineList, { propsData })
  const card = shallowMount(PrintingNowCard, { propsData, stubs: { 'v-icon': true } })
  expect(list.get('[data-tid="offline-reason"]').text()).toContain(label)
  expect(card.text()).toContain(label)
  expect(card.get('[data-tid="printing-now-pause"]').attributes('aria-label')).toBe('Resume once the printer answers')
  expect(card.get('[data-tid="printing-now-pause"]').text()).toBe('$resume  Resume once the printer answers')
  expect(card.get('[data-tid="printing-now-pause"]').attributes('disabled')).toBeDefined()
  expect(card.get('[data-tid="printing-now-stop"]').attributes('disabled')).toBeUndefined()
})
