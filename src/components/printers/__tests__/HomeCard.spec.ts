import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as routeChoice from '@/services/muon-cloud/route-choice'
import { mount } from '@vue/test-utils'
import HomeCard, { homeCardActions } from '../HomeCard.vue'
import { homeCardMenuRows, type HomeCardMenuAction } from '../home-card-menu'
import type { PrinterTile, TileState } from '@/services/printers-page/model'

const lanFetchMock = vi.hoisted(() => vi.fn())
const cloudFetchMock = vi.hoisted(() => vi.fn())
vi.mock('@/services/muon-cloud/discovery', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/discovery')>(),
  lanFetch: lanFetchMock
}))
vi.mock('@/services/muon-cloud/state', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/state')>(),
  cloudPrinterConnection: vi.fn(async () => ({ fetch: cloudFetchMock }))
}))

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

describe('home card Stop print', () => {
  type View = Parameters<typeof homeCardActions.activate>[0]
  const run = async (view: Record<string, unknown>, printer: PrinterTile) => {
    await homeCardActions.activate({ control: (action: () => unknown) => action(), ...view } as unknown as View, printer, { id: 'stop' })
  }

  it('on the printer Control is on, runs the same cancel (with its own confirm) once', async () => {
    const printer = tile('printing')
    printer.entry = { ...printer.entry, active: 'local' } as PrinterTile['entry']
    const cancelPrint = vi.fn()
    await run({ cancelPrint }, printer)
    expect(cancelPrint).toHaveBeenCalledTimes(1)
  })

  it('on another printer asks "Cancel this print?" first and sends nothing when the answer is Keep printing', async () => {
    const printer = tile('printing')
    const cancelPrint = vi.fn()
    const $confirm = vi.fn<[string, Record<string, unknown>?], Promise<boolean>>(async () => false)
    await run({ cancelPrint, $confirm }, printer)
    expect($confirm).toHaveBeenCalledTimes(1)
    expect($confirm.mock.calls[0][1]).toMatchObject({ title: 'Cancel this print?', buttonFalseText: 'Keep printing', danger: true })
    expect(cancelPrint).not.toHaveBeenCalled()
  })
})

describe('home card Stop print on a printer this page is not connected to', () => {
  type View = Parameters<typeof homeCardActions.activate>[0]
  const stop = async (printer: PrinterTile, answer: boolean) => {
    const $confirm = vi.fn(async () => answer)
    const view = { control: (action: () => unknown) => action(), cancelPrint: vi.fn(), $confirm, notice: null } as unknown as View & { notice: string | null }
    await homeCardActions.activate(view, printer, { id: 'stop' })
    return { view, $confirm }
  }
  const lanTile = () => {
    const printer = tile('printing')
    printer.entry = { ...printer.entry, lan: { apiUrl: 'http://192.168.1.20' } } as unknown as PrinterTile['entry']
    return printer
  }
  const cloudTile = () => {
    const printer = tile('printing')
    printer.remote = true
    printer.entry = { ...printer.entry, section: 'cloud', cloud: { id: 'p-oak' } } as unknown as PrinterTile['entry']
    return printer
  }

  beforeEach(() => {
    lanFetchMock.mockReset().mockResolvedValue({ ok: true })
    cloudFetchMock.mockReset().mockResolvedValue({ ok: true })
  })

  it('a LAN printer: one POST to /printer/print/cancel when confirmed, none when not', async () => {
    await stop(lanTile(), false)
    expect(lanFetchMock).not.toHaveBeenCalled()
    await stop(lanTile(), true)
    expect(lanFetchMock).toHaveBeenCalledTimes(1)
    expect(lanFetchMock).toHaveBeenCalledWith('http://192.168.1.20/printer/print/cancel', { method: 'POST' })
    expect(cloudFetchMock).not.toHaveBeenCalled()
  })

  it('a cloud-only printer: one POST to /printer/print/cancel when confirmed, none when not', async () => {
    await stop(cloudTile(), false)
    expect(cloudFetchMock).not.toHaveBeenCalled()
    await stop(cloudTile(), true)
    expect(cloudFetchMock).toHaveBeenCalledTimes(1)
    expect(cloudFetchMock).toHaveBeenCalledWith('/printer/print/cancel', { method: 'POST' })
    expect(lanFetchMock).not.toHaveBeenCalled()
  })

  it('says so when the route fails, instead of failing silently', async () => {
    lanFetchMock.mockResolvedValue({ ok: false })
    const { view } = await stop(lanTile(), true)
    expect((view as unknown as { notice: string }).notice).toBe('Could not stop Boxwood.')
  })
})

describe('the card of an unreachable printer says when it was last seen only from a real status read (KAN-9445, frame 2.1)', () => {
  const DAY = 86_400_000
  const threeDaysAgo = Date.now() - 3 * DAY

  /** The card as the page builds it, from a tile whose cloud record says it was last seen 3 days ago. */
  function card (status: { updatedAt: number } | null) {
    const printer = tile('unreachable')
    printer.entry = {
      ...printer.entry,
      section: 'cloud',
      cloud: { id: 'p-newt', name: 'Newt', last_seen: Math.floor(threeDaysAgo / 1000), online: false },
      lan: status ? { host: '192.168.1.20', name: 'Newt', endpointId: 'p-newt', apiUrl: 'http://192.168.1.20', health: { status: { reachable: true, updatedAt: status.updatedAt } } } : undefined
    } as unknown as PrinterTile['entry']
    const model = homeCardActions.homeCardModel(printer, true, true, false, false)
    return mount(HomeCard, {
      propsData: { tile: model.tile, facts: model.facts, menuContext: model.menuContext, href: model.path, offline: model.offline, noAccess: model.noAccess, reportedAt: model.reportedAt },
      stubs: { PrinterStill: true, RouteIcons: true, TimerPill: true, HomeCardMenu: true }
    })
  }
  const pill = (w: ReturnType<typeof card>) => w.find('[data-tid="card-state-pill"]').text()

  it('(a) a status really read 3 days ago reads "Offline · last seen 3 d ago"', () => {
    expect(pill(card({ updatedAt: threeDaysAgo }))).toBe('Offline · last seen 3 d ago')
  })

  it('(b) only the cloud last_seen 3 days ago reads "Not reachable", never "last seen"', () => {
    const w = card(null)
    expect(pill(w)).toBe('Not reachable')
    expect(w.text()).not.toContain('last seen')
  })

  it('(c) no time at all reads "Not reachable"', () => {
    const printer = tile('unreachable')
    const model = homeCardActions.homeCardModel(printer, true, true, false, false)
    const w = mount(HomeCard, {
      propsData: { tile: model.tile, facts: model.facts, menuContext: model.menuContext, href: model.path, offline: model.offline, noAccess: model.noAccess, reportedAt: model.reportedAt },
      stubs: { PrinterStill: true, RouteIcons: true, TimerPill: true, HomeCardMenu: true }
    })
    expect(pill(w)).toBe('Not reachable')
  })
})
