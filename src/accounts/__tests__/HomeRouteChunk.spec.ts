/** KAN-12597: `/` when the session chunk does not load (a tab left open across a deploy). */
import { expect, it, vi } from 'vitest'
import router from '../router'

// The router's read of the session module fails as a chunk that did not load would; the module stays importable for SignIn.
vi.mock('../services/session', () => ({ home: async () => { throw new Error('chunk 404') } }))

it('goes to sign-in and keeps return and client', async () => {
  router.push('/?client=fluidd&return=%2Faccount%2Fsecurity').catch(() => {})
  await vi.waitFor(() => expect(router.currentRoute.path).toBe('/signin'), 8000)
  expect(router.currentRoute.query).toEqual({ client: 'fluidd', return: '/account/security' })
})
