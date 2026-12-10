import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import * as routeChoice from '@/services/muon-cloud/route-choice'
import HomeCard, { homeCardActions } from '../HomeCard.vue'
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

describe('home card for a printer shared with you (frame 2.16)', () => {
  function sharedCard (role?: 'operator' | 'viewer') {
    const printer = tile('ready')
    printer.sharedBy = 'Alex Example'
    printer.entry = { ...printer.entry, section: 'cloud', cloud: { id: 'p1', name: 'Studio M1', model: 'M1', share_id: 's1', shared: true, role } } as unknown as PrinterTile['entry']
    const { menuContext, facts } = homeCardActions.homeCardModel(printer, true, true, false, false)
    return mount(HomeCard, {
      propsData: { tile: printer, facts, menuContext, href: '/printer/x' },
      stubs: { PrinterStill: true, RouteIcons: true, TimerPill: true, HomeCardMenu: true }
    })
  }

  it('puts the badge on the name line and the owner line below, with no "from" tag', () => {
    const w = sharedCard('operator')
    expect(w.find('.hcard__title [data-tid="shared-badge"]').text()).toBe('Shared with you')
    expect(w.find('.hcard__title').classes()).toContain('hcard__title--shared')
    expect(w.find('[data-tid="shared-by"]').text()).toBe('Shared by Alex Example · can print')
    expect(w.text()).not.toContain('from Alex')
  })

  it('says can watch for a viewer share', () => {
    expect(sharedCard('viewer').find('[data-tid="shared-by"]').text()).toBe('Shared by Alex Example · can watch')
  })

  it('has no badge on your own printer', () => {
    const w = mount(HomeCard, {
      propsData: { tile: tile('ready'), facts: {}, menuContext: { kind: 'own', state: 'idle', signedIn: true }, href: '/x' },
      stubs: { PrinterStill: true, RouteIcons: true, TimerPill: true, HomeCardMenu: true }
    })
    expect(w.find('[data-tid="shared-badge"]').exists()).toBe(false)
    expect(w.find('.hcard__title').classes()).not.toContain('hcard__title--shared')
  })

  it('offers the shared menu: no Share, Rename or Remove, with the owner note on Leave', () => {
    const w = sharedCard('operator')
    const rows = homeCardMenuRows((w.props('menuContext') as Parameters<typeof homeCardMenuRows>[0]))
    const ids = rows.map(r => r.id)
    expect(ids).toEqual(expect.arrayContaining(['open', 'start', 'move', 'details', 'connection', 'leave']))
    for (const id of ['share', 'rename', 'remove']) expect(ids).not.toContain(id)
    expect(rows.find(r => r.id === 'leave')).toMatchObject({ note: 'Only Alex Example can rename or share it.' })
  })

  it('an idle shared printer offers Start a print… and its Leave note, never Share, Rename or Remove', () => {
    const rows = homeCardMenuRows({ kind: 'shared', state: 'idle', signedIn: true, ownerName: 'Alex Example', canLeave: true })
    expect(rows.map(row => ('label' in row ? row.label : row.id))).toEqual([
      'Open', 'Start a print…', 'Move to bench…', 'Details', 'separator', 'Leave'
    ])
  })

  it('Leave confirms with the account copy, then removes the share', async () => {
    const { accountApi } = await import('@/services/account/api')
    const remove = vi.spyOn(accountApi, 'removeShare').mockResolvedValue(undefined as never)
    const printer = tile('ready')
    printer.sharedBy = 'Alex Example'
    printer.entry = { ...printer.entry, cloud: { id: 'p1', share_id: 's1' } } as unknown as PrinterTile['entry']
    const confirm = vi.fn(async () => true)
    const view = { $confirm: confirm, notice: null } as unknown as Parameters<typeof homeCardActions.activate>[0]
    await homeCardActions.activate(view, printer, { id: 'leave' })
    expect((confirm.mock.calls as unknown[][])[0][0]).toBe('You stop seeing it. Alex Example can share it with you again.')
    expect(remove).toHaveBeenCalledWith('p1', 's1')
  })

  async function leave (removeShare: () => Promise<never>, refresh: () => Promise<void>) {
    const { accountApi } = await import('@/services/account/api')
    const state = await import('@/services/muon-cloud/state')
    vi.spyOn(accountApi, 'removeShare').mockImplementation(removeShare)
    const refreshed = vi.spyOn(state, 'refreshPrinters').mockImplementation(refresh as never)
    const printer = tile('ready')
    printer.sharedBy = 'Alex Example'
    printer.entry = { ...printer.entry, cloud: { id: 'p1', share_id: 's1' } } as unknown as PrinterTile['entry']
    const view = { $confirm: vi.fn(async () => true), notice: null as string | null }
    await homeCardActions.activate(view as unknown as Parameters<typeof homeCardActions.activate>[0], printer, { id: 'leave' })
    return { notice: view.notice, refreshed }
  }

  it('a failed Leave shows the error and leaves the list alone', async () => {
    const { notice, refreshed } = await leave(async () => { throw new Error('Could not leave Studio M1.') }, async () => {})
    expect(notice).toBe('Could not leave Studio M1.')
    expect(refreshed).not.toHaveBeenCalled()
  })

  it('a refresh that fails after the DELETE still says you left', async () => {
    const { notice } = await leave(async () => undefined as never, async () => { throw new Error('offline') })
    expect(notice).toBe('You left Boxwood')
  })
})
