import { expect, it } from 'vitest'
import { accountsResponse } from '../../../e2e/fakes/accounts'
import { memberState } from './member-fixture'
import { remembered } from './sign-in-fixture'

it('checks the accounts origin and only removes a choice held by this browser', () => {
  const state = memberState()
  state.known = [remembered(1), remembered(2)]
  const remove = (sameOrigin: boolean, cookie: string[]) =>
    accountsResponse(state, 'DELETE', '/v1/auth/known/choice-1', undefined, { sameOrigin, cookie })
  expect(remove(false, ['choice-1']).status).toBe(403)
  expect(remove(true, []).status).toBe(204)
  expect(remove(true, ['choice-2']).status).toBe(204)
  expect(state.known).toHaveLength(2)
  expect(remove(true, ['choice-1']).status).toBe(204)
  expect(state.known.map(row => row.handle)).toEqual(['choice-2'])
})

it('the console has no browser management routes even for a known account', () => {
  const state = memberState()
  Object.assign(state, { rememberedBrowsers: [{ id: 'one' }] })
  expect(accountsResponse(state, 'GET', '/v1/me/remembered-browsers').status).toBe(404)
  expect(accountsResponse(state, 'DELETE', '/v1/me/remembered-browsers/one').status).toBe(404)
})

it('accepts an explicit null token expiry separately from the default', () => {
  const state = memberState()
  state.tokenNow = 100
  const make = (days?: number | null) => accountsResponse(state, 'POST', '/v1/tokens', {
    name: 'Script', apps: ['cli'], permissions: ['files:read'], expires_in_days: days
  })
  expect(make(null).status).toBe(200)
  expect(make().status).toBe(200)
  expect(make(366).status).toBe(400)
  expect(state.tokens.map(token => token.expires_at)).toEqual([null, 100 + 30 * 86400])
})

it('schedules and cancels deletion on the account routes', () => {
  const state = memberState()
  const result = accountsResponse(state, 'DELETE', '/v1/me')
  expect(result.status).toBe(200)
  const dates = state.signedIn!.deletion!
  expect(dates.delete_after - dates.requested_at).toBe(14 * 86400)
  expect(JSON.parse('body' in result ? result.body : '{}')).toEqual({ ok: true, ...dates })
  expect(accountsResponse(state, 'POST', '/v1/me/deletion/cancel').status).toBe(200)
  expect(state.signedIn?.deletion).toBeNull()
  expect(accountsResponse(state, 'POST', '/v1/me/delete').status).toBe(404)
  expect(accountsResponse(state, 'DELETE', '/v1/me/delete').status).toBe(404)
})
