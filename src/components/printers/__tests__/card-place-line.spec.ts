import { describe, expect, it } from 'vitest'
import { placeLine, placeOf } from '../card-place-line'
import type { TileState } from '@/services/printers-page/model'

const tile = (state: TileState, extra: { location?: string | null, groupName?: string | null, detail?: string } = {}) =>
  ({ state, location: null, groupName: null, detail: '', ...extra })

describe('placeLine (frame 2.18)', () => {
  it('says a nearby printer is not on this network', () => {
    expect(placeLine(tile('nearby'), { onThisNetwork: false })).toBe('Nearby · not on this network')
  })
  it('keeps a nearby line that already says the route (KAN-2528 "Nearby · Bluetooth")', () => {
    expect(placeLine(tile('nearby', { detail: 'Nearby · Bluetooth' }), { onThisNetwork: false })).toBeNull()
    expect(placeLine(tile('nearby', { detail: 'Connected · Bluetooth' }), { onThisNetwork: false })).toBeNull()
  })
  it('says nothing for a nearby printer that is on this network', () => {
    expect(placeLine(tile('nearby'), { onThisNetwork: true })).toBeNull()
  })
  it('says where a ready printer is, from its location, never its group name', () => {
    expect(placeLine(tile('ready', { location: 'Workshop' }), { onThisNetwork: true })).toBe('Ready · at the Workshop')
    expect(placeLine(tile('ready', { groupName: 'Classroom' }), { onThisNetwork: false })).toBeNull()
    expect(placeLine(tile('ready', { location: 'Lab', groupName: 'Classroom' }), { onThisNetwork: true })).toBe('Ready · at the Lab')
  })
  it('says nothing when there is no place, or the printer is not ready', () => {
    expect(placeLine(tile('ready', { groupName: '  ' }), { onThisNetwork: true })).toBeNull()
    expect(placeLine(tile('offline', { groupName: 'Lab' }), { onThisNetwork: true })).toBeNull()
    expect(placeLine(tile('printing', { groupName: 'Lab' }), { onThisNetwork: true })).toBeNull()
    expect(placeOf(tile('ready'))).toBeNull()
  })
})

it('includes residual heat in the home detail while keeping the location', () => {
  const printer = { ...tile('ready', { location: 'Lab' }), heaterLines: ['Nozzle 75° Cooling', 'Bed 48° Off'] }
  expect(placeLine(printer, { onThisNetwork: true })).toBe('Nozzle 75° Cooling · Bed 48° Off · Ready · at the Lab')
})
