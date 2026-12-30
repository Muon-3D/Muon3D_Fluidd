import { closeShare, shareIntent } from '@/services/share/share-intent'
import { computed } from 'vue'
import { EID, fakeEndpoint, fakePrinter } from '@/services/muon-ble/__tests__/fakes'
import { bluetoothLinkUp, bluetoothRouteFor, leaveBluetoothRoute, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { describe, expect, it, vi } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import * as routeChoice from '@/services/muon-cloud/route-choice'
import * as hosted from '@/services/secure-origin/hosted'
import { facts } from '@/components/connection/__tests__/states'
import { connectionModel, routeInUse, type ConnRoute } from '@/components/connection/connection-rows'
import { registerRelaySessionCheck } from '@/services/muon-cloud/endpoint-hooks'
import i18n from '@/plugins/i18n'
import PrinterDetailsDialog from '../PrinterDetailsDialog.vue'
import HomeCard, { homeCardActions } from '../HomeCard.vue'
import { homeCardMenuRows, type HomeCardMenuAction } from '../home-card-menu'
import type { PrinterTile, TileState } from '@/services/printers-page/model'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'

function tile (state: TileState): PrinterTile {
  return {
    key: 'local:boxwood',
    entry: { key: 'local:boxwood', section: 'local', name: 'Boxwood', saved: [], active: null } as unknown as PrinterTile['entry'],
    name: 'Boxwood',
    suffix: null,
    state,
    tone: 'warn',
    label: state,
    detail: '',
    remote: false,
    job: null,
    groupName: null
  }
}

function mountCard (printer: PrinterTile, offline = false) {
  return shallowMount(HomeCard, {
    i18n,
    propsData: {
      tile: printer,
      offline,
      facts: { signedIn: false },
      menuContext: { kind: 'own', state: 'printing', signedIn: false },
      href: '/boxwood'
    },
    stubs: { 'printer-still': true, 'timer-pill': true, 'route-icons': true, 'tone-pill': true, 'home-card-menu': true, 'v-progress-circular': true }
  })
}

describe('home card print control', () => {
  for (const [id, state, method] of [['pause', 'printing', 'pausePrint'], ['resume', 'paused', 'resumePrint'], ['stop', 'printing', 'cancelPrint']] as const) {
    it.each([
      ['viewer', false], [undefined, false], ['operator', true], ['owner', true], ['LAN-only', true]
    ] as const)('checks role %s before ' + id, async (role, allowed) => {
      const pausePrint = vi.fn()
      const resumePrint = vi.fn()
      const control = vi.fn(async (run: () => unknown) => run())
      const view = { socketConnected: true, printerPaused: true, pausePrint, resumePrint, cancelPrint: vi.fn(), control }
      const printer = activePrintTile(state, role, role !== 'LAN-only')
      await homeCardActions.activate(view as unknown as Parameters<typeof homeCardActions.activate>[0], printer, { id })
      expect(control).toHaveBeenCalledTimes(allowed ? 1 : 0)
      expect(view[method]).toHaveBeenCalledTimes(allowed ? 1 : 0)
      expect(view[method === 'pausePrint' ? 'resumePrint' : 'pausePrint']).not.toHaveBeenCalled()
    })

    it.each(['viewer', undefined])(`refuses ${id} before dispatch for a non-active card with role %s`, async role => {
      const control = vi.fn()
      const printer = activePrintTile(state, role)
      printer.entry.active = null
      await homeCardActions.activate({ control } as unknown as Parameters<typeof homeCardActions.activate>[0], printer, { id })
      expect(control).not.toHaveBeenCalled()
    })
  }
})

describe('home card Start print', () => {
  it('uses the same route-aware open as Open, with Jobs as its destination', async () => {
    const printer = tile('ready')
    const openEntry = vi.fn()
    const openCardEntry = vi.fn()
    const push = vi.fn(async () => {})
    const view = { openEntry, openCardEntry, $router: { push } } as unknown as Parameters<typeof homeCardActions.activate>[0]
    await homeCardActions.activate(view, printer, { id: 'open' })
    await homeCardActions.activate(view, printer, { id: 'start' })
    expect(openCardEntry.mock.calls).toEqual([[printer.entry], [printer.entry, 'jobs']])
    expect(push).not.toHaveBeenCalled()
  })

  it.each(['connecting', 'reconnecting', 'locked', 'unreachable', 'offline'] as const)('disables Start print when %s', state => {
    const { menuContext } = homeCardActions.homeCardModel(tile(state), true, true, false, false)
    const start = homeCardMenuRows(menuContext).find((row): row is HomeCardMenuAction => row.id === 'start')
    expect(start?.disabled).toBe(true)
  })
})

describe('home card Connection', () => {
  async function openConnection (state = facts()) {
    const printer = tile('ready')
    printer.entry.endpointId = 'boxwood'
    const wrapper = mount(HomeCard, {
      i18n,
      propsData: {
        tile: printer,
        facts: state,
        menuContext: { kind: 'own', state: 'idle', signedIn: true, hasConnection: true },
        href: '/boxwood'
      },
      stubs: { 'printer-still': true, 'route-icons': true, 'tone-pill': true }
    })
    await wrapper.vm.$nextTick()
    await wrapper.get('.hcard__more').trigger('click')
    await wrapper.get('[data-tid="card-menu-connection"]').trigger('click')
    expect(wrapper.emitted('action')).toBeUndefined()
    return wrapper
  }

  it.each([
    ['lan', facts()],
    ['cloud', facts({ active: 'cloud', relaySessionUp: true })],
    ['ble', facts({ active: 'cloud', bluetoothCarrying: true, bluetoothLinkUp: true })]
  ] as const)('a live %s tap only holds Auto and leaves a held route alone', async (mode, state) => {
    const choose = vi.spyOn(routeChoice, 'chooseRouteMode').mockImplementation(() => {})
    const relay = vi.spyOn(hosted, 'chooseRelay').mockImplementation(() => {})
    const wrapper = await openConnection(state)
    try {
      await wrapper.get(`[data-tid="connection-row-${mode}"]`).trigger('click')
      expect(wrapper.emitted('action')).toBeUndefined()
      expect(choose).toHaveBeenCalledWith('boxwood', mode)
      await wrapper.setProps({ facts: { ...state, sessionMode: mode } })
      await wrapper.get('.hcard__more').trigger('click')
      await wrapper.get('[data-tid="card-menu-connection"]').trigger('click')
      await wrapper.get(`[data-tid="connection-prefer-${mode}"]`).trigger('click')
      expect(wrapper.emitted('action')).toBeUndefined()
      expect(choose).toHaveBeenCalledTimes(1)
      expect(relay).toHaveBeenCalledTimes(mode === 'cloud' ? 1 : 0)
    } finally {
      wrapper.destroy()
      choose.mockRestore()
      relay.mockRestore()
    }
  })

  it('connects when the Bluetooth link is up and no route is active (KAN-10442)', async () => {
    const choose = vi.spyOn(routeChoice, 'chooseRouteMode').mockImplementation(() => {})
    const wrapper = await openConnection(facts({
      active: null, sessionMode: 'auto', relaySessionUp: false, bluetoothLinkUp: true, bluetoothCarrying: false
    }))
    try {
      await wrapper.get('[data-tid="connection-badge-ble"]').trigger('click')
      expect(wrapper.emitted('action')).toEqual([[{ id: 'connection', routeMode: 'ble' }]])
      expect(choose).not.toHaveBeenCalled()
    } finally {
      wrapper.destroy()
      choose.mockRestore()
    }
  })

  it.each([
    ['action-cloud', { connection: { route: 'cloud', kind: 'connect' } }],
    ['prefer-ble', { routeMode: 'ble' }],
    ['prefer-auto', { routeMode: 'auto' }]
  ] as const)('opens Connection without navigating and dispatches %s once', async (button, action) => {
    const wrapper = await openConnection()
    try {
      await wrapper.get(`[data-tid="connection-${button}"]`).trigger('click')
      expect(wrapper.emitted('action')).toEqual([[{ id: 'connection', ...action }]])
    } finally {
      wrapper.destroy()
    }
  })
})

describe('home card Details and Share', () => {
  it.each(['local', 'found', 'cloud'] as const)('shows known Details for a %s printer without connecting', async section => {
    const printer = tile(section === 'found' ? 'ready' : 'offline')
    printer.entry = { ...printer.entry, section, endpointId: 'internal-id', detail: 'diagnostic', host: section === 'found' ? 'private.local' : null }
    if (section === 'found') {
      printer.entry.lan = { host: 'private.local', apiUrl: 'http://private.local', name: printer.name, endpointId: null, link: { phase: 'unlinked' } }
    }
    if (section === 'cloud') {
      printer.entry.cloud = { id: 'internal-id', name: printer.name, model: 'M1', version: '1.2.3', linked_at: 0, last_seen: Math.floor(Date.now() / 1000) - 120, online: false, online_since: null, role: 'operator' }
    }
    const view = { openCardEntry: vi.fn(), detailsTile: null } as unknown as Parameters<typeof homeCardActions.activate>[0]
    await homeCardActions.activate(view, printer, { id: 'details' })
    expect(view.openCardEntry).not.toHaveBeenCalled()
    expect(view.detailsTile).toBe(printer)
    const dialog = mount(PrinterDetailsDialog, {
      propsData: { tile: view.detailsTile },
      stubs: { M3Dialog: { template: '<div><slot/></div>' } }
    })
    const values = dialog.findAll('dd').wrappers.map(row => row.text())
    expect(values).toEqual(section === 'cloud'
      ? ['Boxwood', 'M1', 'Saved', '2 min ago', 'Muon3D account', '1.2.3']
      : ['Boxwood', 'Unknown', section === 'found' ? 'Nearby, not saved' : 'Saved', 'Unknown', section === 'found' ? 'Local network' : 'Unknown', 'Unknown'])
    expect(dialog.text()).not.toMatch(/internal-id|diagnostic|private.local|operator/)
    dialog.destroy()
  })

  it.each([null, 'cached.local'])('does not infer local discovery from a cached nearby record (host: %s)', host => {
    const printer = tile('offline')
    printer.entry.host = host
    printer.entry.beside = { printerId: 'old', name: printer.name, model: 'M1', linked: false, localAddrs: ['cached.local'] }
    const dialog = mount(PrinterDetailsDialog, {
      propsData: { tile: printer },
      stubs: { M3Dialog: { template: '<div><slot/></div>' } }
    })
    expect(dialog.text()).not.toContain('Local network')
    expect(dialog.text()).not.toContain('cached.local')
    expect(dialog.text()).toContain('M1')
    dialog.destroy()
  })

  it('opens the share intent for the selected printer without opening the printer', async () => {
    const printer = tile('ready')
    const openCardEntry = vi.fn()
    const view = { openCardEntry } as unknown as Parameters<typeof homeCardActions.activate>[0]
    try {
      await homeCardActions.activate(view, printer, { id: 'share' })
      expect(shareIntent).toMatchObject({ open: true, printerId: printer.entry.endpointId ?? null, printerName: printer.name })
      expect(openCardEntry).not.toHaveBeenCalled()
    } finally {
      closeShare()
    }
  })
})

describe('home card detail line', () => {
  const job = (over: Record<string, unknown>) => ({ file: 'Cable_clips.gcode', progress: 42, secondsLeft: null, layer: null, layers: null, nozzle: null, bed: null, ...over })
  const detail = (state: TileState, jobOver: Record<string, unknown> | null, fallback = '') => {
    const printer = { ...tile(state), detail: fallback, job: jobOver ? job(jobOver) : null } as PrinterTile
    return mountCard(printer, state === 'offline').find('[data-tid="card-detail"]').text()
  }

  it('shows the percent when a print has a percent but no time left', () => {
    expect(detail('printing', {})).toContain('42%')
    expect(detail('paused', {})).toContain('42%')
    expect(detail('printing', { progress: 0 })).toContain('0%')
  })

  it('leaves the percent to the timer pill when the time left is known, and says nothing when not printing', () => {
    expect(detail('printing', { secondsLeft: 600 })).not.toContain('%')
    expect(detail('ready', {})).not.toContain('%')
  })

  it('omits a repeated offline label when last seen and file are unknown', () => {
    expect(detail('offline', null, 'Offline')).toBe('')
    expect(detail('offline', null, 'Offline · on this network')).toBe('')
    expect(detail('offline', null, 'Not found on this network')).toBe('Not found on this network')
  })
})

describe('KAN-10441 home card detail in every state', () => {
  const cases = [
    ['printing', 'Printing · 42% · via Bluetooth', 'Printing · 42%'],
    ['paused', 'Paused · connected locally', 'Paused'],
    ['ready', 'Remote, over the cloud', 'Ready'],
    ['error', 'Heater fault · via Bluetooth · on this network', 'Heater fault'],
    ['locked', 'Needs access · connected locally', 'Needs access'],
    ['connecting', 'Connecting over the cloud…', ''],
    ['connecting', 'Connecting over the cloud...', ''],
    ['connecting', 'Available over the cloud', ''],
    ['reconnecting', 'Reconnecting… · on this network', 'Reconnecting…'],
    ['unreachable', 'No answer yet. Try again in a moment.', 'No answer yet. Try again in a moment.'],
    ['offline', 'Last seen yesterday · on this network', 'Last seen yesterday'],
    ['nearby', 'Connected · via Bluetooth', 'Connected'],
    ['here', 'Reading its status', 'Reading its status'],
    ['new', 'Ready to set up', 'Ready to set up']
  ] as const satisfies ReadonlyArray<readonly [TileState, string, string]>

  it.each(cases)('renders a route-free %s card for detail %s', (state, detail, expected) => {
    const card = mountCard({ ...tile(state), detail }, state === 'offline')
    const line = card.find('[data-tid="card-detail"]')
    expect(card.text()).not.toMatch(/over the cloud|· (?:on this network|connected locally|via Bluetooth)/i)
    expect(line.text()).toBe(expected)
    expect(line.attributes('title')).toBe(expected)
  })
})

describe('background Bluetooth on the printer card (KAN-10442)', () => {
  it.each(['local', 'cloud'] as const)('shows the link and lets the user disconnect it while on %s', async active => {
    const printer = fakePrinter()
    const card = tile('ready')
    Object.assign(card.entry, { active, endpointId: EID, host: 'boxwood.local' })
    const model = computed(() => homeCardActions.homeCardModel(card, true, true, false, false))
    const disconnect = () => homeCardMenuRows(model.value.menuContext).find(row => row.id === 'ble-disconnect')
    try {
      useBluetoothFor(EID, printer.device)
      await bluetoothRouteFor(fakeEndpoint().endpoint, EID)
      leaveBluetoothRoute(EID)
      expect(bluetoothLinkUp(EID)).toBe(false)
      expect(model.value.facts).toMatchObject({ active, bluetoothLinkUp: true, bluetoothCarrying: false })
      expect(disconnect()).toMatchObject({ label: 'disconnect_bluetooth' })
      await homeCardActions.activate({} as Parameters<typeof homeCardActions.activate>[0], card, { id: 'ble-disconnect' })
      expect(printer.calls).toContain('disconnect')
      expect(model.value.facts.bluetoothLinkUp).toBe(false)
      expect(disconnect()).toBeUndefined()
    } finally {
      stopUsingBluetoothFor(EID)
    }
  })
})

describe('home card Offline and On this network (KAN-12454)', () => {
  const LAN = { host: '192.168.1.9', apiUrl: 'http://192.168.1.9', name: 'Boxwood', endpointId: 'boxwood-id', link: { phase: 'unlinked' } }
  function cloudCard (state: TileState, fields: Record<string, unknown> = {}) {
    const card = tile(state)
    Object.assign(card.entry, { cloud: { id: 'boxwood-id', name: 'Boxwood', secure_name: null }, endpointId: 'boxwood-id', host: null, ...fields })
    return card
  }
  const model = (card: PrinterTile, online: boolean) => homeCardActions.homeCardModel(card, true, online, false, false)

  it('is Offline, and not on this network, for an account printer when the browser has no network', () => {
    const card = model(cloudCard('ready'), false)
    expect(card.offline).toBe(true)
    expect(card.facts.onThisNetwork).toBe(false)
    expect(card.connectionFacts.onThisNetwork).toBe(false)
  })

  it('is neither once the network is back', () => {
    const card = model(cloudCard('ready'), true)
    expect(card.offline).toBe(false)
    expect(card.facts.onThisNetwork).toBe(false)
  })

  it('stays on this network, not Offline, while its own LAN probe answers with the browser offline', () => {
    const card = model(cloudCard('here', { lan: LAN, host: '192.168.1.9' }), false)
    expect(card.offline).toBe(false)
    expect(card.facts.onThisNetwork).toBe(true)
  })

  it('stays out of Offline over Bluetooth with the browser offline', () => {
    expect(model(cloudCard('ready', { route: 'bluetooth' }), false).offline).toBe(false)
  })

  it('never puts the route line\'s Offline beside "On this network" (KAN-12442)', () => {
    const hidden = (state: TileState) => mountCard(tile(state)).find('route-icons-stub').attributes('hideofflinelabel')
    expect(hidden('here')).toBe('true')
    expect(hidden('unreachable')).toBeUndefined()
  })

  it('shows Offline when the page says so, whatever else the card holds', () => {
    const card = model(cloudCard('offline', { lan: LAN, host: '192.168.1.9' }), true)
    expect(card.offline).toBe(true)
    expect(card.facts.onThisNetwork).toBe(false)
    expect(card.connectionFacts.onThisNetwork).toBe(false)
  })
})

describe('home card menu routes agree with Offline (KAN-12491)', () => {
  const LAN = { host: '192.168.1.9', apiUrl: 'http://192.168.1.9', name: 'Boxwood', endpointId: 'boxwood-id', link: { phase: 'unlinked' } }
  function linkedCard (state: TileState, fields: Record<string, unknown> = {}) {
    const card = tile(state)
    Object.assign(card.entry, { cloud: { id: 'boxwood-id', name: 'Boxwood', secure_name: null }, endpointId: 'boxwood-id', host: null, linkedTo: 'mine', ...fields })
    return card
  }
  const rowsOf = (card: PrinterTile, online: boolean) => {
    const model = homeCardActions.homeCardModel(card, true, online, false, false)
    return { model, rows: connectionModel(model.connectionFacts) }
  }
  const route = (rows: ReturnType<typeof connectionModel>, name: ConnRoute) => rows.routes.find(row => row.route === name)

  it('offers no live cloud or network route on an Offline card, though a relay session is up', () => {
    const stop = registerRelaySessionCheck(() => true)
    try {
      const { model, rows } = rowsOf(linkedCard('offline', { lan: LAN, host: '192.168.1.9' }), true)
      expect(model.offline).toBe(true)
      expect(model.connectionFacts).toMatchObject({ active: null, relaySessionUp: false, relayReachable: false, onThisNetwork: false })
      expect(routeInUse(model.connectionFacts)).toBeNull()
      expect(route(rows, 'cloud')?.badge.tone).toBe('standby')
      expect(route(rows, 'lan')).toMatchObject({ unavailable: true, action: null })
    } finally {
      stop()
    }
  })

  it('does the same for an account printer when the browser has no network', () => {
    const stop = registerRelaySessionCheck(() => true)
    try {
      const { model, rows } = rowsOf(linkedCard('ready'), false)
      expect(model.offline).toBe(true)
      expect(model.connectionFacts).toMatchObject({ relaySessionUp: false, relayReachable: false })
      expect(routeInUse(model.connectionFacts)).toBeNull()
      expect(route(rows, 'cloud')?.badge.tone).toBe('standby')
      expect(route(rows, 'lan')).toMatchObject({ unavailable: true, action: null })
    } finally {
      stop()
    }
  })

  it('keeps the live relay route on an online card', () => {
    const stop = registerRelaySessionCheck(() => true)
    try {
      const { model, rows } = rowsOf(linkedCard('ready'), true)
      expect(model.offline).toBe(false)
      expect(model.connectionFacts.relaySessionUp).toBe(true)
      expect(routeInUse(model.connectionFacts)).toBe('cloud')
      expect(route(rows, 'cloud')?.badge.tone).toBe('active')
    } finally {
      stop()
    }
  })
})

// KAN-14831: remove both false route labels without losing the first menu action.
it('KAN-14831: an unconfirmed listing has no LAN badge or Offline caption and keeps its stop first', () => {
  const printer = tile('unconfirmed')
  Object.assign(printer, { label: 'Not reachable from here', detail: 'Not reachable from here', tone: 'off' })
  Object.assign(printer.entry, { section: 'found', host: 'candidate', beside: { printerId: EID }, row: { action: 'open' } })
  const model = homeCardActions.homeCardModel(printer, false, true, false, false)
  expect(model.connectionFacts.onThisNetwork).toBe(false)
  expect(homeCardMenuRows(model.menuContext)[0].id).toBe('estop')
  const card = mountCard(printer)
  expect(card.find('route-icons-stub').attributes('hideofflinelabel')).toBe('true')
  expect(card.text()).toContain('Not reachable from here')
  expect(card.text()).not.toMatch(/Offline|Nearby|Ready|Idle/)
  card.destroy()
})

// KAN-14835: the read has aged even when someone opens the printer.
it.each(['printing', 'paused', 'ready'] as const)('KAN-14835: keeps old %s readings and controls together', async state => {
  const printer = { ...tile(state), stale: true, label: '2 min. ago', heaterLines: ['Old 200°', 'Old 60°'] }
  const card = mountCard(printer)
  expect(card.text()).toContain('2 min. ago')
  expect(card.text()).toContain('Old 200°')
  expect(card.text()).toContain('Old 60°')
  const model = homeCardActions.homeCardModel(printer, true, true, false, false)
  const context = homeCardActions.cardMenuContext({ actionsFor: () => [] } as never, model, true)
  for (const menu of [model.menuContext, context]) {
    const rows = homeCardMenuRows(menu)
    expect(rows[0].id).toBe('estop')
    if (state === 'ready') expect(rows.some(row => row.id === 'start' && !row.disabled)).toBe(false)
    else {
      expect(rows.map(row => row.id).slice(3, 5)).toEqual([state === 'paused' ? 'resume' : 'pause', 'stop'])
      expect(rows.map(row => row.id)).not.toContain('start')
    }
  }
  const openCardEntry = vi.fn()
  await homeCardActions.activate({ openCardEntry } as never, printer, { id: 'start' })
  expect(openCardEntry).not.toHaveBeenCalled()
})

it.each(['printing', 'paused'] as const)('KAN-14835: loss after a %s report keeps print actions and the offline detail', state => {
  const printer = { ...tile('offline'), lastPrint: state, lastContactAt: Date.now() - 180000 }
  const model = homeCardActions.homeCardModel(printer, true, true, false, false)
  const rows = homeCardMenuRows(model.menuContext)
  expect(rows.map(row => row.id).slice(0, 5)).toEqual(['estop', 'separator', 'open', state === 'printing' ? 'pause' : 'resume', 'stop'])
  expect(mountCard(printer, true).text()).toContain('Last seen 3 min ago')
})

describe('KAN-14835: print commands at the card', () => {
  async function pending (id: 'resume' | 'pause' | 'stop', inside = false) {
    vi.useFakeTimers()
    const state = await import('@/services/muon-cloud/state')
    const printer = activePrintTile(id === 'resume' ? 'paused' : 'printing', 'operator')
    printer.entry.active = null
    const cloud = printer.entry.cloud!
    const previous = { printers: state.cloudState.printers, status: state.cloudState.status }
    state.cloudState.printers = [cloud]
    const sample = { reachable: true, via: 'relay' as const, updatedAt: Date.now(), state: printer.state }
    state.cloudState.status = { [cloud.id]: sample }
    let release!: () => void
    const dial = new Promise<void>(resolve => { release = resolve })
    const sent = vi.fn()
    const connection = vi.spyOn(state, 'cloudPrinterConnection').mockImplementation(async () => {
      if (!inside) await dial
      return {
        async fetch (path, init, progress, sending) {
          if (inside) await dial
          init?.signal?.throwIfAborted()
          sending?.()
          sent(path)
          return new Response()
        },
        openWebSocket: vi.fn(),
        close: vi.fn()
      }
    })
    const view = { control: (run: () => unknown) => run(), notice: '', $confirm: async () => true }
    const press = () => homeCardActions.activate(view as never, printer, { id })
    const result = press()
    await vi.advanceTimersByTimeAsync(0)
    return {
      result,
      release,
      sent,
      view,
      sample,
      press,
      printer,
      end () {
        release()
        connection.mockRestore()
        Object.assign(state.cloudState, previous)
        vi.useRealTimers()
      }
    }
  }

  it.each([4000, 60000, 600000])('drops a Resume still waiting after %i ms on each press', async ms => {
    const p = await pending('resume')
    try {
      await vi.advanceTimersByTimeAsync(3000)
      expect.soft(p.view.notice).toMatch(/Resume was not sent/)
      await vi.advanceTimersByTimeAsync(ms - 3000)
      p.release()
      await p.result
      expect(p.sent).not.toHaveBeenCalled()
    } finally { p.end() }
  })

  it('a second press on a restored connection never revives the first Resume', async () => {
    const p = await pending('resume')
    try {
      await vi.advanceTimersByTimeAsync(4000)
      const second = p.press()
      p.release()
      await Promise.all([p.result, second])
      expect(p.sent).toHaveBeenCalledTimes(1)
    } finally { p.end() }
  })

  it.each([false, true])('checks elapsed wall time after sleep even before the timer runs (relay dial %s)', async inside => {
    const p = await pending('resume', inside)
    try {
      vi.setSystemTime(Date.now() + 4000)
      p.release()
      await p.result
      expect(p.sent).not.toHaveBeenCalled()
      expect(p.view.notice).toContain('Resume was not sent')
    } finally { p.end() }
  })

  it.each(['expired', 'changed', 'offline', 'current'])('rechecks a %s paused reading at the relay', async kind => {
    const p = await pending('resume', true)
    try {
      if (kind === 'expired') p.sample.updatedAt -= 29000
      if (kind === 'changed') p.sample.state = 'printing'
      if (kind === 'offline') p.printer.entry.cloud!.online = false
      await vi.advanceTimersByTimeAsync(1200)
      p.release()
      await p.result
      expect(p.sent).toHaveBeenCalledTimes(kind === 'current' ? 1 : 0)
    } finally { p.end() }
  })

  it.each(['pause', 'stop'] as const)('reports a waiting and later sent %s without cancelling', async id => {
    const p = await pending(id, true)
    try {
      await vi.advanceTimersByTimeAsync(2999)
      expect(p.view.notice).toBe('')
      await vi.advanceTimersByTimeAsync(1)
      expect.soft(p.view.notice).toBe(`Not sent yet, ${p.printer.name} isn't answering. Look at the printer.`)
      await vi.advanceTimersByTimeAsync(60000)
      p.release()
      await p.result
      expect(p.sent).toHaveBeenCalledWith('/printer/print/' + (id === 'stop' ? 'cancel' : id))
      expect(p.view.notice).toContain('sent to ' + p.printer.name)
    } finally { p.end() }
  })

  it('reports Pause sent after sleep even if the warning timer has not run', async () => {
    const p = await pending('pause')
    try {
      vi.setSystemTime(Date.now() + 60000)
      p.release()
      await p.result
      expect(p.sent).toHaveBeenCalledTimes(1)
      expect(p.view.notice).toBe('Pause sent to ' + p.printer.name + '.')
    } finally { p.end() }
  })

  it.each(['aged', 'lost', 'opening'])('disables Resume in place when %s', async kind => {
    const printer = kind === 'lost' ? { ...tile('reconnecting'), lastPrint: 'paused' as const } : { ...tile('paused'), stale: kind === 'aged' }
    const model = homeCardActions.homeCardModel(printer, true, true, false, false)
    const context = homeCardActions.cardMenuContext({ actionsFor: () => [] } as never, model, kind === 'opening')
    const rows = homeCardMenuRows(context)
    expect(rows[0].id).toBe('estop')
    expect(rows[3]).toMatchObject({ id: 'resume', disabled: true, hint: 'once the printer answers' })
    expect(rows[4]).toMatchObject({ id: 'stop' })
  })
})

describe('KAN-14760: print commands at the card on this network', () => {
  async function local (id: 'resume' | 'pause' | 'stop') {
    vi.useFakeTimers()
    const printer = activePrintTile(id === 'resume' ? 'paused' : 'printing', 'operator')
    printer.entry.active = null
    printer.entry.cloud = undefined
    printer.remote = false
    printer.entry.lan = { apiUrl: 'http://192.168.1.20', health: { status: { reachable: true, state: printer.state, updatedAt: Date.now() } } } as never
    let answer!: (response: Response) => void
    let fail!: (error: Error) => void
    let signal: AbortSignal | undefined
    const request = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      signal = init?.signal ?? undefined
      answer = resolve
      fail = reject
      signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    vi.stubGlobal('fetch', request)
    const view = { control: (run: () => unknown) => run(), notice: '', $confirm: async () => true }
    const result = homeCardActions.activate(view as never, printer, { id })
    await vi.advanceTimersByTimeAsync(0)
    return {
      result,
      request,
      view,
      name: printer.name,
      signal: () => signal,
      answer: (response: Response) => answer(response),
      fail: (error: Error) => fail(error),
      end () { vi.unstubAllGlobals(); vi.useRealTimers() }
    }
  }

  it('gives up a Resume with no answer after the deadline and does not call it done', async () => {
    const p = await local('resume')
    try {
      await vi.advanceTimersByTimeAsync(3000)
      await p.result
      expect(p.signal()?.aborted).toBe(true)
      expect(p.view.notice).toBe(`Resume for ${p.name} is not confirmed. Check the printer.`)
    } finally { p.end() }
  })

  it('a Resume whose request fails is not confirmed either', async () => {
    const p = await local('resume')
    try {
      p.fail(new TypeError('Failed to fetch'))
      await p.result
      expect(p.view.notice).toBe(`Resume for ${p.name} is not confirmed. Check the printer.`)
    } finally { p.end() }
  })

  it.each(['pause', 'stop'] as const)('keeps trying %s and says it is not sent yet', async id => {
    const p = await local(id)
    try {
      expect(p.request).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(3000)
      expect(p.view.notice).toBe(`Not sent yet, ${p.name} isn't answering. Look at the printer.`)
      await vi.advanceTimersByTimeAsync(60000)
      expect(p.signal()?.aborted).toBe(false)
      p.answer(new Response())
      await p.result
      expect(p.view.notice).toBe(`${id === 'pause' ? 'Pause' : 'Cancel'} sent to ${p.name}.`)
    } finally { p.end() }
  })
})

it('KAN-14835: missing print stats on an answering printer still allow browsing Jobs', async () => {
  const printer = { ...tile('ready'), startBlocked: true }
  printer.entry.lan = { health: { status: { reachable: true, updatedAt: Date.now() } } } as never
  const openCardEntry = vi.fn()
  await homeCardActions.activate({ openCardEntry } as never, printer, { id: 'start' })
  expect(openCardEntry).toHaveBeenCalledWith(printer.entry, 'jobs')
})

it('KAN-14835: an active card rechecks the live pause at dispatch', async () => {
  const printer = activePrintTile('paused', 'operator')
  for (const [socketConnected, printerPaused] of [[false, true], [true, false]]) {
    const view = { control: (run: () => void) => run(), socketConnected, printerPaused, resumePrint: vi.fn(), notice: '' }
    await homeCardActions.activate(view as never, printer, { id: 'resume' })
    expect(view.resumePrint).not.toHaveBeenCalled()
    expect(view.notice).toContain('Resume was not sent')
  }
})
