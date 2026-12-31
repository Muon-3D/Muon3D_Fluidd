import { afterEach, describe, expect, it, vi } from 'vitest'
import { SetupVisit, mayBeMoving, moveToNormalPage, normalPageFor, openOwnPage, ownPage } from '../arrival'
import { takeSetupPage } from '../page-from-setup'
import { atWork } from '../waiting'
import { dismissStop, stopNotSent } from '@/services/control/emergency-stop'
import { running } from '@/services/control/stop-running'
import type { SetupLocal } from '../state'
import type { SetupState } from '../types'

const known = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('@/services/printer-pages', async importOriginal => ({ ...await importOriginal<object>(), knownPrinters: () => known.list }))

const local = (patch: Partial<SetupLocal> = {}): SetupLocal =>
  ({ clientId: 'me', droveSetup: false, changingWifi: false, joinRev: null, claimed: false, tokens: {}, ...patch })
const said = (state: string, patch: Record<string, unknown> = {}) => ({ state, driver: null, ...patch }) as unknown as SetupState
const mine = { kind: 'web', client_id: 'me' }
const other = { kind: 'phone', client_id: 'other' }
const mallow = { name: 'Mallow', suffix: '8A7F' }

describe('what a set-up page is, visit by visit', () => {
  it('a printer found set up on arrival is set up already, also in a tab that set one up before', () => {
    expect(new SetupVisit().see(said('complete'), local())).toBe('set-up-already')
    expect(new SetupVisit().see(said('complete'), local({ droveSetup: true }))).toBe('set-up-already')
  })

  it('claims nothing while the printer has not said', () => {
    for (const state of [null, said('pending'), said('unknown')]) expect(new SetupVisit().see(state, local())).toBe('open')
  })

  it('the visit that ends the set-up stays, also when the last steps were at the printer\'s screen', () => {
    for (const driver of [mine, { kind: 'panel', client_id: 'panel' }, null]) {
      const visit = new SetupVisit()
      expect(visit.see(said('new'), local())).toBe('open')
      expect(visit.see(said('in_progress', { driver }), local({ droveSetup: true }))).toBe('open')
      expect(visit.see(said('complete'), local({ droveSetup: true }))).toBe('finished-here')
    }
  })

  it('a set-up that another device ends is set up already', () => {
    const watched = new SetupVisit()
    watched.see(said('in_progress', { driver: other }), local())
    expect(watched.see(said('complete'), local())).toBe('set-up-already')
    const taken = new SetupVisit()
    taken.see(said('in_progress', { driver: mine }), local({ droveSetup: true }))
    taken.see(said('in_progress', { driver: other }), local({ droveSetup: true }))
    expect(taken.see(said('complete'), local({ droveSetup: true }))).toBe('set-up-already')
  })

  it('the wait for the first press of the knob is still the set-up', () => {
    expect(new SetupVisit().see(said('complete', { needs_press: true }), local())).toBe('open')
  })

  it('"Change Wi-Fi" chosen on the set-up page stays; kept from an earlier visit it does not', () => {
    expect(new SetupVisit().see(said('complete'), local({ changingWifi: true }))).toBe('set-up-already')
    const visit = new SetupVisit()
    visit.see(said('complete'), local())
    expect(visit.see(said('complete'), local({ changingWifi: true }))).toBe('open')
  })
})

describe('the page the list opens for a printer', () => {
  const ID = 'ab'.repeat(32)
  afterEach(() => { known.list = [] })

  it('is found by full id, by address, or by the one printer with those four characters', () => {
    known.list = [
      { kind: 'cloud', slug: 'mallow-8a7f', printerId: ID },
      { kind: 'local', slug: 'oak-1111', instance: { apiUrl: 'http://192.168.1.9/', endpointId: null } }
    ]
    expect(normalPageFor({ id: ID, suffix: '8a7f', apiUrl: '' })).toBe('/mallow-8a7f')
    expect(normalPageFor({ id: '', suffix: '8A7F', apiUrl: '' })).toBe('/mallow-8a7f')
    expect(normalPageFor({ id: '', suffix: '1111', apiUrl: 'http://192.168.1.9' })).toBe('/oak-1111')
  })

  it('is none for a printer nothing here knows, for another id, or where two share the characters', () => {
    expect(normalPageFor({ id: ID, suffix: '8a7f', apiUrl: '' })).toBeNull()
    known.list = [{ kind: 'cloud', slug: 'mallow-8a7f', printerId: 'cd'.repeat(32) }]
    expect(normalPageFor({ id: ID, suffix: '8a7f', apiUrl: '' })).toBeNull()
    known.list = [{ kind: 'cloud', slug: 'mallow-8a7f', printerId: ID }, { kind: 'cloud', slug: 'oak-8a7f', printerId: 'cd'.repeat(32) }]
    expect(normalPageFor({ id: '', suffix: '8a7f', apiUrl: '' })).toBeNull()
  })

  it('is not another printer\'s entry that has this address now', () => {
    known.list = [{ kind: 'local', slug: 'boxwood-367a', instance: { apiUrl: 'http://192.168.1.20', endpointId: ID } }]
    expect(normalPageFor({ id: '', suffix: '8a7f', apiUrl: 'http://192.168.1.20' })).toBeNull()
    known.list = [{ kind: 'local', slug: 'boxwood-367a', instance: { apiUrl: 'http://192.168.1.20' } }]
    expect(normalPageFor({ id: ID, suffix: '8a7f', apiUrl: 'http://192.168.1.20' })).toBeNull()
  })

  const at = () => ({ href: 'http://10.42.0.1/setup', replace: vi.fn() })

  it('does not move somebody who has gone to another page while the printer was asked', async () => {
    const location = at()
    expect(await moveToNormalPage(mallow, location, async () => {
      location.href = 'http://10.42.0.1/walnut'
      return new Response('{}')
    })).toBe(false)
    expect(location.replace).not.toHaveBeenCalled()
  })

  // The request, its later tries and its words all live in this page.
  it.each([
    ['its answer is on the page', () => stopNotSent('Mallow'), dismissStop],
    ['it is still being sent, its notice put away', () => running.add(mallow), () => running.delete(mallow)]
  ])('does not move while there is a stop: %s', async (_, press, over) => {
    const location = at()
    const go = () => moveToNormalPage(mallow, location, async () => {
      press()
      return new Response('{}')
    })
    expect(await go()).toBe(false)
    expect(location.replace).not.toHaveBeenCalled()
    over()
    expect(await moveToNormalPage(mallow, location, async () => new Response('{}'))).toBe(true)
  })

  it('on the page\'s own address takes this page\'s place, so Back does not return to it', async () => {
    const location = at()
    expect(await moveToNormalPage(mallow, location, async () => new Response('{}'))).toBe(true)
    expect(location.replace).toHaveBeenCalledWith('http://10.42.0.1/')
  })

  // There the front page is the list of every printer.
  it('on the name every printer answers to: goes to this one\'s page, and asks the printer at the address', async () => {
    const location = { href: 'http://muon3d.local/setup', replace: vi.fn() }
    const ask = vi.fn(async () => new Response('{}'))
    expect(await moveToNormalPage(mallow, location, ask)).toBe(true)
    expect(ask.mock.calls[0]).toEqual(['http://muon3d.local/server/info', expect.anything()])
    expect(location.replace).toHaveBeenCalledWith('http://muon3d.local/mallow-8a7f')
  })

  it('on that name, with its four characters unknown: stays, and asks nothing', async () => {
    const location = { href: 'http://muon3d.local/setup', replace: vi.fn() }
    const ask = vi.fn(async () => new Response('{}'))
    expect(await moveToNormalPage({ name: 'Mallow', suffix: '' }, location, ask)).toBe(false)
    expect(ask).not.toHaveBeenCalled()
    expect(location.replace).not.toHaveBeenCalled()
  })

  it.each([
    ['asks who is signing in', async () => new Response('', { status: 401 })],
    ['does not answer', async () => { throw new TypeError('gone') }]
  ])('stays where the printer %s', async (_, ask) => {
    const location = at()
    expect(await moveToNormalPage(mallow, location, ask as typeof fetch)).toBe(false)
    expect(location.replace).not.toHaveBeenCalled()
  })
})

// Not every browser has AbortSignal.timeout.
it('a printer that says nothing is not waited for longer than a few seconds', async () => {
  vi.stubGlobal('AbortSignal', Object.assign(class {}, { timeout: undefined }))
  vi.useFakeTimers()
  try {
    const location = { href: 'http://10.42.0.1/setup', replace: vi.fn() }
    let moved: boolean | null = null
    moveToNormalPage(mallow, location, (_, init) => new Promise((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })).then(answer => { moved = answer })
    await vi.advanceTimersByTimeAsync(5000)
    expect(moved).toBe(false)
    expect(location.replace).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

// main.ts asks this before the first page is left for a set-up.
describe('a printer at work', () => {
  it.each([
    ['printing', { print_stats: { state: 'printing' } }],
    ['paused', { print_stats: { state: 'paused' } }],
    ['a hot nozzle set', { print_stats: { state: 'standby' }, extruder: { target: 210 } }],
    ['a plate set', { heater_bed: { target: 60 } }]
  ])('%s', (_, objects) => { expect(atWork(objects)).toBe(true) })

  it('idle with every heater off, or nothing read, is not', () => {
    expect(atWork({ print_stats: { state: 'standby' }, extruder: { target: 0 } })).toBe(false)
    expect(atWork(undefined)).toBe(false)
  })
})

describe('whether the printer in set-up may be moving', () => {
  const at = (cursor: string, op: unknown = null, state = 'in_progress') => said(state, { cursor, op })
  const item = { kind: 'ready_item', item: 'self_test' }

  it('may, for the whole step of the calibrations, whether or not an item says it runs', () => {
    expect(mayBeMoving(at('ready', item))).toBe(true)
    expect(mayBeMoving(at('ready'))).toBe(true)
  })

  it('may while a ready item runs, on any screen', () => {
    expect(mayBeMoving(at('finish', item, 'complete'))).toBe(true)
  })

  it('is not at another step, after the set-up, or for a printer nothing was read from', () => {
    expect(mayBeMoving(at('network', { kind: 'join' }))).toBe(false)
    expect(mayBeMoving(at('update', { kind: 'update_install' }))).toBe(false)
    expect(mayBeMoving(at('ready', null, 'complete'))).toBe(false)
    expect(mayBeMoving(null)).toBe(false)
  })

  it('opens the printer\'s own page so that Back leads to the set-up again', () => {
    const location = { href: 'http://10.42.0.1/printers/new/8a7f', assign: vi.fn() }
    openOwnPage(mallow, location)
    expect(location.assign).toHaveBeenCalledWith('http://10.42.0.1/')
  })

  it('on the name every printer answers to, that page is under its own four characters; without them there is none', () => {
    const location = { href: 'http://muon3d.local/printers/new/8a7f', assign: vi.fn() }
    openOwnPage(mallow, location)
    expect(location.assign).toHaveBeenCalledWith('http://muon3d.local/mallow-8a7f')
    expect(ownPage({ name: null, suffix: '8a7f' }, location.href)).toBe('http://muon3d.local/m1-8a7f')
    location.assign.mockClear()
    openOwnPage({ name: 'Mallow', suffix: '' }, location)
    expect(location.assign).not.toHaveBeenCalled()
    expect(ownPage({ name: 'Mallow', suffix: '' }, location.href)).toBeNull()
  })
})

describe('KAN-15082 the next load from set-up', () => {
  const own = 'http://10.42.0.1/'
  const shared = 'http://muon3d.local/'
  const location = (origin: string) => ({ href: origin + 'setup', assign: vi.fn(), replace: vi.fn() })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    sessionStorage.clear()
  })

  it('on the printer’s own address the front page carries its origin once', () => {
    const here = location(own)
    here.assign.mockImplementation(() => expect(takeSetupPage(own)).toBe('http://10.42.0.1'))
    openOwnPage(mallow, here)
    expect(here.assign).toHaveBeenCalledOnce()
    expect(takeSetupPage(own)).toBeNull()
  })

  it('another printer on the shared address uses up the mark without taking it', async () => {
    await moveToNormalPage(mallow, location(shared), async () => new Response())
    expect(takeSetupPage(shared + 'oak-1234')).toBeNull()
    expect(takeSetupPage(shared + 'mallow-8a7f')).toBeNull()
  })

  it('expires after three minutes', () => {
    vi.useFakeTimers()
    openOwnPage(mallow, location(own))
    vi.advanceTimersByTime(180_001)
    expect(takeSetupPage(own)).toBeNull()
  })

  it('leaves nothing when the page cannot open', async () => {
    const here = location(own)
    expect(await moveToNormalPage(mallow, here, async () => new Response(null, { status: 401 }))).toBe(false)
    expect(takeSetupPage(own)).toBeNull()
    here.assign.mockImplementation(() => { throw new Error('Navigation cancelled') })
    expect(() => openOwnPage(mallow, here)).toThrow('Navigation cancelled')
    expect(takeSetupPage(own)).toBeNull()
  })

  it('still opens the page when the tab cannot store a mark', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Unavailable') })
    const here = location(own)
    openOwnPage(mallow, here)
    expect(here.assign).toHaveBeenCalledWith(own)
    expect(takeSetupPage(own)).toBeNull()
  })
})
