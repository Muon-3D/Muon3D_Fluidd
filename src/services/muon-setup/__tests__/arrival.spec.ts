import { afterEach, describe, expect, it, vi } from 'vitest'
import { SetupVisit, mayBeMoving, moveToNormalPage, normalPageFor, openOwnPage } from '../arrival'
import { atWork } from '../waiting'
import type { SetupLocal } from '../state'
import type { SetupState } from '../types'

const known = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('@/services/printer-pages', () => ({ knownPrinters: () => known.list, printerPath: (slug: string) => `/${slug}` }))

const local = (patch: Partial<SetupLocal> = {}): SetupLocal =>
  ({ clientId: 'me', droveSetup: false, changingWifi: false, joinRev: null, claimed: false, tokens: {}, ...patch })
const said = (state: string, patch: Record<string, unknown> = {}) => ({ state, driver: null, ...patch }) as unknown as SetupState
const mine = { kind: 'web', client_id: 'me' }
const other = { kind: 'phone', client_id: 'other' }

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
    expect(await moveToNormalPage(location, async () => {
      location.href = 'http://10.42.0.1/walnut'
      return new Response('{}')
    })).toBe(false)
    expect(location.replace).not.toHaveBeenCalled()
  })

  it('on the page\'s own address takes this page\'s place, so Back does not return to it', async () => {
    const location = at()
    expect(await moveToNormalPage(location, async () => new Response('{}'))).toBe(true)
    expect(location.replace).toHaveBeenCalledWith('http://10.42.0.1/')
  })

  it.each([
    ['asks who is signing in', async () => new Response('', { status: 401 })],
    ['does not answer', async () => { throw new TypeError('gone') }]
  ])('stays where the printer %s', async (_, ask) => {
    const location = at()
    expect(await moveToNormalPage(location, ask as typeof fetch)).toBe(false)
    expect(location.replace).not.toHaveBeenCalled()
  })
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

  it('is while one of its ready items runs, on any screen', () => {
    expect(mayBeMoving(at('ready', item), false)).toBe(true)
    expect(mayBeMoving(at('finish', item, 'complete'), false)).toBe(true)
  })

  it('is while set-up is at that step and the printer cannot be read', () => {
    expect(mayBeMoving(at('ready'), true)).toBe(true)
    expect(mayBeMoving(at('ready'), false)).toBe(false)
    expect(mayBeMoving(at('network'), true)).toBe(false)
  })

  it('is not for other work, nor for a printer nothing was read from', () => {
    expect(mayBeMoving(at('network', { kind: 'join' }), false)).toBe(false)
    expect(mayBeMoving(at('update', { kind: 'update_install' }), false)).toBe(false)
    expect(mayBeMoving(null, true)).toBe(false)
  })

  it('opens the printer\'s own page so that Back leads to the set-up again', () => {
    const location = { href: 'http://10.42.0.1/printers/new/8a7f', assign: vi.fn() }
    openOwnPage(location)
    expect(location.assign).toHaveBeenCalledWith('http://10.42.0.1/')
  })
})
