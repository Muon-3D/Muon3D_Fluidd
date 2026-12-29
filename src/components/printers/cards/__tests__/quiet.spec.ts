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
  ({ listed: true, stop: false, tiles: [tile()], cloud: { a: read() }, open: closed, now: NOW, ...over })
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
    ['a printer is offline', { tiles: [tile({ state: 'offline' })] }],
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
    expect(verdict(facts({ tiles: [tile(), tile({ key: 'b', state: 'offline' })] }))).toBe('unknown')
    expect(verdict(facts({ tiles: [tile({ state: 'offline' }), tile({ state: 'printing' })] }))).toBe('busy')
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
