import { describe, expect, it } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import PrintersHeader from '../PrintersHeader.vue'
import PrintersSection from '../PrintersSection.vue'
import FoundList from '../FoundList.vue'
import PrintersWelcome from '../PrintersWelcome.vue'
import AddPrinterSheet from '../AddPrinterSheet.vue'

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
  it('is the title, Grid / List and the Bluetooth icon button, with no summary, search, Scan or Bench', () => {
    const w = shallowMount(PrintersHeader, { propsData: { bluetoothSearch: true, showView: true } })
    expect(w.find('h1').text()).toBe('Printers')
    expect(w.findAll('.seg button').wrappers.map(b => b.text())).toEqual(['Grid', 'List'])
    for (const tid of ['printers-summary', 'printers-search', 'scan-printers', 'view-bench']) {
      expect(w.find(`[data-tid="${tid}"]`).exists()).toBe(false)
    }
    expect(w.find('input').exists()).toBe(false)
  })

  it('has an icon-only Bluetooth button named Find nearby printers, which asks to connect where Web Bluetooth exists (KAN-2470)', async () => {
    const w = shallowMount(PrintersHeader, { propsData: { bluetoothSearch: true } })
    const button = w.find('[data-tid="connect-bluetooth"]')
    expect(button.attributes('aria-label')).toBe('Find nearby printers')
    expect(button.text()).toBe('$bluetooth')
    await button.trigger('click')
    expect(w.emitted('connect-bluetooth')).toHaveLength(1)
    expect(w.find('[data-tid="bluetooth-note"]').exists()).toBe(false)
  })

  it('opens a note with Get the app and Close where the browser has no Bluetooth (frame 2.19 prime)', async () => {
    const w = mount(PrintersHeader, { propsData: { bluetoothSearch: false }, stubs: { 'v-icon': true, 'frame-icon': true } })
    await w.find('[data-tid="connect-bluetooth"]').trigger('click')
    expect(w.emitted('connect-bluetooth')).toBeUndefined()
    const note = w.find('[data-tid="bluetooth-note"]')
    expect(note.text()).toContain("Bluetooth isn't available in this browser")
    expect(note.text()).toContain('Use Chrome or Edge on a computer or Android, or the Muon3D app on iPhone.')
    expect(w.find('[data-tid="bluetooth-get-app"]').attributes('href')).toMatch(/^https:/)
    await w.find('[data-tid="bluetooth-note-close"]').trigger('click')
    expect(w.find('[data-tid="bluetooth-note"]').exists()).toBe(false)
  })

  it('says a cause that is not the browser in its own words', async () => {
    const why = { kind: 'insecure', text: 'Bluetooth needs a secure page. Open control.muon3d.com to connect over Bluetooth.' }
    const w = mount(PrintersHeader, { propsData: { bluetoothSearch: false, bluetoothWhy: why }, stubs: { 'v-icon': true, 'frame-icon': true } })
    await w.find('[data-tid="connect-bluetooth"]').trigger('click')
    expect(w.find('[data-tid="bluetooth-note"]').text()).toContain('Bluetooth needs a secure page')
  })

  it('keeps Add printer until its replacement lands, and sends the view that is picked', async () => {
    const w = shallowMount(PrintersHeader, { propsData: { showView: true } })
    await w.find('[data-tid="add-printer"]').trigger('click')
    expect(w.emitted('add')).toHaveLength(1)
    await w.find('[data-tid="view-list"]').trigger('click')
    expect(w.emitted('update:view')![0]).toEqual(['list'])
  })

  it('leaves the view switch out when there are no printers', () => {
    const w = shallowMount(PrintersHeader, { propsData: {} })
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

  it('offers Set it up for a printer that is new, and nothing for one with no action', () => {
    const fresh = shallowMount(FoundList, { propsData: { tiles: [found({ state: 'new', label: 'New', tone: 'info' })], actionsFor: () => [] } })
    expect(fresh.find('[data-tid="found-set-up"]').exists()).toBe(true)
    const none = shallowMount(FoundList, { propsData: { tiles: [found()], actionsFor: () => [] } })
    expect(none.find('.btn--primary').exists()).toBe(false)
  })

  it('offers Connect over Bluetooth, not Set it up, for a chooser pick with no advertisement (KAN-4828)', () => {
    const pick = shallowMount(FoundList, { propsData: { tiles: [found({ state: 'nearby', entry: { row: { action: 'set-up', checkFirst: true, nearby: {} } } })], actionsFor: () => [] } })
    expect(pick.find('[data-tid="found-set-up"]').text()).toContain('Connect over Bluetooth')
    expect(pick.text()).not.toContain('Set it up')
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
