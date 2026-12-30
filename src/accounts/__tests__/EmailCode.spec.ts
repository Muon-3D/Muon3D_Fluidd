import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { AccountsFake } from '../../../e2e/fakes/accounts'
import LinkSentScreen from '../components/screens/LinkSentScreen.vue'
import { answer, button, remembered } from './sign-in-fixture'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function sent (refusal = '') {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const fake = new AccountsFake()
  fake.linkEmail = remembered(1).email
  fake.accounts.push({ ...remembered(1), twoStep: false, password: '', verified: true, passkeys: [] })
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (refusal && path.endsWith('/code')) {
      return Response.json({ code: refusal }, { status: 401, headers: { 'content-type': 'application/problem+json' } })
    }
    return answer(fake, path.split('?')[0], init)
  })
  vi.stubGlobal('fetch', fetch)
  const page = mount(LinkSentScreen as unknown as ComponentOptions<Vue>, {
    propsData: { email: fake.linkEmail, request: { requestId: 'request', pollProof: 'initial' } }
  })
  const enter = async (code: string) => {
    page.findComponent({ name: 'CodeBoxes' }).vm.$emit('complete', code)
    await vi.advanceTimersByTimeAsync(0)
  }
  return { page, fake, enter, fetch }
}

it('pairs the emailed code with the current request, including after a resend', async () => {
  const { page, enter, fetch } = sent()
  try {
    await enter('999999')
    expect(fetch).toHaveBeenCalledWith('/v1/auth/magic-link/code', expect.objectContaining({
      body: JSON.stringify({ request_id: 'request', code: '999999', device: 'accounts-web' }),
      headers: expect.objectContaining({ 'Muon-Poll-Proof': 'initial', 'Content-Type': 'application/json' })
    }))
    await button(page, 'Send again').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    await enter('123456')
    expect(fetch).toHaveBeenLastCalledWith('/v1/auth/magic-link/code', expect.objectContaining({
      body: JSON.stringify({ request_id: 'req-1', code: '123456', device: 'accounts-web' }),
      headers: expect.objectContaining({ 'Muon-Poll-Proof': 'proof-1' })
    }))
    expect(page.emitted('session')).toHaveLength(1)
    expect(page.html()).not.toContain('proof-1')
  } finally { page.destroy() }
})

it('keeps the six boxes available after use elsewhere and offers resend when the code is spent', async () => {
  const { page, fake, enter } = sent()
  try {
    fake.linkState = 'used'
    await vi.advanceTimersByTimeAsync(3000)
    expect(page.get('h1').text()).toBe('Signed in on another device')
    expect(page.findAll('input').length).toBe(6)
    await enter('000000')
    expect(page.text()).toContain("That code didn't work.")
    expect(page.get('h1').text()).toBe('Signed in on another device')
    await enter('999999')
    expect(page.text()).toContain("That code can't be used any more.")
    expect(button(page, 'Send again').attributes('disabled')).toBeUndefined()
    await button(page, 'Send again').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(page.get('h1').text()).toBe('Check your email')
    expect(page.text()).toContain("We've sent a new link and code.")
  } finally { page.destroy() }
})

it('a closed request offers a new code and stops status checks', async () => {
  const { page, fake, enter } = sent('request_closed')
  try {
    await enter('123456')
    expect(page.text()).toContain("That code can't be used any more.")
    expect(button(page, 'Send again').exists()).toBe(true)
    await vi.advanceTimersByTimeAsync(6000)
    expect(fake.seen.join(' ')).not.toContain('magic-link/status')
    expect(page.emitted('session')).toBeUndefined()
  } finally { page.destroy() }
})

it('can enter the same emailed code after going back online', async () => {
  const { page, fetch } = sent()
  try {
    fetch.mockRejectedValueOnce(new TypeError())
    await page.get('.code-boxes input').setValue('123456')
    await vi.advanceTimersByTimeAsync(0)
    expect((page.get('.code-boxes input').element as HTMLInputElement).value).toBe('')
    await page.get('.code-boxes input').setValue('123456')
    await vi.advanceTimersByTimeAsync(0)
    expect(page.emitted('session')).toHaveLength(1)
  } finally { page.destroy() }
})
