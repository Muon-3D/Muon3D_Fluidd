import { describe, expect, it } from 'vitest'
import { placeLine, placeOf } from '../card-place-line'
import type { TileState } from '@/services/printers-page/model'

const tile = (state: TileState, extra: { location?: string | null, groupName?: string | null } = {}) =>
  ({ state, location: null, groupName: null, ...extra })

describe('placeLine (frame 2.18)', () => {
  it('says a nearby printer is not on this network', () => {
    expect(placeLine(tile('nearby'), { onThisNetwork: false })).toBe('Nearby · not on this network')
  })
  it('says nothing for a nearby printer that is on this network', () => {
    expect(placeLine(tile('nearby'), { onThisNetwork: true })).toBeNull()
  })
  it('says where a ready printer is, from its location or its group', () => {
    expect(placeLine(tile('ready', { location: 'Workshop' }), { onThisNetwork: true })).toBe('Ready · at the Workshop')
    expect(placeLine(tile('ready', { groupName: 'Classroom' }), { onThisNetwork: false })).toBe('Ready · at the Classroom')
    expect(placeLine(tile('ready', { location: 'Lab', groupName: 'Classroom' }), { onThisNetwork: true })).toBe('Ready · at the Lab')
  })
  it('says nothing when there is no place, or the printer is not ready', () => {
    expect(placeLine(tile('ready', { groupName: '  ' }), { onThisNetwork: true })).toBeNull()
    expect(placeLine(tile('offline', { groupName: 'Lab' }), { onThisNetwork: true })).toBeNull()
    expect(placeLine(tile('printing', { groupName: 'Lab' }), { onThisNetwork: true })).toBeNull()
    expect(placeOf(tile('ready'))).toBeNull()
  })
})
