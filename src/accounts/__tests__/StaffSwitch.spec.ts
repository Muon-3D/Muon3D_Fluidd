import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import App from '../App.vue'
import router from '../router'
import { remembered } from './sign-in-fixture'

const target = '/authorize?client_id=fleet&state=step%2Fone'

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

it.each([
  [target, target],
  ['/authorize?client_id=admin', undefined],
  ['/account', undefined]
])('keeps only the matching sign-in on Switch account from %s', async (requested, expected) => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path.startsWith('/v1/auth/confirm-context?')) {
      return Response.json({
        client: { id: 'fleet', label: 'Fleet' },
        account: { display_name: 'Account A', email: '•••@•••', initial: 'A' },
        staff: false
      })
    }
    if (path.startsWith('/v1/auth/clients/')) return Response.json({ id: 'fleet', name: 'Fleet' })
    return Response.json({ accounts: [remembered(1)], providers: [] })
  }))
  await router.push({ path: '/confirm', query: { client: 'fleet', return: requested } })
  const app = mount(App as unknown as ComponentOptions<Vue>, { router, stubs: ['ArtPanel'] })
  try {
    await vi.waitFor(() => expect(app.find('.staff-switch').exists()).toBe(true))
    expect(router.currentRoute.fullPath).toBe('/staff-only?from=fleet')
    await app.get('.staff-switch').trigger('click')
    await vi.waitFor(() => expect(app.find('.known-choice').exists()).toBe(true))
    expect(router.currentRoute.path).toBe('/signin')
    expect(router.currentRoute.query).toEqual({ client: 'fleet', other: '1', switch: '1', ...(expected ? { return: expected } : {}) })
    expect(app.text()).not.toContain('Create account')
    expect(app.text()).not.toContain('step%2Fone')
  } finally { app.destroy() }
})
