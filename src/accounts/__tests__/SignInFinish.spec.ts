import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import SignInFinish from '../views/SignInFinish.vue'
import { clearPendingSession } from '../services/session'

const ticket = 'dGlja2V0LWZpeHR1cmUtb25seS1ub3QtcmVhbA'
const session = { token: 'fixture-session', account: { email: 'tester@example.test', name: 'Tester' } }
const target = '/authorize?client_id=fluidd&state=fixture-state'
const json = (body: unknown, status = 200, type = 'application/problem+json') =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type } })
const problem = (status: number, code: string, ext: Record<string, unknown> = {}) =>
  json({ type: 'about:blank', title: code, status, code, detail: code, ...ext }, status)

type Handler = (path: string, init?: RequestInit) => Response | Promise<Response>

function mountFinish (handler: Handler, query: Record<string, string> = {}, hash = `#t=${ticket}&provider=google`) {
  window.history.replaceState({ keep: 'state' }, '', '/signin/finish' + hash)
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => handler(path, init))
  vi.stubGlobal('fetch', fetchMock)
  const go = vi.fn()
  const replace = vi.fn()
  const push = vi.fn()
  const wrapper = mount(SignInFinish as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query }, $router: { replace, push } },
    stubs: {
      ArtPanel: true,
      AuthLayout: { template: '<div><slot /></div>', methods: { fadeOutAndGo: go } }
    }
  })
  return { wrapper, fetchMock, go, replace, push }
}

const signedIn: Handler = path => {
  if (path === '/v1/auth/oauth/finish') return json(session, 200, 'application/json')
  if (path === '/v1/me') return json({ email_verified: true }, 200, 'application/json')
  if (path === '/v1/me/passkey-prompt') return json({ show: false, round: null }, 200, 'application/json')
  if (path === '/v1/handoff') return json({ code: 'fixture-handoff' }, 200, 'application/json')
  if (path === '/v1/auth/clients/fluidd') return json({ id: 'fluidd', name: 'Control', first_party: true }, 200, 'application/json')
  return problem(404, 'not_found')
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  clearPendingSession()
  window.history.replaceState(null, '', '/')
})

it('strips the ticket from the address at once and posts it once', async () => {
  const { wrapper, fetchMock, go } = mountFinish(signedIn, { return: target })
  try {
    expect(window.location.hash).toBe('')
    expect(window.location.href).not.toContain(ticket)
    expect(JSON.stringify(window.history.state)).not.toContain(ticket)
    expect(window.history.state).toEqual({ keep: 'state' })
    await vi.waitFor(() => expect(go).toHaveBeenCalledTimes(1))
    const finish = fetchMock.mock.calls.filter(([path]) => path === '/v1/auth/oauth/finish')
    expect(finish).toHaveLength(1)
    expect(JSON.parse(String(finish[0][1]?.body))).toEqual({ ticket, device: 'accounts-web' })
    expect(go.mock.calls[0][0]).toBe('/handoff?code=fixture-handoff&next=' + encodeURIComponent(target))
  } finally {
    wrapper.destroy()
  }
})

it('keeps the session out of storage and the address', async () => {
  const { wrapper, go } = mountFinish(signedIn)
  try {
    await vi.waitFor(() => expect(go).toHaveBeenCalled())
    expect(go.mock.calls[0][0]).not.toContain('fixture-session')
    expect(JSON.stringify(window.localStorage)).not.toContain('fixture-session')
    expect(JSON.stringify(window.sessionStorage)).not.toContain('fixture-session')
    expect(go.mock.calls[0][0]).toContain('next=%2Faccount')
  } finally {
    wrapper.destroy()
  }
})

it('falls back to the account page when the return is not a registered client', async () => {
  const { wrapper, go } = mountFinish(path => path.startsWith('/v1/auth/clients/') ? problem(404, 'not_found') : signedIn(path), { return: target })
  try {
    await vi.waitFor(() => expect(go).toHaveBeenCalled())
    expect(go.mock.calls[0][0]).toContain('next=%2Faccount')
  } finally {
    wrapper.destroy()
  }
})

it('shows the heading while waiting and sends a bad ticket to sign-in without a request', async () => {
  const { wrapper, fetchMock, replace } = mountFinish(signedIn, { return: target }, '#t=short')
  try {
    expect(window.location.hash).toBe('')
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith({ path: '/signin', query: { error: 'provider_failed', return: target } })
  } finally {
    wrapper.destroy()
  }
})

it('a missing fragment is a failed sign-in and never posts', async () => {
  const { wrapper, fetchMock, replace } = mountFinish(signedIn, {}, '')
  try {
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(replace.mock.calls[0][0].query.error).toBe('provider_failed')
  } finally {
    wrapper.destroy()
  }
})

it.each([401, 400])('an expired, used or foreign ticket (%i) goes to sign-in with provider_failed', async status => {
  const { wrapper, replace } = mountFinish(path => path === '/v1/auth/oauth/finish' ? problem(status, 'ticket_invalid') : signedIn(path), { return: target })
  try {
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    expect(replace).toHaveBeenCalledWith({ path: '/signin', query: { error: 'provider_failed', provider: 'google', return: target } })
  } finally {
    wrapper.destroy()
  }
})

it('drops an unsafe return instead of forwarding it', async () => {
  const { wrapper, replace } = mountFinish(() => problem(401, 'ticket_invalid'), { return: 'https://evil.example/authorize?client_id=fluidd' })
  try {
    await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1))
    expect(replace.mock.calls[0][0].query).toEqual({ error: 'provider_failed', provider: 'google' })
  } finally {
    wrapper.destroy()
  }
})

it('shows the code step when two-step is on and returns to sign-in on a timeout', async () => {
  const { wrapper, replace } = mountFinish(path => path === '/v1/auth/oauth/finish'
    ? problem(403, 'mfa_required', { mfa_required: true, mfa_token: 'fixture-mfa', masked_email: 't•••@example.test' })
    : signedIn(path))
  try {
    await vi.waitFor(() => expect(wrapper.find('h1').text()).toBe('Enter your authenticator code'))
    expect(wrapper.text()).toContain('t•••@example.test')
    expect(wrapper.text()).not.toContain('Signing you in')
    expect(replace).not.toHaveBeenCalled()
  } finally {
    wrapper.destroy()
  }
})

it('offers Try again and another way after 10 seconds, and a retry re-posts', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  let release!: () => void
  let calls = 0
  const { wrapper, fetchMock, go } = mountFinish(path => {
    if (path !== '/v1/auth/oauth/finish') return signedIn(path)
    if (++calls === 1) return new Promise<Response>(resolve => { release = () => resolve(problem(503, 'unavailable')) })
    return signedIn(path)
  })
  try {
    expect(wrapper.find('h1').text()).toBe('Signing you in…')
    expect(wrapper.find('[role="alert"], [role="status"]').exists()).toBe(false)
    expect(wrapper.findAll('button')).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(10_000)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="status"]').text()).toContain('taking longer than usual')
    expect(wrapper.findAll('button').wrappers.map(b => b.text())).toEqual(['Sign in another way'])
    release()
    await vi.advanceTimersByTimeAsync(0)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain('Something went wrong on our side')
    await wrapper.findAll('button').wrappers.find(b => b.text() === 'Try again')!.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await vi.waitFor(() => expect(go).toHaveBeenCalled())
    const posts = fetchMock.mock.calls.filter(([path]) => path === '/v1/auth/oauth/finish')
    expect(posts).toHaveLength(2)
    expect(JSON.parse(String(posts[1][1]?.body)).ticket).toBe(ticket)
  } finally {
    wrapper.destroy()
  }
})

it('while the first call is still in flight there is no Try again, and a late success wins even though the ticket works once', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  let release!: () => void
  const used = new Set<string>()
  const { wrapper, fetchMock, go, replace } = mountFinish(async (path, init) => {
    if (path !== '/v1/auth/oauth/finish') return signedIn(path)
    const spent = JSON.parse(String(init?.body)).ticket as string
    if (used.has(spent)) return problem(401, 'ticket_invalid')
    used.add(spent)
    await new Promise<void>(resolve => { release = resolve })
    return signedIn(path)
  })
  try {
    await vi.advanceTimersByTimeAsync(10_000)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="status"]').text()).toContain('Still waiting')
    expect(wrapper.findAll('button').wrappers.map(b => b.text())).toEqual(['Sign in another way'])
    release()
    await vi.advanceTimersByTimeAsync(0)
    await vi.waitFor(() => expect(go).toHaveBeenCalled())
    expect(fetchMock.mock.calls.filter(([path]) => path === '/v1/auth/oauth/finish')).toHaveLength(1)
    expect(replace).not.toHaveBeenCalled()
  } finally {
    wrapper.destroy()
  }
})

it('Sign in another way keeps the safe return', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { wrapper, replace } = mountFinish(() => new Promise<Response>(() => {}), { return: target })
  try {
    await vi.advanceTimersByTimeAsync(10_000)
    await wrapper.vm.$nextTick()
    await wrapper.findAll('button').wrappers.find(b => b.text() === 'Sign in another way')!.trigger('click')
    expect(replace).toHaveBeenCalledWith({ path: '/signin', query: { return: target } })
  } finally {
    wrapper.destroy()
  }
})

it('uses only the current provider result after a previous page left a pending sign-in', async () => {
  const { keepPendingSession } = await import('../services/session')
  keepPendingSession(session, 'password')
  const { wrapper, fetchMock, replace } = mountFinish(() => problem(401, 'ticket_invalid'))
  try {
    await vi.waitFor(() => expect(replace).toHaveBeenCalledOnce())
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/v1/auth/oauth/finish'])
  } finally { wrapper.destroy() }
})

it('retries handoff after a provider code without requesting a second ticket or code', async () => {
  let tries = 0
  const { wrapper, fetchMock, go } = mountFinish(path => {
    if (path === '/v1/auth/oauth/finish') return problem(403, 'mfa_required', { mfa_required: true, mfa_token: '•' })
    if (path === '/v1/auth/mfa') return json(session, 200, 'application/json')
    if (path === '/v1/handoff' && !tries++) return problem(503, 'fixture_detail', { request_id: 'internal' })
    return signedIn(path)
  })
  try {
    await vi.waitFor(() => expect(wrapper.find('.code-boxes').exists()).toBe(true))
    await wrapper.get('.code-boxes input').setValue('012345')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Try again'))
    expect(wrapper.text()).not.toMatch(/fixture_detail|internal/)
    await wrapper.findAll('button').wrappers.find(b => b.text() === 'Try again')!.trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledOnce())
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/v1/auth/oauth/finish', '/v1/auth/mfa', '/v1/me', '/v1/handoff', '/v1/handoff'])
  } finally { wrapper.destroy() }
})

it('returns to sign-in after an expired provider handoff', async () => {
  const { wrapper, replace } = mountFinish(path => path === '/v1/handoff' ? problem(401, 'invalid_token') : signedIn(path), { return: target })
  try {
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith({ path: '/signin', query: { error: 'handoff_expired', return: target } }))
  } finally { wrapper.destroy() }
})
