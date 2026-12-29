import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { clearPendingSession, getPendingSession, keepPendingSession } from '../services/session'
import { getSignupDraft, setSignupDraft, takeVerifyNotice } from '../services/signup'
import SignUp from '../views/SignUp.vue'

interface Call { path: string, method?: string, body?: Record<string, unknown>, auth?: string }
let calls: Call[]
let respond: (call: Call) => Response

function ok (body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  calls = []
  respond = ({ path }) => path === '/v1/auth/providers' ? ok({ providers: [] }) : ok({}, 404)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit = {}) => {
    const call: Call = {
      path,
      method: init.method,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
      auth: (init.headers as Record<string, string> | undefined)?.Authorization
    }
    calls.push(call)
    return respond(call)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  clearPendingSession()
  setSignupDraft(null)
  window.history.replaceState(null, '', '/')
})

function mountSignUp (query: Record<string, string> = {}) {
  const push = vi.fn().mockResolvedValue(undefined)
  const replace = vi.fn()
  const wrapper = mount(SignUp as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query }, $router: { getRoutes: () => [], push, replace } },
    stubs: ['ArtPanel', 'router-link', 'ProviderGrid']
  })
  return { wrapper, push, replace }
}

async function fill (wrapper: ReturnType<typeof mountSignUp>['wrapper'], values: { name?: string, email?: string, password?: string, agree?: boolean }) {
  if (values.name !== undefined) await wrapper.find('#accounts-signup-name').setValue(values.name)
  if (values.email !== undefined) await wrapper.find('#accounts-signup-email').setValue(values.email)
  if (values.password !== undefined) await wrapper.find('#accounts-signup-password').setValue(values.password)
  if (values.agree) await wrapper.find('input[type="checkbox"]').setChecked(true)
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

it('uses the standard sign-in spacing and offers one route back to sign-in after the form', () => {
  const { wrapper } = mountSignUp({ client: 'fluidd' })
  try {
    expect(wrapper.get('h1').text()).toBe('Create an account')
    expect(document.title).toBe('Create an account · MUON3D')
    expect(wrapper.find('.auth-form--dense').exists()).toBe(false)
    expect(wrapper.get('form + p').text().replace(/\s+/g, ' ')).toBe('Already have an account? Sign in instead')
    expect(wrapper.findAll('form + p router-link-stub').length).toBe(1)
    expect(wrapper.findAll('.strength__bars span').length).toBe(4)
  } finally { wrapper.destroy() }
})

it('shows the spec error for every empty field and sends nothing', async () => {
  const { wrapper } = mountSignUp()
  await wrapper.find('form').trigger('submit')
  const text = wrapper.text()
  expect(text).toContain('Enter your name.')
  expect(text).toContain('Enter an email address like you@example.com.')
  expect(text).toContain('Use at least 8 characters.')
  expect(text).toContain('Tick the box to agree to the Terms and the Privacy notice.')
  expect(calls.find(call => call.path === '/v1/auth/sign-up')).toBeUndefined()
  wrapper.destroy()
})

it('signs up, keeps the session in memory and goes to verify with the same query', async () => {
  respond = call => {
    if (call.path === '/v1/auth/sign-up') return ok({ token: 'tok', account: { name: 'Jack E', email: 'jack@example.com' } })
    return call.path === '/v1/auth/providers' ? ok({ providers: [] }) : ok({}, 404)
  }
  const { wrapper, push } = mountSignUp({ client: 'fluidd' })
  await fill(wrapper, { name: ' Jack E ', email: ' jack@example.com ', password: 'a long enough one', agree: true })
  await wrapper.find('form').trigger('submit')
  await flush()
  const request = calls.find(call => call.path === '/v1/auth/sign-up')!
  expect(request.body).toEqual({ email: 'jack@example.com', password: 'a long enough one', name: 'Jack E', device: 'accounts-web' })
  expect(getPendingSession()?.token).toBe('tok')
  expect(push).toHaveBeenCalledWith({ path: '/signup/verify', query: { client: 'fluidd' } })
  expect(getSignupDraft()).toMatchObject({ name: 'Jack E', email: 'jack@example.com' })
  expect(JSON.stringify(getSignupDraft())).not.toContain('a long enough one')
  wrapper.destroy()
})

it('puts a 409 on the email field with a Sign in instead link', async () => {
  respond = call => call.path === '/v1/auth/sign-up' ? ok({ error: 'taken' }, 409) : ok({ providers: [] })
  const { wrapper } = mountSignUp()
  await fill(wrapper, { name: 'Jack', email: 'jack@example.com', password: 'a long enough one', agree: true })
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(wrapper.text()).toContain('Check the address or sign in to continue.')
  expect(wrapper.get('.signup-taken').text()).toBe('Sign in instead')
  expect(wrapper.text().match(/Sign in instead/g)).toHaveLength(1)
  wrapper.destroy()
})

it('asks for the age only when the config says required, and sends it as declared_age', async () => {
  respond = call => {
    if (call.path === '/v1/config') return ok({ signup_age: 'required' })
    if (call.path === '/v1/auth/sign-up') return ok({ token: 'tok', account: { name: 'J', email: 'j@example.com' } })
    return ok({ providers: [] })
  }
  const { wrapper } = mountSignUp()
  await flush()
  await fill(wrapper, { name: 'J', email: 'j@example.com', password: 'a long enough one', agree: true })
  await wrapper.find('#accounts-signup-age').setValue('12')
  await wrapper.find('form').trigger('submit')
  expect(wrapper.text()).toContain('You must be 13 or older to use MUON3D.')
  await wrapper.find('#accounts-signup-age').setValue('30')
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(calls.find(call => call.path === '/v1/auth/sign-up')?.body?.declared_age).toBe(30)
  wrapper.destroy()
})

it('strips the provider ticket from the URL and completes with accepted_terms', async () => {
  window.history.replaceState(null, '', '/signup#pending=tick&provider=google')
  respond = call => call.path === '/v1/auth/oauth/complete'
    ? ok({ token: 'tok', account: { name: 'G', email: 'g@example.com' } })
    : call.path === '/v1/me' ? ok({ email_verified: true }) : ok({ providers: [] })
  const { wrapper } = mountSignUp()
  expect(window.location.hash).toBe('')
  expect(wrapper.text()).toContain('One more thing before we create your account with Google.')
  expect(wrapper.find('#accounts-signup-name').exists()).toBe(false)
  await wrapper.find('form').trigger('submit')
  expect(wrapper.text()).toContain('Tick the box')
  await wrapper.find('input[type="checkbox"]').setChecked(true)
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(calls.find(call => call.path === '/v1/auth/oauth/complete')?.body).toEqual({ pending: 'tick', accepted_terms: true })
  wrapper.destroy()
})

it('sends a bad ticket back to sign-in with provider_failed', async () => {
  window.history.replaceState(null, '', '/signup#pending=old&provider=apple')
  respond = call => call.path === '/v1/auth/oauth/complete' ? ok({ code: 'ticket_invalid' }, 401) : ok({ providers: [] })
  const { wrapper, replace } = mountSignUp({ client: 'fluidd' })
  await wrapper.find('input[type="checkbox"]').setChecked(true)
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(replace).toHaveBeenCalledWith({ path: '/signin', query: { client: 'fluidd', error: 'provider_failed', provider: 'apple' } })
  wrapper.destroy()
})

const query = { client: 'fluidd', return: '/authorize?client_id=fluidd&state=s' }
const signUpAnswer = (call: Call) => call.path === '/v1/auth/sign-up'
  ? ok({ token: 'tok', account: { name: 'J', email: 'j@example.com' } })
  : call.path === '/v1/auth/clients/fluidd' ? ok({ id: 'fluidd', name: 'Muon3D Control', first_party: true }) : ok({ providers: [] })

it('carries a registered client and its return path through to verify', async () => {
  respond = signUpAnswer
  const { wrapper, push } = mountSignUp(query)
  await fill(wrapper, { name: 'J', email: 'j@example.com', password: 'a long enough one', agree: true })
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(push).toHaveBeenCalledWith({ path: '/signup/verify', query })
  wrapper.destroy()
})

it('drops a return path whose client is not registered', async () => {
  respond = call => call.path === '/v1/auth/clients/fluidd' ? ok({}, 404) : signUpAnswer(call)
  const { wrapper, push } = mountSignUp(query)
  await fill(wrapper, { name: 'J', email: 'j@example.com', password: 'a long enough one', agree: true })
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(push).toHaveBeenCalledWith({ path: '/signup/verify', query: { client: 'fluidd' } })
  wrapper.destroy()
})

it('drops a return path that is not an /authorize path', async () => {
  respond = signUpAnswer
  const { wrapper, push } = mountSignUp({ client: 'fluidd', return: 'https://evil.example/x' })
  await fill(wrapper, { name: 'J', email: 'j@example.com', password: 'a long enough one', agree: true })
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(push).toHaveBeenCalledWith({ path: '/signup/verify', query: { client: 'fluidd' } })
  wrapper.destroy()
})

it('a not_unverified answer to replace-unverified goes back to verify with the notice', async () => {
  keepPendingSession({ token: 'tok', account: { name: 'J', email: 'j@example.com' } }, 'password')
  setSignupDraft({ name: 'J', email: 'j@example.com', age: '', replaceEmail: true })
  respond = call => call.path === '/v1/me/email/replace-unverified'
    ? ok({ type: 'x', title: 't', status: 409, code: 'not_unverified', detail: 'd' }, 409)
    : ok({ providers: [] })
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit = {}) => {
    const call: Call = { path, method: init.method }
    calls.push(call)
    const answer = respond(call)
    return path === '/v1/me/email/replace-unverified'
      ? new Response(await answer.text(), { status: 409, headers: { 'Content-Type': 'application/problem+json' } })
      : answer
  }))
  const { wrapper, push } = mountSignUp()
  await wrapper.find('#accounts-signup-email').setValue('other@example.com')
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(push).toHaveBeenCalledWith({ path: '/signup/verify', query: {} })
  expect(takeVerifyNotice()).toBe("The email on this account can't be changed here. Send a new code to confirm it.")
  wrapper.destroy()
})

it('treats a 409 on its own just-created account as continue to verify', async () => {
  keepPendingSession({ token: 'tok', account: { name: 'J', email: 'j@example.com' } }, 'password')
  respond = call => call.path === '/v1/auth/sign-up' ? ok({ error: 'taken' }, 409) : ok({ providers: [] })
  const { wrapper, push } = mountSignUp()
  await fill(wrapper, { name: 'J', email: 'J@example.com', password: 'a long enough one', agree: true })
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(push).toHaveBeenCalledWith({ path: '/signup/verify', query: {} })
  wrapper.destroy()
})

it('rejects a name over 64 characters', async () => {
  const { wrapper } = mountSignUp()
  await fill(wrapper, { name: 'x'.repeat(65) })
  await wrapper.find('form').trigger('submit')
  expect(wrapper.text()).toContain('Enter your name.')
  wrapper.destroy()
})

it('shows the age field when the server requires it after a missed configuration lookup', async () => {
  respond = call => call.path === '/v1/auth/sign-up'
    ? ok({ error: 'declare your age; accounts require age 13 or over' }, 400)
    : ok({ providers: [] })
  const { wrapper } = mountSignUp()
  await fill(wrapper, { name: '•', email: ['a', 'b.co'].join('@'), password: '•'.repeat(12), agree: true })
  await wrapper.get('form').trigger('submit')
  await flush()
  expect(wrapper.get('#accounts-signup-age').exists()).toBe(true)
  expect(wrapper.text()).toContain('Enter your age.')
  wrapper.destroy()
})

it('handles an address refusal without the server text', async () => {
  respond = call => call.path === '/v1/auth/sign-up'
    ? ok({ error: 'that is not an email address' }, 400)
    : ok({ providers: [] })
  const { wrapper } = mountSignUp()
  await fill(wrapper, { name: '•', email: ['a', 'b.co'].join('@'), password: '•'.repeat(12), agree: true })
  await wrapper.get('form').trigger('submit')
  await flush()
  expect(wrapper.text()).toContain('Check the address or sign in to continue.')
  wrapper.destroy()
})

it('starts verification again after a replacement session expires', async () => {
  const email = ['a', 'b.co'].join('@')
  keepPendingSession({ token: '•', account: { name: '•', email } }, 'password')
  setSignupDraft({ name: '•', email, age: '', replaceEmail: true })
  respond = call => call.path.endsWith('/replace-unverified') ? ok({}, 401) : ok({ providers: [] })
  const { wrapper, replace } = mountSignUp()
  await wrapper.get('#accounts-signup-email').setValue('x' + email)
  await wrapper.get('form').trigger('submit')
  await flush()
  expect(replace).toHaveBeenCalledWith({ path: '/signin', query: { verify: '1' } })
  expect(getPendingSession()).toBeNull()
  expect(getSignupDraft()).toBeNull()
  wrapper.destroy()
})
