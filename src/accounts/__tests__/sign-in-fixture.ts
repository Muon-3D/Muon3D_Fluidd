import { mount, RouterLinkStub, type Wrapper } from '@vue/test-utils'
import { vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { AccountsFake, accountsResponse } from '../../../e2e/fakes/accounts'
import SignIn, { type KnownAccount } from '../views/SignIn.vue'

export function remembered (number: number, fields: Partial<KnownAccount> = {}): KnownAccount {
  return {
    name: 'Account ' + number,
    email: number + '•••@•••.test',
    handle: 'choice-' + number,
    initial: String(number),
    last_used: number === 1,
    last_method: 'password',
    has_password: true,
    has_passkey: false,
    avatar_url: null,
    ...fields
  }
}

export function answer (state: AccountsFake, path: string, init: RequestInit = {}) {
  const reply = accountsResponse(state, init.method || 'GET', path, init.body ? JSON.parse(String(init.body)) : undefined)
  if (!('body' in reply)) return new Response(null, { status: reply.status })
  return new Response(reply.body, {
    status: reply.status,
    headers: { 'content-type': reply.contentType || 'application/json', ...reply.headers }
  })
}

export const settle = () => new Promise(resolve => setTimeout(resolve, 0))

export async function signInPage (
  state: AccountsFake,
  query: Record<string, string> = { client: 'fluidd' },
  reply = (path: string, init?: RequestInit) => Promise.resolve(answer(state, path, init))
) {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const fetch = vi.fn(reply)
  const go = vi.fn()
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('PublicKeyCredential', class {})
  vi.stubGlobal('location', { ...window.location, assign: go })
  const page = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query }, $router: { getRoutes: () => [{ name: 'SignInFinish' }] } },
    stubs: { ArtPanel: true, RouterLink: RouterLinkStub }
  })
  await settle()
  return { page, fetch, go, button: (label: string) => button(page, label) }
}

export function button (page: Wrapper<Vue>, label: string) {
  const found = page.findAll('button').wrappers.find(b => b.text().trim() === label)
  if (!found) throw new Error('Missing button ' + label)
  return found
}
