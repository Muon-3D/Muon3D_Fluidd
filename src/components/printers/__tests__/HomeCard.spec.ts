import { describe, expect, it, vi } from 'vitest'
import { computed } from 'vue'
import { EID, fakeEndpoint, fakePrinter } from '@/services/muon-ble/__tests__/fakes'
import { bluetoothLinkUp, bluetoothRouteFor, leaveBluetoothRoute, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { mount, shallowMount } from '@vue/test-utils'
import * as routeChoice from '@/services/muon-cloud/route-choice'
import * as hosted from '@/services/secure-origin/hosted'
import { facts } from '@/components/connection/__tests__/states'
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

describe('home card print control', () => {
  for (const [id, state, method] of [['pause', 'printing', 'pausePrint'], ['resume', 'paused', 'resumePrint']] as const) {
    it.each([
      ['viewer', false], [undefined, false], ['operator', true], ['owner', true], ['LAN-only', true]
    ] as const)('checks role %s before ' + id, async (role, allowed) => {
      const pausePrint = vi.fn()
      const resumePrint = vi.fn()
      const control = vi.fn(async (run: () => unknown) => run())
      const view = { pausePrint, resumePrint, control }
      const printer = activePrintTile(state, role, role !== 'LAN-only')
      await homeCardActions.activate(view as unknown as Parameters<typeof homeCardActions.activate>[0], printer, { id })
      expect(control).toHaveBeenCalledTimes(allowed ? 1 : 0)
      expect(view[method]).toHaveBeenCalledTimes(allowed ? 1 : 0)
      expect(view[method === 'pausePrint' ? 'resumePrint' : 'pausePrint']).not.toHaveBeenCalled()
    })

    it.each(['viewer', undefined])('refuses ' + id + ' before dispatch for a non-active card with role %s', async role => {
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

describe('home card Details, Connection and Share', () => {
  for (const [name, section] of [['a saved local card', 'local'], ['a found card', 'found']] as const) {
    for (const id of ['details', 'share'] as const) {
      it(`${id} on ${name} never connects or holds a route`, async () => {
        const printer = tile('ready')
        printer.entry = { ...printer.entry, section } as PrinterTile['entry']
        const choose = vi.spyOn(routeChoice, 'chooseRouteMode')
        const connectLocal = vi.fn()
        const openAccess = vi.fn()
        const openCardEntry = vi.fn(async () => true)
        const push = vi.fn(async () => {})
        const view = {
          account: {}, connectLocal, openAccess, openCardEntry, $router: { push }, $store: { getters: { 'server/componentSupport': () => true } }
        } as unknown as Parameters<typeof homeCardActions.activate>[0]
        await homeCardActions.activate(view, printer, { id })
        expect(connectLocal).not.toHaveBeenCalled()
        expect(choose).not.toHaveBeenCalled()
        expect(openAccess).not.toHaveBeenCalled()
        expect(openCardEntry).toHaveBeenCalledWith(printer.entry, 'access')
        expect(push).not.toHaveBeenCalled()
      })
    }
  }

  async function openConnection (state = facts()) {
    const printer = tile('ready')
    printer.entry.endpointId = 'boxwood'
    const wrapper = mount(HomeCard, {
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

  it.each([
    ['action-cloud', 'connect-cloud'],
    ['prefer-ble', 'connect-bluetooth'],
    ['prefer-auto', 'connect-auto']
  ])('opens Connection without navigating and dispatches %s once', async (button, id) => {
    const wrapper = await openConnection()
    try {
      await wrapper.get(`[data-tid="connection-${button}"]`).trigger('click')
      expect(wrapper.emitted('action')).toEqual([[{ id }]])
    } finally {
      wrapper.destroy()
    }
  })

  it('an open printer shows its access panel directly', async () => {
    const printer = tile('ready')
    printer.entry = { ...printer.entry, active: 'local' } as PrinterTile['entry']
    const openAccess = vi.fn()
    const view = { openAccess } as unknown as Parameters<typeof homeCardActions.activate>[0]
    await homeCardActions.activate(view, printer, { id: 'details' })
    expect(openAccess).toHaveBeenCalledWith(printer.entry)
  })
})

describe('home card detail line while printing', () => {
  const job = (over: Record<string, unknown>) => ({ file: 'Cable_clips.gcode', progress: 42, secondsLeft: null, layer: null, layers: null, nozzle: null, bed: null, ...over })
  const detail = (state: TileState, jobOver: Record<string, unknown> | null) => {
    const printer = { ...tile(state), job: jobOver ? job(jobOver) : null } as PrinterTile
    const wrapper = shallowMount(HomeCard, {
      propsData: {
        tile: printer,
        facts: { signedIn: false },
        menuContext: { kind: 'own', state: 'printing', signedIn: false },
        href: '/boxwood'
      },
      stubs: { 'printer-still': true, 'timer-pill': true, 'route-icons': true, 'tone-pill': true, 'home-card-menu': true, 'v-progress-circular': true }
    })
    return wrapper.find('[data-tid="card-detail"]').text()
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
      expect(disconnect()).toMatchObject({ label: 'Disconnect Bluetooth' })
      await homeCardActions.activate({} as Parameters<typeof homeCardActions.activate>[0], card, { id: 'ble-disconnect' })
      expect(printer.calls).toContain('disconnect')
      expect(model.value.facts.bluetoothLinkUp).toBe(false)
      expect(disconnect()).toBeUndefined()
    } finally {
      stopUsingBluetoothFor(EID)
    }
  })
})
