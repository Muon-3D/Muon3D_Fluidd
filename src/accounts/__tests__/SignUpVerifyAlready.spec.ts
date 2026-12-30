/** KAN-12420: the code screen when the address turns out to be verified already (new server fields, or today's 409). */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import CodeBoxes from '../components/CodeBoxes.vue'
import Countdown from '../components/Countdown.vue'
import { clearPendingSession, keepPendingSession } from '../services/session'
import { takeWelcomeNotice } from '../services/signup'
import SignUpVerify from '../views/SignUpVerify.vue'

let respond: () => Response

const json = (status: number, body: unknown, type = 'application/json') =>
  () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type } })
const problem = (status: number, code: string) => json(status, { title: 'x', status, code, detail: 'x' }, 'application/problem+json')
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  takeWelcomeNotice()
  keepPendingSession({ token: 'sess', account: { id: 'fixture-account', email: '•••@•••', name: '•' } }, 'password')
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async () => respond()))
})

afterEach(() => {
  clearPendingSession()
  vi.unstubAllGlobals()
})

function mountPage () {
  const push = vi.fn().mockResolvedValue(undefined)
  const wrapper = mount(SignUpVerify as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: { client: 'fluidd' } }, $router: { push } },
    stubs: ['ArtPanel', 'router-link']
  })
  return { wrapper, push }
}

it('uses the same column spacing for the verifying account and all six boxes', () => {
  const { wrapper } = mountPage()
  try {
    expect(wrapper.find('.auth-form--dense').exists()).toBe(false)
    expect(wrapper.get('h1').text()).toBe('Verify your email')
    expect(wrapper.findAll('.code-boxes input').length).toBe(6)
    expect(wrapper.get('.account-chip').text()).toContain('Change')
    expect(wrapper.text()).toContain('Wrong email?')
  } finally { wrapper.destroy() }
})

const button = (wrapper: ReturnType<typeof mountPage>['wrapper'], text: string) =>
  wrapper.findAll('button').wrappers.find(b => b.text() === text)!

async function resend (wrapper: ReturnType<typeof mountPage>['wrapper']) {
  wrapper.findComponent(Countdown).vm.$emit('done')
  await flush()
  await button(wrapper, 'Send a new code').trigger('click')
  await flush()
}

async function enterCode (wrapper: ReturnType<typeof mountPage>['wrapper']) {
  wrapper.findComponent(CodeBoxes).vm.$emit('complete', '012345')
  await flush()
}

it.each([
  ['already_verified: true', json(202, { ok: true, already_verified: true })],
  ['409 bad_request', problem(409, 'bad_request')]
])('resend answering %s says so, not that a code was sent, and offers to carry on or sign in', async (_, answer) => {
  respond = answer
  const { wrapper, push } = mountPage()
  await resend(wrapper)
  expect(wrapper.text()).toContain('This email is already verified')
  expect(wrapper.text()).not.toContain("We've sent a new code")
  expect(wrapper.findComponent(CodeBoxes).exists()).toBe(false)
  await button(wrapper, 'Continue').trigger('click')
  expect(push).toHaveBeenLastCalledWith({ path: '/welcome', query: { client: 'fluidd' } })
  await button(wrapper, 'Sign in').trigger('click')
  expect(push).toHaveBeenLastCalledWith({ path: '/signin', query: { client: 'fluidd' } })
  wrapper.destroy()
})

it('an ordinary resend still says a new code was sent', async () => {
  respond = json(202, { ok: true, resend_after_s: 60 })
  const { wrapper } = mountPage()
  await resend(wrapper)
  expect(fetch).toHaveBeenCalledWith('/v1/me/email/verify-resend', expect.objectContaining({
    headers: expect.objectContaining({ 'X-Muon-Account': 'fixture-account' })
  }))
  expect(wrapper.text()).toContain("We've sent a new code.")
  expect(wrapper.text()).not.toContain('already verified')
  wrapper.destroy()
})

it.each([
  ['200 already: true', json(200, { ok: true, email_verified: true, already: true })],
  ['409 bad_request', problem(409, 'bad_request')]
])('verify-code answering %s says it is already verified and carries on', async (_, answer) => {
  respond = answer
  const { wrapper, push } = mountPage()
  await enterCode(wrapper)
  expect(push).toHaveBeenCalledWith({ path: '/welcome', query: { client: 'fluidd' } })
  expect(takeWelcomeNotice()).toBe('This email is already verified.')
  wrapper.destroy()
})

it('a plain success carries on with no notice', async () => {
  respond = json(200, { ok: true, email_verified: true })
  const { wrapper, push } = mountPage()
  await enterCode(wrapper)
  expect(fetch).toHaveBeenCalledWith('/v1/me/email/verify-code', expect.objectContaining({
    headers: expect.objectContaining({ 'X-Muon-Account': 'fixture-account' })
  }))
  expect(push).toHaveBeenCalledWith({ path: '/welcome', query: { client: 'fluidd' } })
  expect(takeWelcomeNotice()).toBe('')
  wrapper.destroy()
})

it.each([
  ['another 409', problem(409, 'conflict')],
  ['a 409 that is not a problem body', json(409, { error: 'x' })],
  ['another bad_request', problem(400, 'bad_request')],
  ['a 503', problem(503, 'bad_request')]
])('%s is not treated as verified, on either call', async (_, answer) => {
  respond = answer
  const { wrapper, push } = mountPage()
  await enterCode(wrapper)
  await resend(wrapper)
  expect(push).not.toHaveBeenCalled()
  expect(wrapper.text()).not.toContain('already verified')
  expect(wrapper.text()).toContain('Something went wrong on our side')
  wrapper.destroy()
})

it.each([enterCode, resend])('offers a fresh sign-in for an expired verification session on %s', async act => {
  respond = problem(401, 'invalid_token')
  const { wrapper, push } = mountPage()
  await act(wrapper)
  expect(wrapper.findComponent(CodeBoxes).exists()).toBe(false)
  expect(wrapper.text()).not.toContain('already verified')
  await button(wrapper, 'Sign in').trigger('click')
  expect(push).toHaveBeenCalledWith({ path: '/signin', query: { client: 'fluidd' } })
  wrapper.destroy()
})

it('clears a failed submission for the same code and observes the retry interval', async () => {
  respond = problem(429, 'rate_limited')
  const { wrapper } = mountPage()
  const first = wrapper.get('input')
  await first.setValue('012345')
  await flush()
  expect((first.element as HTMLInputElement).value).toBe('')
  expect(first.attributes('readonly')).toBeDefined()
  await enterCode(wrapper)
  expect(fetch).toHaveBeenCalledTimes(1)
  wrapper.destroy()
})
