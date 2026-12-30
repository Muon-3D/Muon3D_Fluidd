import { mount, RouterLinkStub, type Wrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import SignIn, { signInHooks, type KnownAccount } from '../views/SignIn.vue'
import { leaveDoneNotice } from '../services/notices'

// The lazy OAuth chunk is gone (a tab left open across a deploy): the sign-in page must still drop the old tokens.
vi.mock('../services/oauth', () => { throw new Error('chunk 404') })

const remembered: KnownAccount[] = [{
  handle: 'fixture-handle',
  name: 'Test Person',
  email: 'tester@example.test',
  avatar_url: null,
  initial: 'T',
  last_method: 'password',
  has_passkey: false,
  has_password: true,
  last_used: true
}]

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each([100, 801])('offers remembered accounts only within the cutoff (%i ms)', async delay => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  let releaseKnown!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { releaseKnown = resolve })
  vi.stubGlobal('fetch', vi.fn((path: string) => path === '/v1/auth/known'
    ? pending
    : Promise.resolve(new Response(JSON.stringify({ providers: [] })))
  ))
  const known = vi.fn()
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { getRoutes: () => [] } },
    provide: { [signInHooks as symbol]: { known } },
    stubs: ['ArtPanel', 'router-link']
  })
  const email = () => wrapper.find<HTMLInputElement>('input[type="email"]')
  try {
    expect(email().exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(delay)
    if (delay > 800) {
      expect(email().exists()).toBe(true)
      await email().setValue('typed@example.test')
      expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeUndefined()
    }

    releaseKnown(new Response(JSON.stringify({ accounts: remembered })))
    await vi.advanceTimersByTimeAsync(0)
    if (delay > 800) {
      expect(known).not.toHaveBeenCalled()
      expect(email().element.value).toBe('typed@example.test')
    } else {
      expect(known).toHaveBeenCalledTimes(1)
      expect(known).toHaveBeenCalledWith(remembered)
    }
  } finally {
    wrapper.destroy()
  }
})

it.each([
  { query: '&prompt=login', offersRestart: true },
  { query: '&max_age=0', offersRestart: true },
  { query: '', offersRestart: false }
])('shows the expired sign-in action for restart query "$query"', async ({ query, offersRestart }) => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const restartUrl = '/authorize?client_id=fluidd&state=fixture' + query
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (path === '/v1/auth/sign-in') {
      return new Response(JSON.stringify({
        error: 'that sign-in has expired; sign in again',
        restart_url: restartUrl
      }), { status: 401 })
    }
    return new Response(JSON.stringify({ accounts: [], providers: [] }))
  }))
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { getRoutes: () => [] } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    await vi.waitFor(() => expect(wrapper.find('#accounts-signin-email').exists()).toBe(true))
    await wrapper.find('#accounts-signin-email').setValue('tester@example.test')
    await wrapper.find('form').trigger('submit')
    await wrapper.find('#accounts-signin-password').setValue('fixture-password')
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    const alert = wrapper.find('[role="alert"]')
    expect(alert.text()).toContain('That sign-in has expired.')
    if (offersRestart) {
      const link = alert.find('a')
      expect(link.text()).toBe('Sign in again')
      expect(link.attributes('href')).toBe(restartUrl)
    } else {
      expect(alert.text()).toContain('Return to the app and start sign-in again.')
      expect(alert.find('a').exists()).toBe(false)
    }
  } finally {
    wrapper.destroy()
  }
})

it('Back from ?reset=1 forgot returns to choose and no Layer text is rendered', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ accounts: [], providers: [] }))))
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: { reset: '1' } }, $router: { getRoutes: () => [] } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    expect(wrapper.find('h1').text()).toBe('Reset your password')
    expect(wrapper.text()).not.toMatch(/layer/i)
    const back = wrapper.findAll('button').wrappers.find(button => button.text().trim() === 'Back')
    expect(back).toBeDefined()
    await back!.trigger('click')
    expect(wrapper.find('h1').text()).toBe('Sign in')
    expect(wrapper.text()).not.toMatch(/layer/i)
    expect(wrapper.findAll('button').wrappers.find(button => button.text().trim() === 'Back')).toBeUndefined()
  } finally {
    wrapper.destroy()
  }
})

it('after a reset request it says link and code, and offers the code screen', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, accounts: [], providers: [] }))))
  const push = vi.fn()
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: { reset: '1' } }, $router: { getRoutes: () => [], push } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    expect(wrapper.text()).toContain("We'll email you a link and a 6-digit code.")
    await wrapper.find('#accounts-reset-email').setValue('me@example.test')
    await wrapper.find('form').trigger('submit')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(wrapper.text()).toContain("we've sent a link and a code")
    const enter = wrapper.findAll('button').wrappers.find(button => button.text().trim() === 'Enter the code instead')
    expect(enter).toBeDefined()
    await enter!.trigger('click')
    expect(push).toHaveBeenCalledWith({ path: '/reset-password' })
  } finally {
    wrapper.destroy()
  }
})

it('with the finish route registered, only providers the console enables are clickable', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const entry = (id: string, enabled: boolean) => ({ id, enabled, flow: 'redirect', ...(enabled ? {} : { state: 'coming_soon' }) })
  vi.stubGlobal('fetch', vi.fn(async (path: string) => new Response(JSON.stringify(path === '/v1/auth/providers'
    ? { providers: [entry('google', true), entry('apple', false), entry('github', false), entry('microsoft', false)] }
    : { accounts: [] }))))
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { getRoutes: () => [{ name: 'SignInFinish' }] } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Continue with Google"]').element.tagName).toBe('BUTTON'))
    for (const name of ['Apple', 'GitHub', 'Microsoft']) {
      const box = wrapper.find(`[aria-label="Continue with ${name}"]`)
      expect(box.element.tagName).toBe('SPAN')
      expect(box.attributes('aria-disabled')).toBe('true')
    }
  } finally {
    wrapper.destroy()
  }
})

it.each([
  ['says the password changed when sign-in is reached from the reset', true, {}],
  ['a link from somebody else cannot make sign-in say that the password changed', false, { reset: 'done', done: 'password' }]
])('%s', async (_name, left, query) => {
  if (left) leaveDoneNotice('Password changed. Sign in with your new password.')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ accounts: [], providers: [] }))))
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query }, $router: { getRoutes: () => [] } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.text().includes('Password changed. Sign in with your new password.')).toBe(left)
  } finally {
    wrapper.destroy()
  }
})

it('without the SignInFinish route every provider tile is unavailable, even ones the console enables', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async (path: string) => new Response(JSON.stringify(path === '/v1/auth/providers'
    ? { providers: ['google', 'apple', 'github', 'microsoft'].map(id => ({ id, enabled: true, flow: 'redirect' })) }
    : { accounts: [] }))))
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { getRoutes: () => [{ name: 'SignIn' }] } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    await vi.waitFor(() => expect(wrapper.find('#accounts-signin-email').exists()).toBe(true))
    await new Promise(resolve => setTimeout(resolve, 20))
    for (const name of ['Google', 'Apple', 'GitHub', 'Microsoft']) {
      const box = wrapper.find(`[aria-label="Continue with ${name}"]`)
      expect(box.element.tagName).toBe('SPAN')
      expect(box.attributes('aria-disabled')).toBe('true')
    }
  } finally {
    wrapper.destroy()
  }
})

it('drops the account tokens on setup, synchronously, even when the OAuth chunk will not load', () => {
  localStorage.setItem('muon.accounts.token', 'account-a')
  localStorage.setItem('muon.accounts.refresh', 'refresh-a')
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ providers: [] })))))
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { getRoutes: () => [] } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(localStorage.getItem('muon.accounts.refresh')).toBeNull()
  } finally {
    wrapper.destroy()
  }
})

it('"Other ways to sign in" for staff: the site by name, the way back to the passkey, no new accounts (KAN-13151)', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('PublicKeyCredential', function () { /* the browser knows passkeys */ })
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path.startsWith('/v1/auth/clients/')
    ? new Response(JSON.stringify({ status: 404, code: 'not_found' }), { status: 404, headers: { 'Content-Type': 'application/problem+json' } })
    : new Response(JSON.stringify({ accounts: [], providers: [] }))))
  const query = { client: 'fleet', return: '/authorize?client_id=fleet&state=test', other: '1' }
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query }, $router: { getRoutes: () => [] } },
    stubs: { ArtPanel: true, RouterLink: RouterLinkStub }
  })
  try {
    await vi.waitFor(() => expect(wrapper.find('#accounts-signin-email').exists()).toBe(true))
    expect(wrapper.find('h1').text()).toBe('Sign in to Fleet')
    expect(wrapper.text()).toContain('Then you confirm with your passkey.')
    expect(wrapper.text()).not.toMatch(/Create (?:an )?account|Sign in with a passkey/)
    await vi.waitFor(() => expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({
      path: '/confirm', query: { client: 'fleet', return: query.return }
    }))
  } finally {
    wrapper.destroy()
  }
})

describe('the request for the passkey (KAN-13151)', () => {
  /** Opens the page, presses its "Sign in with a passkey", and returns what the console was asked. */
  async function press (query: Record<string, string>, reach: (wrapper: Wrapper<Vue>) => Promise<void> = async () => {}) {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.stubGlobal('PublicKeyCredential', function () { /* the browser knows passkeys */ })
    const fetch = vi.fn(async (...[path]: [string, RequestInit?]) => path === '/v1/auth/magic-link'
      ? new Response(JSON.stringify({ status: 429, code: 'rate_limited' }), { status: 429, headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '60' } })
      : new Response(JSON.stringify({ accounts: [], providers: [] }), { status: path === '/v1/auth/passkey/options' ? 503 : 200 }))
    vi.stubGlobal('fetch', fetch)
    const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
      mocks: { $route: { query }, $router: { getRoutes: () => [] } },
      stubs: ['ArtPanel', 'router-link']
    })
    const button = (name: string) => wrapper.findAll('button').wrappers.find(one => one.text().trim() === name)!
    try {
      await vi.waitFor(() => expect(wrapper.find('#accounts-signin-email').exists()).toBe(true))
      await reach(wrapper)
      await vi.waitFor(() => expect(button('Sign in with a passkey')).toBeDefined())
      await button('Sign in with a passkey').trigger('click')
      await vi.waitFor(() => expect(fetch.mock.calls.some(([path]) => path === '/v1/auth/passkey/options')).toBe(true))
      return fetch.mock.calls.find(([path]) => path === '/v1/auth/passkey/options')![1]!
    } finally {
      wrapper.destroy()
    }
  }

  // With a staff site the first screen leaves the passkey to the staff page; this one still offers it.
  async function tooManyLinks (wrapper: Wrapper<Vue>) {
    await wrapper.find('#accounts-signin-email').setValue('tester@example.test')
    await wrapper.find('form').trigger('submit')
    await wrapper.findAll('button').wrappers.find(one => one.text().trim() === 'Email me a sign-in link instead')!.trigger('click')
  }

  it.each(['admin', 'fleet', 'observe'])('uses ordinary options on the way to %s', async client => {
    const { body } = await press({ client, other: '1' }, tooManyLinks)
    expect(body).toBeUndefined()
  })

  it.each([
    [{}],
    [{ client: 'slicer', return: '/authorize?client_id=slicer&state=test' }],
    [{ return: '/account/security' }]
  ])('says nothing in an ordinary sign-in: %o', async query => {
    expect((await press(query)).body).toBeUndefined()
    expect((await press(query, tooManyLinks)).body).toBeUndefined()
  })
})

it('carries a checked return through a reset by route params only', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'fluidd', accounts: [], providers: [] })))
  const push = vi.fn()
  const target = '/authorize?client_id=fluidd'
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: { reset: '1', return: target } }, $router: { getRoutes: () => [], push } },
    stubs: ['ArtPanel', 'router-link']
  })
  try {
    await wrapper.get('#accounts-reset-email').setValue(remembered[0].email)
    await wrapper.get('form').trigger('submit')
    await new Promise(resolve => setTimeout(resolve, 0))
    await wrapper.findAll('button').wrappers.find(b => b.text() === 'Enter the code instead')!.trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'ResetPassword', params: { continueTo: target } })
  } finally { wrapper.destroy() }
})

it('explains how to link a provider without stating who has an account', async () => {
  const { queryNotice } = await import('../services/notices')
  const text = queryNotice('link_required', 'google')?.text
  expect(text).toContain('Sign in')
  expect(text).toContain('link Google')
  expect(text).not.toMatch(/already|that email/)
})
