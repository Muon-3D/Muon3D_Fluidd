import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import TwoStepScreen from '../screens/TwoStepScreen.vue'
import CodeBoxes from '../CodeBoxes.vue'

const session = { token: 'fixture-session', account: { email: 'tester@example.test', name: 'Tester' } }

function screen (props = {}) {
  return mount(TwoStepScreen as unknown as ComponentOptions<Vue>, {
    propsData: {
      mfaToken: 'fixture-mfa',
      method: 'password',
      origin: 'password',
      email: session.account.email,
      receivedAt: Date.now(),
      ...props
    }
  })
}

function flushPromises () {
  return new Promise<void>(resolve => setTimeout(resolve, 0))
}

afterEach(() => { vi.unstubAllGlobals() })

it('emits back took_long after 300 s', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const wrapper = screen({ receivedAt: Date.now() - 301_000 })
  wrapper.findComponent(CodeBoxes).vm.$emit('complete', '123456')
  await flushPromises()
  expect(wrapper.emitted('back')).toEqual([[{ reason: 'took_long' }]])
  expect(fetchMock).not.toHaveBeenCalled()
  wrapper.destroy()
})

it('emits back too_many_codes after five 401s', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"wrong code"}', { status: 401 })))
  const wrapper = screen()
  for (let attempt = 0; attempt < 6; attempt++) {
    wrapper.findComponent(CodeBoxes).vm.$emit('complete', '000000')
    await flushPromises()
  }
  expect(wrapper.emitted('back')).toEqual([[{ reason: 'too_many_codes' }]])
  expect(fetch).toHaveBeenCalledTimes(5)
  wrapper.destroy()
})

it('emits done with the session', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(session))))
  const wrapper = screen()
  wrapper.findComponent(CodeBoxes).vm.$emit('complete', '123456')
  await flushPromises()
  expect(wrapper.emitted('done')).toEqual([[session]])
  expect(wrapper.text()).toContain('Authenticator code')
  expect(wrapper.text()).toContain(session.account.email)
  expect(wrapper.find('button[aria-label^="Change email"]').exists()).toBe(true)
  wrapper.destroy()
})

it('masked chip has no Change', () => {
  const wrapper = screen({ origin: 'provider', method: 'google', email: undefined, maskedEmail: 't•••@example.test' })
  expect(wrapper.text()).toContain('t•••@example.test')
  expect(wrapper.text()).not.toContain('Change')
  wrapper.destroy()
})

it('recovery copy and errors', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"wrong code"}', { status: 401 })))
  const wrapper = screen()
  await wrapper.findAll('button').wrappers.find(button => button.text() === 'Use a recovery code')?.trigger('click')
  expect(wrapper.find('h1').text()).toBe('Enter a recovery code')
  expect(document.title).toBe('Enter a recovery code · MUON3D')
  expect(wrapper.text()).toContain('Use your authenticator app instead')
  const label = wrapper.findAll('label').wrappers.find(label => label.text() === 'Recovery code')
  expect(label).toBeDefined()
  await wrapper.find(`input[id="${label?.attributes('for')}"]`).setValue(' wrong ')
  await wrapper.find('form').trigger('submit')
  await flushPromises()
  expect(wrapper.text()).toContain("That recovery code didn't work. Each code works once.")
  expect(fetch).toHaveBeenCalledWith('/v1/auth/mfa', expect.objectContaining({ body: '{"mfa_token":"fixture-mfa","code":"wrong"}' }))
  wrapper.destroy()
})

it('shows Back without Layer text; recovery Back returns to code and code Back emits cancel', async () => {
  const wrapper = screen()
  try {
    expect(wrapper.text()).not.toMatch(/layer/i)
    await wrapper.findAll('button').wrappers.find(button => button.text().trim() === 'Use a recovery code')?.trigger('click')
    expect(wrapper.find('h1').text()).toBe('Enter a recovery code')
    expect(wrapper.text()).not.toMatch(/layer/i)

    await wrapper.findAll('button').wrappers.find(button => button.text().trim() === 'Back')?.trigger('click')
    expect(wrapper.find('h1').text()).toBe('Enter your authenticator code')
    expect(wrapper.emitted('cancel')).toBeUndefined()

    await wrapper.findAll('button').wrappers.find(button => button.text().trim() === 'Back')?.trigger('click')
    expect(wrapper.emitted('cancel')).toHaveLength(1)
  } finally {
    wrapper.destroy()
  }
})

it.each([
  ['that sign-in has expired; sign in again', 'took_long'],
  ['your account security changed; sign in again', 'took_long'],
  ['too many wrong codes; sign in again', 'too_many_codes']
])('restarts a finished challenge on %s', async (error, reason) => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error }, { status: 401 })))
  const wrapper = screen()
  wrapper.findComponent(CodeBoxes).vm.$emit('complete', '012345')
  await flushPromises()
  expect(wrapper.emitted('back')).toEqual([[{ reason }]])
  expect(wrapper.emitted('done')).toBeUndefined()
  wrapper.destroy()
})

it('offers a fresh passkey sign-in when available and help on the recovery step', async () => {
  const wrapper = screen({ canStartPasskey: true })
  await wrapper.get('.two-step-switch').trigger('click')
  expect(wrapper.get('a[rel="noreferrer"]').text()).toContain('Help')
  await wrapper.get('[data-tid="restart-passkey"]').trigger('click')
  expect(wrapper.emitted('passkey')).toHaveLength(1)
  expect(wrapper.emitted('done')).toBeUndefined()
  wrapper.destroy()
})

it('keeps server details out of a retry message', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'fixture_detail', request_id: 'internal' }, {
    status: 503, headers: { 'Content-Type': 'application/problem+json' }
  })))
  const wrapper = screen()
  await wrapper.get('.code-boxes input').setValue('012345')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('Try again')
  expect(wrapper.text()).not.toMatch(/fixture_detail|internal/)
  wrapper.destroy()
})
