import { describe, expect, it } from 'vitest'
import { verdict, type QuietFacts } from '../quiet'
import type { PrinterTile } from '@/services/printers-page/model'

const NOW = 1_800_000_000_000
const read = (over: Record<string, unknown> = {}) => ({
  reachable: true, state: 'standby', extruder: { temperature: 24, target: 0 }, bed: { temperature: 23, target: 0 }, updatedAt: NOW - 3000, ...over
})
const tile = (over: Record<string, unknown> = {}, entry: Record<string, unknown> = {}) =>
  ({ key: 'a', state: 'ready', entry: { cloud: { id: 'a' }, active: null, ...entry }, ...over }) as unknown as PrinterTile
const closed = { connected: false, ready: false, state: '', print: '', heaters: [] }
const facts = (over: Partial<QuietFacts> = {}): QuietFacts =>
  ({ listed: true, stop: false, looking: false, seen: new Map(), tiles: [tile()], cloud: { a: read() }, open: closed, now: NOW, ...over })
const own = (over: Record<string, unknown> = {}) =>
  ({ connected: true, ready: true, state: 'ready', print: 'standby', heaters: [{ target: 0 }, { target: 0 }], ...over }) as QuietFacts['open']

describe('the pictures on the cards move only while every printer is known to be doing nothing', () => {
  it('every printer read just now, idle and cold: they may', () => {
    expect(verdict(facts())).toBe('idle')
    expect(verdict(facts({ tiles: [] }))).toBe('idle')
    expect(verdict(facts({ open: own() }))).toBe('idle')
  })

  it.each([
    ['prints', { tiles: [tile({ state: 'printing' })] }],
    ['is paused', { tiles: [tile({ state: 'paused' })] }],
    ['says it prints, whatever the card says yet', { cloud: { a: read({ state: 'printing' }) } }],
    ['heats its nozzle', { cloud: { a: read({ extruder: { temperature: 30, target: 210 } }) } }],
    ['heats its bed', { cloud: { a: read({ bed: { temperature: 30, target: 60 } }) } }],
    ['has a stop pressed', { stop: true }],
    ['is this tab\'s and prints', { open: own({ print: 'printing' }) }],
    ['is this tab\'s and is busy moving', { open: own({ state: 'busy' }) }],
    ['is this tab\'s and heats a chamber', { open: own({ heaters: [{ target: 0 }, { target: 45 }] }) }]
  ])('never while a printer %s', (_, over) => {
    expect(verdict(facts(over as Partial<QuietFacts>))).toBe('busy')
  })

  it.each([
    ['the lists are not read yet', { listed: false }],
    ['a printer is still connecting', { tiles: [tile({ state: 'connecting' })] }],
    ['a printer only says it is on this network', { tiles: [tile({ state: 'here' })] }],
    ['a printer has a fault', { tiles: [tile({ state: 'error' })] }],
    ['a printer was found and never read', { tiles: [tile({}, { cloud: null })], cloud: {} }],
    ['ready comes without a status read', { cloud: {} }],
    ['the read is over a minute old', { cloud: { a: read({ updatedAt: NOW - 61_000 }) } }],
    ['the last read failed', { cloud: { a: read({ reachable: false }) } }],
    ['the printer software is not ready', { cloud: { a: read({ state: 'klipper shutdown' }) } }],
    ['the targets are not said', { cloud: { a: read({ bed: undefined }) } }],
    ['this tab\'s printer has no heater read', { open: own({ heaters: [] }) }],
    ['this tab\'s printer is not ready', { open: own({ ready: false }) }],
    ['a card is this tab\'s printer and its socket is closed', { tiles: [tile({}, { active: 'local' })] }]
  ])('not while %s', (_, over) => {
    expect(verdict(facts(over as Partial<QuietFacts>))).toBe('unknown')
  })

  it('one busy printer outweighs the rest, and one unknown one is enough', () => {
    expect(verdict(facts({ tiles: [tile(), tile({ key: 'b', state: 'connecting' })] }))).toBe('unknown')
    expect(verdict(facts({ tiles: [tile({ state: 'connecting' }), tile({ state: 'printing' })] }))).toBe('busy')
  })

  it('a printer of another make needs its state and every target', () => {
    const other = (status: unknown) => facts({ tiles: [tile({}, { cloud: null, foreign: { status } })] })
    const cold = { state: 'idle', temps: [{ id: 'nozzle', actual: 22, target: 0 }] }
    expect(verdict(other(cold))).toBe('idle')
    expect(verdict(other({ ...cold, temps: [{ id: 'nozzle', actual: 22, target: 200 }] }))).toBe('busy')
    expect(verdict(other({ ...cold, temps: [{ id: 'nozzle', actual: 22, target: null }] }))).toBe('unknown')
    expect(verdict(other({ ...cold, temps: [] }))).toBe('unknown')
    expect(verdict(other({ ...cold, tempsExpired: true }))).toBe('unknown')
    expect(verdict(other(null))).toBe('unknown')
  })
})

// A printer that is switched off must not keep the pictures still for good.
describe('a printer that is off, and other people\'s printers', () => {
  const MINUTE = 60_000
  const off = (over: Record<string, unknown> = {}, entry: Record<string, unknown> = {}) =>
    tile({ key: 'b', state: 'offline', ...over }, { cloud: { id: 'b' }, ...entry })
  /** What the service's last good read left behind once the printer stopped answering. */
  const left = (ago: number, over: Record<string, unknown> = {}) =>
    read({ reachable: false, updatedAt: NOW - 1000, lastContactAt: NOW - ago, ...over })
  const stranger = (health?: Record<string, unknown>, state = 'ready') =>
    tile({ key: 's', state }, { cloud: undefined, section: 'found', saved: [], lan: health ? { health: { status: health } } : undefined })

  it('busy or hot by any reading still counts, whatever the card says', () => {
    expect(verdict(facts({ tiles: [off()], cloud: { b: read({ state: 'printing' }) } }))).toBe('busy')
    const lan = { health: { status: read({ extruder: { target: 200 } }) } }
    expect(verdict(facts({ tiles: [tile({}, { lan })] }))).toBe('busy')
  })

  it.each(['offline', 'unreachable'])('a settled %s printer, last known idle or never known, holds nothing', state => {
    expect(verdict(facts({ tiles: [off({ state })], cloud: {} }))).toBe('idle')
    expect(verdict(facts({ tiles: [off({ state })], cloud: { b: left(2 * MINUTE) } }))).toBe('idle')
  })

  it.each([
    ['printing', { state: 'printing' }],
    ['paused', { state: 'paused' }],
    ['hot', { bed: { temperature: 60, target: 60 } }]
  ])('one last known %s holds for 30 minutes after that reading', (_, reading) => {
    expect(verdict(facts({ tiles: [off()], cloud: { b: left(29 * MINUTE, reading) } }))).toBe('unknown')
    expect(verdict(facts({ tiles: [off()], cloud: { b: left(31 * MINUTE, reading) } }))).toBe('idle')
  })

  it('what this page saw is remembered when the reading itself is gone, and a later idle one replaces it', () => {
    const seen = new Map()
    expect(verdict(facts({ seen, tiles: [off({ state: 'printing' })], cloud: {} }))).toBe('busy')
    expect(verdict(facts({ seen, tiles: [off()], cloud: {}, now: NOW + 5 * MINUTE }))).toBe('unknown')
    expect(verdict(facts({ seen, tiles: [off()], cloud: {}, now: NOW + 31 * MINUTE }))).toBe('idle')
    verdict(facts({ seen, tiles: [off({ state: 'ready' })], cloud: { b: read({ updatedAt: NOW + 6 * MINUTE }) }, now: NOW + 6 * MINUTE }))
    expect(verdict(facts({ seen, tiles: [off()], cloud: {}, now: NOW + 7 * MINUTE }))).toBe('idle')
  })

  it('the tab\'s own printer is remembered from its socket', () => {
    const seen = new Map()
    const mine = (state: string) => tile({ state }, { active: 'local' })
    verdict(facts({ seen, tiles: [mine('ready')], open: own({ print: 'printing' }) }))
    expect(verdict(facts({ seen, tiles: [tile({ state: 'offline' })], cloud: {}, now: NOW + MINUTE }))).toBe('unknown')
  })

  it.each(['connecting', 'reconnecting', 'here'])('still while a printer is %s', state => {
    expect(verdict(facts({ tiles: [off({ state })], cloud: {} }))).toBe('unknown')
  })

  it('still while the page is looking for an offline printer', () => {
    expect(verdict(facts({ looking: true, tiles: [off()], cloud: {} }))).toBe('unknown')
  })

  it('somebody else\'s printer holds only if its own fresh message says busy or hot', () => {
    expect(verdict(facts({ tiles: [stranger(read({ state: 'printing' }), 'printing')] }))).toBe('busy')
    expect(verdict(facts({ tiles: [stranger(read({ bed: { target: 60 } }))] }))).toBe('busy')
    expect(verdict(facts({ tiles: [stranger(undefined, 'printing')] }))).toBe('busy')
    expect(verdict(facts({ tiles: [stranger(read({ state: 'printing', updatedAt: NOW - 61_000 }), 'printing')] }))).toBe('idle')
    for (const state of ['ready', 'connecting', 'here', 'nearby', 'new', 'locked']) {
      expect(verdict(facts({ tiles: [stranger(undefined, state)] }))).toBe('idle')
    }
  })

  it('one idle, one offline and one stranger nearby: they play', () => {
    expect(verdict(facts({ tiles: [tile(), off(), stranger()], cloud: { a: read() } }))).toBe('idle')
  })
})
