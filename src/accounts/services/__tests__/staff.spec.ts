import { expect, it } from 'vitest'
import { staffSignIn } from '../return'

const target = '/authorize?client_id=fleet&state=test'

it.each([
  [{ client: 'fleet', return: target }, { client: 'fleet', return: target }],
  [{ return: target }, { client: 'fleet', return: target }],
  [{ client: 'admin' }, { client: 'admin' }],
  [{ client: 'observe', return: 'https://evil.example/' }, { client: 'observe' }]
])('a sign-in for a staff site goes to the staff page: %o', (query, expected) => {
  expect(staffSignIn(query)).toEqual(expected)
})

it.each([
  [{}],
  [{ client: 'slicer' }],
  [{ client: 'constructor' }],
  [{ client: 'slicer', return: '/authorize?client_id=slicer&state=test' }],
  [{ return: '/account/security' }],
  [{ client: 'fleet', return: target, other: '1' }],
  [{ client: 'fleet', return: target, error: 'access_denied', provider: 'google' }],
  [{ client: 'fleet', reset: '1' }],
  [{ client: 'fleet', verify: '1' }]
])('everybody and everything else stays on the ordinary page: %o', query => {
  expect(staffSignIn(query)).toBeNull()
})
