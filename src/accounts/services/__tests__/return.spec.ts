import { describe, expect, it } from 'vitest'
import { clientIdOf, parseReturn, safeReturn } from '../return'

describe('sign-in return', () => {
  const target = '/authorize?client_id=fluidd&state=abc'

  it('accepts only /authorize?', () => {
    expect(parseReturn({ return: target })).toBe(target)
    for (const value of ['/authorize', '/account', 'https://evil.example', '//evil.example', '/authorize?client_id=fluidd\\bad', '/authorize?client_id=fluidd#x']) {
      expect(parseReturn({ return: value })).toBeNull()
    }
    expect(parseReturn({ return: [target, target] })).toBeNull()
    expect(parseReturn({ return: '/authorize?client_id=fluidd&client_id=unknown' })).toBeNull()
  })

  it('client must match client_id', () => {
    expect(clientIdOf({ client: 'fluidd', return: target })).toBe('fluidd')
    expect(clientIdOf({ client: 'other', return: target })).toBe('fluidd')
    expect(clientIdOf({ client: 'fluidd' })).toBe('fluidd')
    expect(safeReturn(target, null)).toBe('/account')
    expect(safeReturn(target, 'fluidd')).toBe(target)
  })

  it('missing return gives /account', () => {
    expect(safeReturn(parseReturn({}), 'fluidd')).toBe('/account')
  })
})
