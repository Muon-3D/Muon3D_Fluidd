import { describe, expect, it, vi } from 'vitest'
import { observabilityUrl, staffMenuItems, staffRole } from '../membership'

describe('staffRole fails closed', () => {
  it.each([['admin', 'admin'], ['moderator', 'moderator']])('%s is %s', (value, role) => {
    expect(staffRole({ staff_role: value as never })).toBe(role)
  })
  it.each([[undefined], [true], [false], [null], ['owner'], ['staff'], ['Admin'], ['Staff'], [1], [{ role: 'admin' }], [['admin']]])('%j is nobody', (value) => {
    expect(staffRole({ staff_role: value as never })).toBeNull()
  })
  it('no account is nobody', () => {
    expect(staffRole(null)).toBeNull()
    expect(staffRole(undefined)).toBeNull()
  })
})

describe('staffMenuItems', () => {
  it('an admin gets Admin and Fleet, Grafana and Observability hidden (the link flag is off by default)', () => expect(staffMenuItems('admin')).toEqual(['admin', 'fleet']))
  it('Observability shows for an admin only while its link flag is on', () => {
    expect(staffMenuItems('admin', 'https://example.test')).toEqual(['admin', 'fleet', 'observability'])
    expect(staffMenuItems('admin', null)).toEqual(['admin', 'fleet'])
    expect(staffMenuItems('moderator', 'https://example.test')).toEqual(['admin'])
    expect(staffMenuItems(null, 'https://example.test')).toEqual([])
  })
  it('a moderator gets Admin only', () => expect(staffMenuItems('moderator')).toEqual(['admin']))
  it('nobody gets nothing', () => expect(staffMenuItems(null)).toEqual([]))
})

describe('the Observability link flag defaults off', () => {
  it('Observability has no link', () => {
    expect(observabilityUrl()).toBeNull()
  })
  it('turns on with its flag', () => {
    vi.stubEnv('VITE_CONTROL_OBSERVABILITY_LINK', 'true')
    expect(observabilityUrl()).toBe('https://observe.muon3d.com')
    vi.unstubAllEnvs()
  })
})
