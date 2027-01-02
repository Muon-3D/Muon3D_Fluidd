import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { AccountsFake } from '../../../e2e/fakes/accounts'
import Link from '../views/Link.vue'
import { answer, button, remembered, settle, signInPage } from './sign-in-fixture'

const target = '/authorize?client_id=fluidd&state=fixture'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  history.replaceState(null, '', '/')
})

async function landing (token = 'expired', canUsePasskeys = true, calls?: string) {
  const state = new AccountsFake()
  state.accounts.push({ ...remembered(1), verified: true, password: '', passkeys: [], twoStep: false })
  state.limits['POST /v1/auth/magic-link/resend'] = { remaining: 0, retry_after_s: 90 }
  vi.stubGlobal('PublicKeyCredential', canUsePasskeys ? class {} : undefined)
  const push = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    const response = await answer(state, path, init)
    // What the server's own client list calls this product.
    return calls && path.endsWith('/magic-link/info') ? new Response(JSON.stringify({ ...await response.json(), client_name: calls }), response) : response
  }))
  history.replaceState(null, '', '/link#token=' + token + '&continue=' + encodeURIComponent(target))
  const page = mount(Link as unknown as ComponentOptions<Vue>, { mocks: { $router: { push } }, stubs: ['ArtPanel'] })
  await settle()
  return { state, page, push }
}

it('the masked landing uses the done scene and waits for Continue before redeeming', async () => {
  const { state, page } = await landing('good')
  try {
    expect(location.hash).toBe('')
    expect(page.get('artpanel-stub').attributes('step')).toBe('done')
    expect(state.seen).toEqual(['POST /v1/auth/magic-link/info'])
    expect(page.text()).not.toContain(state.accounts[0].email)
    await button(page, 'Continue').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe("You're signed in to Muon3D Print")
    expect(state.seen).toContain('POST /v1/auth/magic-link/redeem')
    expect(page.find('.product__name').exists()).toBe(false)
  } finally { page.destroy() }
})

it('names this product itself, whatever older name the server still sends', async () => {
  const { page } = await landing('good', true, 'Muon3D Fluidd')
  try {
    expect(page.html()).not.toContain('Fluidd')
    await button(page, 'Continue').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe("You're signed in to Muon3D Print")
  } finally { page.destroy() }
})

it('uses the server wait, resets on a repeated wait of the same length and sends one new link', async () => {
  const { state, page } = await landing()
  try {
    vi.useFakeTimers()
    expect(page.get('artpanel-stub').attributes('step')).toBe('error')
    const resend = async () => {
      await button(page, 'Send a new link').trigger('click')
      await vi.advanceTimersByTimeAsync(0)
    }
    const ring = () => page.get('.link-wait-art')
    await resend()
    expect(page.get('h1').text()).toBe('Too many sign-in links')
    expect(ring().attributes('aria-hidden')).toBe('true')
    expect(ring().get('text').text()).toBe('1:30')
    expect(page.get('[aria-describedby=link-limit-wait]').attributes('aria-disabled')).toBe('true')
    await vi.advanceTimersByTimeAsync(45000)
    expect(ring().get('text').text()).toBe('0:45')
    expect(ring().get('.wait-progress').attributes('stroke-dashoffset')).toBe('50')
    expect(page.get('#link-limit-wait').text()).toBe('0:45')
    await vi.advanceTimersByTimeAsync(45000)
    await resend()
    expect(ring().get('text').text()).toBe('1:30')
    expect(page.get('[aria-describedby=link-limit-wait]').attributes('aria-disabled')).toBe('true')
    state.limits['POST /v1/auth/magic-link/resend'].remaining = 1
    await vi.advanceTimersByTimeAsync(90000)
    await resend()
    expect(page.text()).toContain("We've sent a new link")
    expect(page.find('.link-wait-art').exists()).toBe(false)
    expect(state.seen.filter(call => call.endsWith('/resend'))).toHaveLength(3)
  } finally { page.destroy() }
})

it.each(['password', 'passkey'])('from a masked link the %s action carries only the checked return and the requested method', async method => {
  const { page, push } = await landing()
  try {
    await button(page, 'Send a new link').trigger('click')
    await settle()
    await button(page, method === 'password' ? 'Use your password' : 'Sign in with a passkey').trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'SignIn', params: { method }, query: { return: target } })
  } finally { page.destroy() }
})

it('offers password and a timed resend without passkey support', async () => {
  const { page } = await landing('used', false)
  try {
    await button(page, 'Send a new link').trigger('click')
    await settle()
    expect(page.text()).not.toContain('Sign in with a passkey')
    expect(button(page, 'Use your password').exists()).toBe(true)
    expect(page.text()).toContain('New link in')
  } finally { page.destroy() }
})

it('starts password sign-in at the empty email field when the landing page only had a masked address', async () => {
  const state = new AccountsFake()
  state.known = [remembered(2)]
  const { page } = await signInPage(state, { return: target }, undefined, { method: 'password' })
  try {
    expect(page.get('h1').text()).toBe('Enter your email')
    expect(page.get<HTMLInputElement>('#accounts-signin-email').element.value).toBe('')
    expect(page.find('.provider-grid').exists()).toBe(false)
    await page.get('#accounts-signin-email').setValue(remembered(1).email)
    await page.get('form').trigger('submit')
    expect(page.get('h1').text()).toBe('Enter your password')
    expect(page.get('.account-chip__email').text()).toBe(remembered(1).email)
  } finally { page.destroy() }
})

it('starts the browser passkey sheet for a local choice, never for a method in a URL', async () => {
  const state = new AccountsFake()
  const first = await signInPage(state, { method: 'passkey' })
  try { expect(state.seen).not.toContain('POST /v1/auth/passkey/options') } finally { first.page.destroy() }
  const { page } = await signInPage(state, { return: target }, undefined, { method: 'passkey' })
  try {
    expect(state.seen.filter(call => call === 'POST /v1/auth/passkey/options')).toHaveLength(1)
    expect(state.seen).not.toContain('POST /v1/auth/magic-link/redeem')
  } finally { page.destroy() }
})

it('the same wait ring and alternative actions work for a request at sign-in', async () => {
  const state = new AccountsFake()
  state.limits['POST /v1/auth/magic-link'] = { remaining: 0, retry_after_s: 299 }
  const { page, button } = await signInPage(state)
  try {
    await page.get('#accounts-signin-email').setValue(remembered(1).email)
    await page.get('form').trigger('submit')
    await button('Email me a sign-in link instead').trigger('click')
    await settle()
    expect(page.get('.link-wait-art text').text()).toBe('4:59')
    await button('Use your password').trigger('click')
    expect(page.get('h1').text()).toBe('Enter your password')
    expect(page.find('.link-wait-art').exists()).toBe(false)
    expect(page.get('.account-chip__email').text()).toBe(remembered(1).email)
  } finally { page.destroy() }
})

it('returns from a spent email handoff to a fresh sign-in for the same client', async () => {
  const { page, push } = await landing('good')
  try {
    await button(page, 'Continue').trigger('click')
    await settle()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })))
    await button(page, 'Open Muon3D Print').trigger('click')
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith({
      name: 'SignIn', params: { continueTo: target }, query: { error: 'handoff_expired' }
    }))
  } finally { page.destroy() }
})

it.each([401, 409, 429])('responds to a cancelled link reset answer %i', async status => {
  const { setCancelTicket, clearCancelState } = await import('../services/link-cancel')
  const { default: LinkCancelled } = await import('../views/LinkCancelled.vue')
  const push = vi.fn()
  setCancelTicket('•', '', target)
  const post = vi.fn(async () => Response.json({ code: status === 409 ? 'reset_restart_required' : 'ticket_invalid' }, {
    status, headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '90' }
  }))
  vi.stubGlobal('fetch', post)
  const page = mount(LinkCancelled as unknown as ComponentOptions<Vue>, { mocks: { $router: { push } }, stubs: ['ArtPanel'] })
  try {
    vi.useFakeTimers()
    const send = () => button(page, 'Reset your password').trigger('click')
    await send()
    await vi.advanceTimersByTimeAsync(0)
    if (status === 429) {
      expect(page.text()).toContain('1:30')
      await send()
      expect(post).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(90000)
      await send()
      expect(post).toHaveBeenCalledTimes(2)
      expect(push).not.toHaveBeenCalled()
    } else {
      expect(push).toHaveBeenCalledWith({ name: 'SignIn', params: { continueTo: target }, query: { reset: '1' } })
    }
  } finally {
    page.destroy()
    clearCancelState()
  }
})
