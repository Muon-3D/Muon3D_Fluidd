import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { emailTokenFromLocation } from '../services/verify-email'
import VerifyEmail from '../views/VerifyEmail.vue'

const TOKEN = 'b'.repeat(48)
let calls: Array<{ path: string, body?: Record<string, unknown> }>
let respond: () => Response

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const bad = () => new Response(JSON.stringify({ title: 'x', status: 400, code: 'bad_request', detail: 'x' }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
const problem = (status: number, code: string) => () => new Response(JSON.stringify({ title: 'x', status, code, detail: 'x' }), { status, headers: { 'Content-Type': 'application/problem+json' } })
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  calls = []
  respond = () => ok({ ok: true, email: 'a@b.co' })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit = {}) => {
    calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined })
    return respond()
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

function mountPage () {
  const push = vi.fn().mockResolvedValue(undefined)
  const wrapper = mount(VerifyEmail as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { push } },
    stubs: ['ArtPanel']
  })
  return { wrapper, push }
}

it('reads the token from the fragment only', () => {
  expect(emailTokenFromLocation(`#token=${TOKEN}`)).toBe(TOKEN)
  expect(emailTokenFromLocation(`?token=${TOKEN}`)).toBe('')
  expect(emailTokenFromLocation('#token=!')).toBe('')
})

it('confirms the address, posts the token once and clears the address bar', async () => {
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper, push } = mountPage()
  expect(window.location.hash).toBe('')
  await flush()
  expect(calls).toEqual([{ path: '/v1/auth/email/verify', body: { token: TOKEN } }])
  expect(wrapper.find('[data-tid="verify-email-done"]').text()).toContain('a@b.co')
  await wrapper.find('button').trigger('click')
  expect(push).toHaveBeenCalledWith({ path: '/account/security' })
  wrapper.destroy()
})

it('sends a finished address change to sign-in, since every session ended', async () => {
  respond = () => ok({ ok: true, email: 'a@b.co', signed_out: true })
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper, push } = mountPage()
  await flush()
  await wrapper.find('button').trigger('click')
  expect(push).toHaveBeenCalledWith({ path: '/signin' })
  wrapper.destroy()
})

it('says the link is spent without calling the server when there is no token, and on a refusal', async () => {
  const none = mountPage()
  await flush()
  expect(calls).toHaveLength(0)
  expect(none.wrapper.find('[data-tid="verify-email-invalid"]').exists()).toBe(true)
  none.wrapper.destroy()

  respond = bad
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const spent = mountPage()
  await flush()
  expect(spent.wrapper.find('[data-tid="verify-email-invalid"]').exists()).toBe(true)
  spent.wrapper.destroy()
})

it('ignores a token in the query string and does not call the server', async () => {
  window.history.replaceState(null, '', `/verify-email?token=${TOKEN}`)
  const { wrapper } = mountPage()
  await flush()
  expect(calls).toHaveLength(0)
  expect(wrapper.find('[data-tid="verify-email-invalid"]').exists()).toBe(true)
  wrapper.destroy()
})

it('says the address is taken on a 409, offers no retry and does not resend', async () => {
  respond = problem(409, 'conflict')
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper, push } = mountPage()
  await flush()
  expect(wrapper.find('[data-tid="verify-email-taken"]').text()).toContain('already in use by another MUON3D account')
  expect(wrapper.text()).not.toContain('Retry')
  expect(wrapper.text()).not.toContain("didn't work")
  await wrapper.find('button').trigger('click')
  expect(calls).toHaveLength(1)
  expect(push).toHaveBeenCalledWith({ path: '/signin' })
  wrapper.destroy()
})

it('on a 5xx says it is our side and Retry reuses the same token', async () => {
  respond = problem(503, 'unavailable')
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper } = mountPage()
  await flush()
  expect(wrapper.find('[data-tid="verify-email-server"]').exists()).toBe(true)
  expect(wrapper.text()).toContain('Something went wrong on our side')
  expect(wrapper.text()).not.toContain("didn't work")
  respond = () => ok({ ok: true, email: 'a@b.co' })
  await wrapper.find('button').trigger('click')
  await flush()
  expect(calls).toEqual([
    { path: '/v1/auth/email/verify', body: { token: TOKEN } },
    { path: '/v1/auth/email/verify', body: { token: TOKEN } }
  ])
  expect(wrapper.find('[data-tid="verify-email-done"]').text()).toContain('a@b.co')
  wrapper.destroy()
})

it('when offline offers Try again and keeps the token for it', async () => {
  respond = () => { throw new TypeError('Failed to fetch') }
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper } = mountPage()
  await flush()
  expect(wrapper.text()).toContain("You're offline")
  respond = () => ok({ ok: true, email: 'a@b.co' })
  await wrapper.find('button').trigger('click')
  await flush()
  expect(calls[calls.length - 1]).toEqual({ path: '/v1/auth/email/verify', body: { token: TOKEN } })
  expect(wrapper.find('[data-tid="verify-email-done"]').exists()).toBe(true)
  wrapper.destroy()
})
