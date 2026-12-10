import { describe, expect, it } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import PrintersHeader from '../PrintersHeader.vue'
import PrintersSection from '../PrintersSection.vue'
import FoundList from '../FoundList.vue'
import PrintersWelcome from '../PrintersWelcome.vue'
import type { PrinterTile } from '@/services/printers-page/model'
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
    expect(yes.find('[data-tid="connect-bluetooth"]').text()).toBe('$bluetooth')
    await yes.find('[data-tid="connect-bluetooth"]').trigger('click')
    expect(yes.emitted('connect-bluetooth')).toHaveLength(1)
    expect(yes.find('[data-tid="bluetooth-needs-chrome"]').exists()).toBe(false)
    const no = mount(PrintersHeader, { propsData: { bluetoothSearch: false } })
    expect(no.find('[data-tid="connect-bluetooth"]').exists()).toBe(false)
    expect(no.find('[data-tid="bluetooth-needs-chrome"]').text()).toMatch(/can't use Bluetooth/)
  })

  it('has one primary button, and says Add when it is pressed', async () => {
    const w = shallowMount(PrintersHeader, { propsData: { summary: '7 printers', showSearch: true, showView: true } })
    expect(w.find('h1').text()).toBe('All printers')
    expect(w.find('[data-tid="printers-summary"]').text()).toBe('7 printers')
    expect(w.findAll('.btn--primary')).toHaveLength(1)
    await w.find('[data-tid="add-printer"]').trigger('click')
    expect(w.emitted('add')).toHaveLength(1)
  })

  it('sends what is typed in search, and the view that is picked', async () => {
    const w = shallowMount(PrintersHeader, { propsData: { showSearch: true, showView: true } })
    const input = w.find('input')
    ;(input.element as HTMLInputElement).value = 'elm'
    await input.trigger('input')
    expect(w.emitted('update:search')![0]).toEqual(['elm'])
    await w.find('[data-tid="view-list"]').trigger('click')
    expect(w.emitted('update:view')![0]).toEqual(['list'])
  })

  it('leaves search and the view switch out when there is nothing to search', () => {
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
  const printing = (label: string, state = 'printing') => ({ key: 'a', name: 'Boxwood', state, tone: 'run', label, detail: 'bracket', remote: false, groupName: null, job: { file: 'bracket.gcode', progress: 44, secondsLeft: 600 } }) as never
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

const answered = (key: string, name: string, host: string, action: 'open' | 'set-up' = 'open', suffix: string | null = null) => ({
  key,
  name,
  suffix,
  entry: { host, row: { action } }
}) as unknown as PrinterTile

describe('the first run (frame 2.11)', () => {
  const mount = (propsData: Record<string, unknown> = {}) => shallowMount(PrintersWelcome, {
    propsData,
    stubs: { 'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' } }
  })

  it('says First run and the headline, with the lead', () => {
    const w = mount()
    expect(w.find('[data-tid="welcome-eyebrow"]').text()).toBe('First run')
    expect(w.find('h1').text()).toBe('Your first print hangs from here.')
    expect(w.text()).toContain('Control finds M1 printers on this network by itself. No account needed.')
  })

  it('drops the superseded buttons and the old status line', () => {
    const w = mount({ bluetoothSearch: true })
    expect(w.find('[data-tid="add-first-printer"]').exists()).toBe(false)
    expect(w.find('[data-tid="scan-printers"]').exists()).toBe(false)
    expect(w.find('[data-tid="welcome-lattice"]').exists()).toBe(false)
    expect(w.text()).not.toContain('Find printers on this network')
    expect(w.text()).not.toContain('Add your first printer')
  })

  it('holds the still in the #f211-art slot', () => {
    const w = mount()
    expect(w.find('#f211-art img').exists()).toBe(true)
  })

  it('lists printers as they answer, with the count, a Wi-Fi badge and Add', async () => {
    const workshop = answered('w', 'Workshop M1', '192.168.1.42')
    const bench = answered('b', 'Bench M1', '192.168.1.57')
    const w = mount({ searching: true, found: [workshop, bench] })
    expect(w.find('[data-tid="welcome-mdns"]').text()).toMatch(/^mDNS · 2 found · \d+ s$/)
    const rows = w.findAll('[data-tid="welcome-found"]')
    expect(rows).toHaveLength(2)
    expect(rows.at(0).text()).toContain('Workshop M1')
    expect(rows.at(0).text()).toContain('answered just now · 192.168.1.42')
    expect(rows.at(0).text()).toContain('Wi-Fi')
    await rows.at(1).find('[data-tid="welcome-add"]').trigger('click')
    expect(w.emitted('add')?.[0]).toEqual([bench])
  })

  it('shows the standard found list inside the first run, beside the rows with Add', () => {
    const w = shallowMount(PrintersWelcome, {
      propsData: { found: [answered('l', 'Boxwood', '192.168.1.42')] },
      slots: { 'found-list': '<div data-tid="found">Boxwood Open</div>' },
      stubs: { 'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' } }
    })
    expect(w.find('[data-tid="printers-welcome"]').exists()).toBe(true)
    expect(w.findAll('[data-tid="welcome-found"]')).toHaveLength(1)
    expect(w.find('[data-tid="welcome-discovery"] [data-tid="found"]').text()).toContain('Boxwood')
    expect(w.findAll('[data-tid="found"]')).toHaveLength(1)
  })

  it('names the search, and offers to search again only while nothing has answered', async () => {
    const looking = mount({ searching: true })
    expect(looking.text()).toContain('Looking for M1 printers on this network…')
    expect(looking.find('[data-tid="search-again"]').attributes('disabled')).toBeDefined()
    expect(mount({ scanning: true }).find('[data-tid="search-again"]').attributes('disabled')).toBeDefined()
    const done = mount()
    await done.find('[data-tid="search-again"]').trigger('click')
    expect(done.emitted('scan')).toHaveLength(1)
    expect(mount({ found: [answered('w', 'Workshop M1', '192.168.1.42')] }).find('[data-tid="search-again"]').exists()).toBe(false)
  })

  it('has the three quiet ways in', async () => {
    const w = mount({ bluetoothSearch: true })
    const pills = w.findAll('.welcome__pill').wrappers.map(p => p.text())
    expect(pills).toEqual(['Add by address', 'Use Bluetooth (Nearby)', 'Set up a new printer'])
    await w.find('[data-tid="enter-address"]').trigger('click')
    await w.find('[data-tid="look-nearby"]').trigger('click')
    expect(w.emitted('address')).toHaveLength(1)
    expect(w.emitted('look-nearby')).toHaveLength(1)
  })

  it('goes to /printers/new/<suffix> when a new printer is found, and says how otherwise', async () => {
    const found = mount({ found: [answered('n', 'Muon-m1-quill', '', 'set-up', 'quill')] })
    expect(found.find('[data-tid="set-up-new-printer"]').attributes('href')).toBe('/printers/new/quill')
    const none = mount()
    expect(none.find('[data-tid="set-up-hint"]').exists()).toBe(false)
    await none.find('[data-tid="set-up-new-printer"]').trigger('click')
    expect(none.find('[data-tid="set-up-hint"]').text()).toContain('Muon-')
  })

  it('sends a new printer to its lower-case suffix, whatever case the name carries', () => {
    const found = mount({ found: [answered('n', 'Muon-m1-367A', '', 'set-up', '367A')] })
    expect(found.find('[data-tid="set-up-new-printer"]').attributes('href')).toBe('/printers/new/367a')
  })

  it('shows the Wi-Fi badge for a printer that answered on the network, not for one heard over Bluetooth', () => {
    const ble = { key: 'b', name: 'Quill', suffix: null, entry: { host: null, nearby: {}, row: { action: 'set-up' } } } as unknown as PrinterTile
    const w = mount({ found: [answered('w', 'Workshop M1', '192.168.1.42'), ble] })
    const rows = w.findAll('[data-tid="welcome-found"]')
    expect(rows.at(0).find('[data-tid="welcome-wifi"]').exists()).toBe(true)
    expect(rows.at(1).find('[data-tid="welcome-wifi"]').exists()).toBe(false)
  })

  it('has the one-line sign-in note, gone once signed in', async () => {
    const out = mount()
    expect(out.find('[data-tid="welcome-signin-note"]').text()).toContain('Printers on other networks appear when you sign in')
    await out.find('[data-tid="sign-in"]').trigger('click')
    expect(out.emitted('sign-in')).toHaveLength(1)
    const signedIn = mount({ signedIn: true })
    expect(signedIn.find('[data-tid="sign-in"]').exists()).toBe(false)
    expect(signedIn.find('[data-tid="enter-address"]').exists()).toBe(true)
  })

  it('leaves a slot for the Don\'t see your printer? link', () => {
    const w = shallowMount(PrintersWelcome, { slots: { 'dont-see': '<a data-tid="dont-see">Don\'t see your printer?</a>' } })
    expect(w.find('[data-tid="dont-see"]').exists()).toBe(true)
  })

  it('says why Bluetooth is not offered, with no dead button', () => {
    const none = mount()
    expect(none.find('[data-tid="look-nearby"]').exists()).toBe(false)
    expect(none.find('[data-tid="bluetooth-unavailable"]').exists()).toBe(true)
    const off = mount({ bluetoothSearch: true, bluetoothOff: true })
    expect(off.find('[data-tid="look-nearby"]').exists()).toBe(true)
    expect(off.find('[data-tid="bluetooth-off"]').exists()).toBe(true)
  })

  it('is one column on a phone', () => {
    expect(mount({ phone: true }).classes()).toContain('welcome--phone')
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
