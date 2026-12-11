import { expect, test } from 'vitest'
import { AccountsFake, accountsResponse } from '../accounts'

const legacyRoutes = [
  'sign-up',
  'sign-in',
  'mfa',
  'passkey/options',
  'passkey',
  'magic-link/redeem',
  'password/forgot',
  'social'
]

test('legacy routes never answer application/problem+json', () => {
  expect(AccountsFake.legacyRoutes).toEqual(legacyRoutes)

  for (const route of legacyRoutes) {
    const path = `/v1/auth/${route}`
    const response = accountsResponse(new AccountsFake(), 'POST', path)

    // Passkey options start a discoverable-credential ceremony and need no body, as on the console.
    if (route === 'passkey/options') {
      expect(response.status, path).toBe(200)
      expect(JSON.parse(response.body), path).toMatchObject({ ceremony_id: expect.any(String) })
      continue
    }
    expect(response.status, path).toBeGreaterThanOrEqual(400)
    expect(response.contentType, path).toBe('application/json')
    expect(JSON.parse(response.body), path).toEqual({ error: expect.any(String) })
  }
})

test('legacy 429 has only the Retry-After header', () => {
  const state = new AccountsFake()

  for (const route of legacyRoutes) {
    const path = `/v1/auth/${route}`
    state.limits[`POST ${path}`] = { remaining: 0, retry_after_s: 17 }
    const response = accountsResponse(state, 'POST', path)

    expect(response.status, path).toBe(429)
    expect(response.contentType, path).toBe('application/json')
    expect(response.headers, path).toEqual({ 'Retry-After': '17' })
    expect(JSON.parse(response.body), path).toEqual({ error: expect.any(String) })
  }
})
