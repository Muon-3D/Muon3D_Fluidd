import { describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import * as routeChoice from '@/services/muon-cloud/route-choice'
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
    for (const id of ['details', 'connection', 'share'] as const) {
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
    return mountCard(printer).find('[data-tid="card-detail"]').text()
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

describe('KAN-10441 home card detail in every state', () => {
  const cases = [
    ['printing', 'Printing · 42% · via Bluetooth', 'Printing · 42%'],
    ['paused', 'Paused · connected locally', 'Paused'],
    ['ready', 'Remote, through Muon3D', 'Ready'],
    ['error', 'Heater fault · via Bluetooth · on this network', 'Heater fault'],
    ['locked', 'Needs access · connected locally', 'Needs access'],
    ['connecting', 'Connecting through Muon3D…', ''],
    ['connecting', 'Connecting through Muon3D...', ''],
    ['connecting', 'Available through Muon3D', ''],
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
    expect(card.text()).not.toMatch(/through Muon3D|· (?:on this network|connected locally|via Bluetooth)/i)
    expect(line.text()).toBe(expected)
    expect(line.attributes('title')).toBe(expected)
  })
})
