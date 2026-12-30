/** KAN-12597: a `/signin?return=/account...` link with no `client` must finish: there is no client to look up. */
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import SignIn from '../views/SignIn.vue'

afterEach(() => { vi.unstubAllGlobals() })

it('hands off after a password sign-in', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const fetched = vi.fn(async (path: string) => {
    const body = path === '/v1/auth/sign-in'
      ? { token: 't', account: { email: 'tester@example.test', name: 'T' } }
      : path === '/v1/me'
        ? { email_verified: true }
        : path === '/v1/me/passkey-prompt'
          ? { show: false, round: null }
          : path === '/v1/handoff' ? { code: 'c' } : { accounts: [], providers: [] }
    return new Response(JSON.stringify(body))
  })
  vi.stubGlobal('fetch', fetched)
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: { return: '/account/security' } }, $router: { getRoutes: () => [] } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    await vi.waitFor(() => expect(wrapper.find('#accounts-signin-email').exists()).toBe(true))
    await wrapper.find('#accounts-signin-email').setValue('tester@example.test')
    await wrapper.find('form').trigger('submit')
    await wrapper.find('#accounts-signin-password').setValue('fixture-password')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(fetched.mock.calls.map(call => call[0])).toContain('/v1/handoff'), 5000)
  } finally {
    wrapper.destroy()
  }
})

it.each(['fluidd', 'library', 'design', 'muon3d-app'])('rechecks the registered client after resetting for %s', async client => {
  const { AccountsFake } = await import('../../../e2e/fakes/accounts')
  const { signInPage, answer } = await import('./sign-in-fixture')
  const state = new AccountsFake()
  const continueTo = '/authorize?client_id=' + client
  const { page, fetch } = await signInPage(state, {}, async (path, init) =>
    path.startsWith('/v1/auth/clients/') ? Response.json({ id: client, name: client, first_party: true }) : answer(state, path, init), { continueTo })
  try {
    expect(fetch.mock.calls.map(([path]) => path)).toContain('/v1/auth/clients/' + client)
    expect(page.findComponent({ name: 'ProviderGrid' }).props('returnTo')).toBe(continueTo)
  } finally { page.destroy() }
})
