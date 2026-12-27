import { describe, expect, it } from 'vitest'
import { clientIdOf, isStepUp, parseReturn, safeReturn } from '../return'

describe('sign-in return', () => {
  const target = '/authorize?client_id=fluidd&state=abc'

  it('accepts only /authorize? and same-origin /account pages', () => {
    expect(parseReturn({ return: target })).toBe(target)
    for (const value of ['/account', '/account/security', '/account/printers?view=list', '/account/privacy#delete', '/account#top']) {
      expect(parseReturn({ return: value })).toBe(value)
    }
    for (const value of ['/authorize', 'https://evil.example/account', 'https://evil.example', '//evil.example/account', '/other', '/account-evil', '/account\\evil', '/account/../sign-in', '/authorize?client_id=fluidd\\bad', '/authorize?client_id=fluidd#x']) {
      expect(parseReturn({ return: value })).toBeNull()
    }
    expect(parseReturn({ return: [target, target] })).toBeNull()
    expect(parseReturn({ return: '/authorize?client_id=fluidd&client_id=unknown' })).toBeNull()
  })

  it('an /account return survives safeReturn with no registered client, an external one does not', () => {
    expect(safeReturn(parseReturn({ return: '/account/security' }), null)).toBe('/account/security')
    expect(safeReturn(parseReturn({ return: 'https://evil.example/account' }), 'fluidd')).toBe('/account')
    expect(clientIdOf({ client: 'accounts', return: '/account/security' })).toBe('accounts')
  })

  it('client must match client_id', () => {
    expect(clientIdOf({ client: 'fluidd', return: target })).toBe('fluidd')
    expect(clientIdOf({ client: 'other', return: target })).toBe('fluidd')
    expect(clientIdOf({ client: 'fluidd' })).toBe('fluidd')
    expect(safeReturn(target, null)).toBe('/account')
    expect(safeReturn(target, 'fluidd')).toBe(target)
  })

  it('skips optional enrollment during fresh authentication', () => {
    expect(isStepUp({ return: target })).toBe(false)
    expect(isStepUp({ flow: 'test' })).toBe(true)
    expect(isStepUp({ prompt: 'login' })).toBe(true)
    expect(isStepUp({ max_age: '0' })).toBe(true)
    expect(isStepUp({ prompt: 'consent' })).toBe(false)
    expect(isStepUp({ return: target + '&max_age=0' })).toBe(true)
    expect(isStepUp({ return: target + '&prompt=consent+login' })).toBe(true)
  })

  it('missing return gives /account', () => {
    expect(safeReturn(parseReturn({}), 'fluidd')).toBe('/account')
  })
})
