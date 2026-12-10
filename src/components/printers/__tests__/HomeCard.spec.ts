import { describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import * as routeChoice from '@/services/muon-cloud/route-choice'
import HomeCard, { homeCardActions } from '../HomeCard.vue'
import HeatStripes from '../HeatStripes.vue'
import { homeCardMenuRows, type HomeCardMenuAction } from '../home-card-menu'
import type { PrinterTile, TileState } from '@/services/printers-page/model'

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

describe('home card Share (frame 2.7)', () => {
  it('an account printer opens the share drawer, not the access panel', async () => {
    const printer = tile('ready')
    printer.entry = { ...printer.entry, section: 'cloud', cloud: { id: 'p1', name: 'x' } } as unknown as PrinterTile['entry']
    const startShare = vi.fn()
    const openCardEntry = vi.fn()
    const view = { account: { id: 'a1' }, startShare, openCardEntry } as unknown as Parameters<typeof homeCardActions.activate>[0]
    await homeCardActions.activate(view, printer, { id: 'share' })
    expect(startShare).toHaveBeenCalledWith(printer.entry)
    expect(openCardEntry).not.toHaveBeenCalled()
  })

  it('signed out it asks the share flow, which shows the account-needed sheet', async () => {
    const printer = tile('ready')
    const startShare = vi.fn()
    const view = { account: null, startShare } as unknown as Parameters<typeof homeCardActions.activate>[0]
    await homeCardActions.activate(view, printer, { id: 'share' })
    expect(startShare).toHaveBeenCalledWith(printer.entry)
  })
})

describe('home card heater stripes (frame 2.1)', () => {
  const mountCard = (printer: PrinterTile, props: Record<string, unknown> = {}) => shallowMount(HomeCard, {
    propsData: { tile: printer, facts: {}, menuContext: {}, href: '/', ...props },
    stubs: { HeatStripes }
  })
  const fills = (w: ReturnType<typeof mountCard>) => [
    w.find('[data-tid="heat-nozzle-fill"]'),
    w.find('[data-tid="heat-plate-fill"]')
  ]

  it('sizes the nozzle and plate tracks from the tile temperatures and labels them', () => {
    const printer = { ...tile('ready'), temps: { nozzle: 150, bed: 60 } }
    const w = mountCard(printer)
    const [nozzle, plate] = fills(w)
    expect(nozzle.attributes('style')).toContain('--t: 0.500')
    expect(plate.attributes('style')).toContain('--t: 0.500')
    expect(w.findAll('.heat__track')).toHaveLength(2)
    const readout = w.find('[data-tid="heat-readout"]')
    expect(readout.text()).toContain('Nozzle 150°C')
    expect(readout.text()).toContain('Plate 60°C')
    expect(w.find('[data-tid="heat-stripes"]').classes()).not.toContain('heat--cold')
  })

  it('falls back to the job temperatures when the tile has no reading of its own', () => {
    const printer = { ...tile('printing'), job: { nozzle: 210, bed: 60 } } as unknown as PrinterTile
    const [nozzle, plate] = fills(mountCard(printer))
    expect(nozzle.exists()).toBe(true)
    expect(plate.exists()).toBe(true)
  })

  it('leaves the tracks empty and the readout dashed when the printer is cold', () => {
    const w = mountCard({ ...tile('ready'), temps: { nozzle: null, bed: null } })
    expect(fills(w).map(fill => fill.exists())).toEqual([false, false])
    expect(w.findAll('.heat__track')).toHaveLength(2)
    expect(w.find('[data-tid="heat-stripes"]').classes()).toContain('heat--cold')
    expect(w.find('[data-tid="heat-readout"]').text()).toContain('Nozzle —')
  })

  it('leaves the tracks empty when the card is offline, whatever the last reading was', () => {
    const w = mountCard({ ...tile('offline'), temps: { nozzle: 215, bed: 60 } }, { offline: true })
    expect(fills(w).map(fill => fill.exists())).toEqual([false, false])
    expect(w.find('[data-tid="heat-readout"]').text()).toContain('Plate —')
  })
})
