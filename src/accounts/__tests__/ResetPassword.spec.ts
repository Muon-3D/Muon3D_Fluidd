import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { clearResetAddress, setResetAddress, tokenFromHash } from '../services/reset'
import CodeBoxes from '../components/CodeBoxes.vue'
import ResetPassword from '../views/ResetPassword.vue'

interface Call { path: string, method?: string, body?: Record<string, unknown> }
let calls: Call[]
let respond: (call: Call) => Response

const TOKEN = 'a'.repeat(64)

function ok (body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function problem (status: number, detail: string, code = 'bad_request') {
  return new Response(JSON.stringify({ title: detail, status, code, detail }), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

beforeEach(() => {
  calls = []
  respond = () => ok({}, 404)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit = {}) => {
    const call: Call = { path, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    return respond(call)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  clearResetAddress()
  window.history.replaceState(null, '', '/')
})

function mountReset () {
  const push = vi.fn().mockResolvedValue(undefined)
  const wrapper = mount(ResetPassword as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { push } },
    stubs: ['ArtPanel']
  })
  return { wrapper, push }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

it('reads the token from the fragment only and takes it out of the address bar', () => {
  expect(tokenFromHash(`#token=${TOKEN}`)).toBe(TOKEN)
  expect(tokenFromHash('#token=nothex!')).toBe('')
  expect(tokenFromHash('')).toBe('')
  window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`)
  const { wrapper } = mountReset()
  expect(window.location.hash).toBe('')
  expect(wrapper.text()).toContain('Choose a new password')
  wrapper.destroy()
})

it('asks for the address when the code is entered on a device that does not know it', async () => {
  const { wrapper } = mountReset()
  expect(wrapper.text()).toContain('Enter the email address the code was sent to.')
  await wrapper.find('#accounts-reset-code-email').setValue('nope')
  await wrapper.find('form').trigger('submit')
  expect(wrapper.text()).toContain('Enter an email address like you@example.com.')
  await wrapper.find('#accounts-reset-code-email').setValue('me@example.com')
  await wrapper.find('form').trigger('submit')
  expect(wrapper.text()).toContain('Code from your e-mail')
  expect(wrapper.text()).toContain('Type the 6-digit code from the email.')
  wrapper.destroy()
})

it('trades the code for a ticket, then sets the password with it', async () => {
  respond = call => {
    if (call.path === '/v1/auth/password/reset/verify') return ok({ reset_token: TOKEN })
    if (call.path === '/v1/auth/password/reset') return ok({ ok: true })
    return ok({}, 404)
  }
  setResetAddress(' me@example.com ')
  const { wrapper, push } = mountReset()
  wrapper.findComponent(CodeBoxes).vm.$emit('complete', '123456')
  await flush()
  expect(calls[0].body).toEqual({ email: 'me@example.com', code: '123456' })
  expect(wrapper.text()).toContain('Choose a new password')

  await wrapper.find('#accounts-reset-password').setValue('short')
  await wrapper.find('form').trigger('submit')
  expect(wrapper.text()).toContain('Use at least 8 characters.')
  await wrapper.find('#accounts-reset-password').setValue('a long enough one')
  await wrapper.find('#accounts-reset-again').setValue('a different one')
  await wrapper.find('form').trigger('submit')
  expect(wrapper.text()).toContain("The two passwords don't match.")
  expect(calls.filter(c => c.path === '/v1/auth/password/reset')).toHaveLength(0)

  await wrapper.find('#accounts-reset-again').setValue('a long enough one')
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(calls[1].body).toEqual({ token: TOKEN, password: 'a long enough one' })
  expect(wrapper.text()).toContain('Password changed')
  await wrapper.find('button').trigger('click')
  expect(push).toHaveBeenCalledWith('/signin')
  expect(sessionStorage.getItem('muon3d.account.done')).toBe('Password changed. Sign in with your new password.')
  wrapper.destroy()
})

it('says a wrong code did not work, and gives up after five like the console does', async () => {
  respond = () => problem(401, 'that code did not work', 'unauthorized')
  setResetAddress('me@example.com')
  const { wrapper } = mountReset()
  const boxes = wrapper.findComponent(CodeBoxes)
  boxes.vm.$emit('complete', '111111')
  await flush()
  expect(wrapper.text()).toContain("That code didn't work. Check it and try again.")
  for (let i = 0; i < 4; i++) {
    boxes.vm.$emit('complete', '111111')
    await flush()
  }
  expect(wrapper.text()).toContain('This link has expired')
  wrapper.destroy()
})

it('shows an expired link when the console refuses the token, and a password refusal on the field', async () => {
  window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`)
  respond = () => problem(400, 'that link has expired or was already used')
  const { wrapper } = mountReset()
  await wrapper.find('#accounts-reset-password').setValue('a long enough one')
  await wrapper.find('#accounts-reset-again').setValue('a long enough one')
  await wrapper.find('form').trigger('submit')
  await flush()
  expect(wrapper.text()).toContain('This link has expired')
  wrapper.destroy()

  window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`)
  respond = () => problem(400, 'use a password of at least 10 characters')
  const second = mountReset()
  await second.wrapper.find('#accounts-reset-password').setValue('a long enough one')
  await second.wrapper.find('#accounts-reset-again').setValue('a long enough one')
  await second.wrapper.find('form').trigger('submit')
  await flush()
  expect(second.wrapper.text()).toContain('Use a password of at least 10 characters.')
  expect(second.wrapper.text()).toContain('Choose a new password')
  second.wrapper.destroy()
})

it('stays on the form with plain guidance for an unfamiliar password refusal', async () => {
  window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`)
  respond = () => problem(400, 'password fixture_detail')
  const { wrapper } = mountReset()
  await wrapper.get('#accounts-reset-password').setValue('•'.repeat(12))
  await wrapper.get('#accounts-reset-again').setValue('•'.repeat(12))
  await wrapper.get('form').trigger('submit')
  await flush()
  expect(wrapper.text()).not.toContain('fixture_detail')
  expect(wrapper.text()).toContain('try again')
  expect(wrapper.get('#accounts-reset-password').exists()).toBe(true)
  wrapper.destroy()
})

it('lets the same code be tried again after a connection failure', async () => {
  respond = () => { throw new TypeError() }
  setResetAddress('•••')
  const { wrapper } = mountReset()
  const input = wrapper.get('.code-boxes input')
  await input.setValue('012345')
  await flush()
  expect((input.element as HTMLInputElement).value).toBe('')
  respond = () => ok({ reset_token: TOKEN })
  await input.setValue('012345')
  await flush()
  expect(calls).toHaveLength(2)
  expect(wrapper.get('#accounts-reset-password').exists()).toBe(true)
  wrapper.destroy()
})

it('waits for the reset verification retry interval', async () => {
  respond = () => problem(429, 'wait')
  setResetAddress('•••')
  const { wrapper } = mountReset()
  const boxes = wrapper.findComponent(CodeBoxes)
  boxes.vm.$emit('complete', '012345')
  await flush()
  expect(wrapper.get('.code-boxes input').attributes('readonly')).toBeDefined()
  boxes.vm.$emit('complete', '012345')
  await flush()
  expect(calls).toHaveLength(1)
  wrapper.destroy()
})

it.each(['finish', 'ask again'])('preserves the in-page return on %s without putting it on the reset URL', async mode => {
  const continueTo = '/authorize?client_id=fluidd'
  const push = vi.fn()
  setResetAddress('•••')
  const wrapper = mount(ResetPassword as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {}, params: { continueTo } }, $router: { push } },
    stubs: ['ArtPanel']
  })
  if (mode === 'finish') {
    respond = () => ok({ reset_token: TOKEN })
    await wrapper.get('.code-boxes input').setValue('012345')
    await flush()
    respond = () => ok({ ok: true })
    await wrapper.get('#accounts-reset-password').setValue('•'.repeat(12))
    await wrapper.get('#accounts-reset-again').setValue('•'.repeat(12))
    await wrapper.get('form').trigger('submit')
    await flush()
  }
  await wrapper.findAll('button').wrappers.find(b => b.text() === (mode === 'finish' ? 'Sign in' : 'Send a new link'))!.trigger('click')
  expect(push).toHaveBeenCalledWith({ name: 'SignIn', params: { continueTo }, query: mode === 'finish' ? {} : { reset: '1' } })
  wrapper.destroy()
})

it('keeps named navigation parameters out of the reset address bar', async () => {
  const continueTo = '/authorize?client_id=fluidd'
  const { default: router } = await import('../router')
  expect(router.resolve({ name: 'ResetPassword', params: { continueTo } }).route.fullPath).toBe('/reset-password')
})
