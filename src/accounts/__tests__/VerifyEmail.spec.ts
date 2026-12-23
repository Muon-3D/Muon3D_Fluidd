import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { clearPendingSession, keepPendingSession } from '../services/session'
import { emailTokenFromLocation } from '../services/verify-email'
import VerifyEmail from '../views/VerifyEmail.vue'

const TOKEN = 'b'.repeat(48)
let calls: Array<{ path: string, body?: Record<string, unknown> }>
let respond: () => Response

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const bad = () => new Response(JSON.stringify({ title: 'x', status: 400, code: 'bad_request', detail: 'x' }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
const problem = (status: number, code: string) => () => new Response(JSON.stringify({ title: 'x', status, code, detail: 'x' }), { status, headers: { 'Content-Type': 'application/problem+json' } })
const press = async (wrapper: ReturnType<typeof mountPage>['wrapper']) => {
  await wrapper.find('button').trigger('click')
  await flush()
}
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
  window.sessionStorage.clear()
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

it('loading the page does not post the token, so a link scanner cannot spend it', async () => {
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper } = mountPage()
  await flush()
  await flush()
  expect(calls).toHaveLength(0)
  expect(wrapper.text()).toContain('Confirm my email')
  wrapper.destroy()
})

it('shows the already-verified state on already: true', async () => {
  respond = () => ok({ ok: true, email_verified: true, already: true })
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper, push } = mountPage()
  await press(wrapper)
  expect(wrapper.text()).toContain('Your email is verified')
  expect(wrapper.find('[data-tid="verify-email-already"]').text()).toBe('This email is already verified. Sign in to continue.')
  await wrapper.find('button').trigger('click')
  expect(push).toHaveBeenCalledWith('/')
  wrapper.destroy()
})

it('confirms the address, posts the token once and clears the address bar', async () => {
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper, push } = mountPage()
  expect(window.location.hash).toBe('')
  await flush()
  expect(calls).toEqual([])
  await press(wrapper)
  expect(calls).toEqual([{ path: '/v1/auth/email/verify', body: { token: TOKEN } }])
  expect(wrapper.text()).toContain('Your email is verified')
  expect(wrapper.find('[data-tid="verify-email-done"]').text()).toContain('a@b.co')
  await wrapper.find('button').trigger('click')
  expect(push).toHaveBeenCalledWith('/')
  wrapper.destroy()
})

it('sends a finished address change to sign-in, since every session ended', async () => {
  respond = () => ok({ ok: true, email: 'a@b.co', signed_out: true })
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper, push } = mountPage()
  await press(wrapper)
  await wrapper.find('button').trigger('click')
  expect(push).toHaveBeenCalledWith('/')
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
  await press(spent.wrapper)
  expect(calls).toHaveLength(1)
  expect(spent.wrapper.find('[data-tid="verify-email-invalid"]').exists()).toBe(true)
  expect(spent.wrapper.text()).toContain('Sign in')
  expect(spent.wrapper.text()).not.toContain('Send a new link')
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
  await press(wrapper)
  expect(wrapper.find('[data-tid="verify-email-taken"]').text()).toContain('already in use by another MUON3D account')
  expect(wrapper.text()).not.toContain('Retry')
  expect(wrapper.text()).not.toContain("didn't work")
  await wrapper.find('button').trigger('click')
  expect(calls).toHaveLength(1)
  expect(push).toHaveBeenCalledWith('/')
  wrapper.destroy()
})

it('on a 5xx says it is our side and Retry reuses the same token', async () => {
  respond = problem(503, 'unavailable')
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper } = mountPage()
  await press(wrapper)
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
  await press(wrapper)
  expect(wrapper.text()).toContain("You're offline")
  respond = () => ok({ ok: true, email: 'a@b.co' })
  await wrapper.find('button').trigger('click')
  await flush()
  expect(calls[calls.length - 1]).toEqual({ path: '/v1/auth/email/verify', body: { token: TOKEN } })
  expect(wrapper.find('[data-tid="verify-email-done"]').exists()).toBe(true)
  wrapper.destroy()
})

it('on a 400 offers Send a new link while the sign-up session is still held, and posts the resend', async () => {
  keepPendingSession({ token: 'sess', account: { email: 'a@b.co', name: 'A' } } as never, 'password' as never)
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  respond = bad
  const { wrapper } = mountPage()
  await press(wrapper)
  expect(wrapper.find('[data-tid="verify-email-invalid"]').exists()).toBe(true)
  respond = () => ok({ ok: true, resend_after_s: 60 })
  const resend = wrapper.findAll('button').wrappers.find(b => b.text() === 'Send a new link')
  expect(resend).toBeDefined()
  await resend!.trigger('click')
  await flush()
  expect(calls[calls.length - 1].path).toBe('/v1/me/email/verify-resend')
  expect(wrapper.text()).toContain('We sent a new link')
  clearPendingSession()
  wrapper.destroy()
})

it.each([
  ['already_verified: true', () => ok({ ok: true, already_verified: true })],
  ['409 bad_request', problem(409, 'bad_request')]
])('Send a new link answering %s says already verified, not that a link was sent', async (_, answer) => {
  keepPendingSession({ token: 'sess', account: { email: 'a@b.co', name: 'A' } } as never, 'password' as never)
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  respond = bad
  const { wrapper } = mountPage()
  await press(wrapper)
  respond = answer
  await wrapper.findAll('button').wrappers.find(b => b.text() === 'Send a new link')!.trigger('click')
  await flush()
  expect(wrapper.find('[data-tid="verify-email-already"]').exists()).toBe(true)
  expect(wrapper.text()).not.toContain('We sent a new link')
  clearPendingSession()
  wrapper.destroy()
})

it('keeps the token across a reload of the tab, never in the URL, and drops it once used', async () => {
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  mountPage()
  expect(window.location.hash).toBe('')
  // A reload: same tab, no fragment. The browser drops the old page without unmounting it.
  const { wrapper } = mountPage()
  await flush()
  expect(window.location.href).not.toContain(TOKEN)
  expect(wrapper.text()).toContain('Confirm my email')
  await press(wrapper)
  expect(calls).toEqual([{ path: '/v1/auth/email/verify', body: { token: TOKEN } }])
  expect(window.sessionStorage.length).toBe(0)
  wrapper.destroy()
  expect(mountPage().wrapper.find('[data-tid="verify-email-invalid"]').exists()).toBe(true)
})

it('drops the stored token when the page is left without using the link', () => {
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper } = mountPage()
  expect(window.sessionStorage.length).toBe(1)
  wrapper.destroy()
  expect(window.sessionStorage.length).toBe(0)
})

it('drops the stored token after a 400 too', async () => {
  respond = bad
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper } = mountPage()
  await press(wrapper)
  expect(window.sessionStorage.length).toBe(0)
  wrapper.destroy()
})

it('an older link that a newer mail replaced points to the latest mail', async () => {
  respond = () => new Response(JSON.stringify({ error: 'we sent a newer link; open the latest mail', replaced: true }), { status: 400, headers: { 'Content-Type': 'application/json' } })
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`)
  const { wrapper } = mountPage()
  await press(wrapper)
  await flush()
  expect(wrapper.find('[data-tid="verify-email-newer"]').text()).toBe('We sent a newer link. Open the latest mail.')
  // Without the sign-up session there is still a way to a new link.
  expect(wrapper.text()).toContain('Sign in to get a new one')
  wrapper.destroy()
})
