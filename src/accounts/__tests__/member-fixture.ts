import { mount, RouterLinkStub, type Wrapper } from '@vue/test-utils'
import { afterEach, vi } from 'vitest'
import type Vue from 'vue'
import { defineComponent, h, type ComponentOptions } from 'vue'
import { AccountsFake } from '../../../e2e/fakes/accounts'
import { settled } from '../../../tests/unit/settled'
import { toastState } from '../ui/toast'
import { provideAccountPage, type AccountPageState } from '../views/account/page-state'
import { answer } from './sign-in-fixture'

export function memberState () {
  const state = new AccountsFake()
  state.signedIn = {
    name: 'Account A',
    email: '•••@•••',
    verified: true,
    twoStep: true,
    password: '•'.repeat(12),
    passkeys: [{ id: 'key', name: 'Device A', created_at: 1234 }]
  }
  state.accounts = [state.signedIn]
  return state
}

const wrappers: Wrapper<Vue>[] = []
afterEach(() => {
  for (const w of wrappers.splice(0)) w.destroy()
  toastState.items = []
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

export function problem (status: number, code: string, extra = {}) {
  return new Response(JSON.stringify({ status, code, title: code, ...extra }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' }
  })
}

// Use the same account data and real reauthentication and refresh paths as the host.
export async function memberPage (
  Page: unknown,
  state = memberState(),
  intercept?: (path: string, init: RequestInit) => Response | undefined
) {
  localStorage.setItem('muon.accounts.token', '•')
  const fetch = vi.fn(async (path: string, init: RequestInit) => intercept?.(path, init) ?? answer(state, path, init))
  vi.stubGlobal('fetch', fetch)
  let context!: AccountPageState
  const Host = defineComponent({
    setup () {
      context = provideAccountPage()
      context.refreshMe()
      context.refreshPrinters()
      return () => context.me.value && context.printersLoaded.value ? h(Page as ComponentOptions<Vue>) : h('div')
    }
  })
  const page = mount(Host as unknown as ComponentOptions<Vue>, {
    stubs: { RouterLink: RouterLinkStub }
  })
  wrappers.push(page)
  await settled(fetch)
  const calls = (url: string) => fetch.mock.calls.filter(([path]) => path === url).map(([, init]) => init)
  return { page, state, context, fetch, calls, settle: () => settled(fetch) }
}
