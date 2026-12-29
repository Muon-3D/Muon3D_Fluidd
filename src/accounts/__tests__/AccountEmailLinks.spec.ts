import { describe, expect, it, vi } from 'vitest'
import { takeDoneNotice } from '../services/notices'
import { toastState } from '../ui/toast'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import { memberPage, memberState, problem } from './member-fixture'

const selector = '[data-tid="email-links-switch"]'
const endpoint = '/v1/me/sign-in-options'

describe('Emailed sign-in links (6.2)', () => {
  it.each([true, false])('changes %s only when the account has been refreshed', async on => {
    const state = memberState()
    state.emailLinks = on
    const { page, calls, settle, fetch } = await memberPage(AccountSecurityPage, state)
    const toggle = page.get(selector)
    expect(toggle.attributes('aria-checked')).toBe(String(on))
    await toggle.trigger('click')
    expect(toggle.attributes('aria-disabled')).toBe('true')
    expect(toggle.attributes('aria-checked')).toBe(String(on))
    await toggle.trigger('click')
    await settle()
    expect(calls(endpoint)).toHaveLength(1)
    expect(calls(endpoint)[0].method).toBe('PUT')
    expect(JSON.parse(String(calls(endpoint)[0].body))).toEqual({ email_links: !on })
    expect(fetch.mock.calls.map(([path]) => path).filter(path => path === '/v1/me' || path === endpoint))
      .toEqual(['/v1/me', '/v1/me', endpoint, '/v1/me'])
    expect(toggle.attributes('aria-checked')).toBe(String(!on))
    expect(toggle.attributes('aria-disabled')).toBeUndefined()
    expect(toastState.items[0].kind).toBe('success')
  })

  it('uses the account confirmation, respects cancellation and can retry', async () => {
    const state = memberState()
    state.emailLinks = true
    const { page, context, calls, settle } = await memberPage(AccountSecurityPage, state, (path, init) => {
      if (path === endpoint && !JSON.parse(String(init.body)).code) return problem(403, 'confirm', { reauth_required: true })
    })
    const toggle = page.get(selector)
    await toggle.trigger('click')
    await settle()
    expect(context.reauth.value.open).toBe(true)
    context.cancelReauth()
    await settle()
    expect(calls(endpoint)).toHaveLength(1)
    expect(toggle.attributes('aria-checked')).toBe('true')
    expect(toastState.items).toHaveLength(0)
    await toggle.trigger('click')
    await settle()
    context.submitReauth({ code: '•' })
    await settle()
    expect(JSON.parse(String(calls(endpoint)[2].body))).toEqual({ email_links: false, code: '•' })
    expect(toggle.attributes('aria-checked')).toBe('false')
  })

  it('hides an unadvertised setting and never posts offline or without another method', async () => {
    const state = memberState()
    state.emailLinks = undefined
    state.signedIn!.passkeys = []
    state.signedIn!.password = ''
    const { page, context, calls, settle } = await memberPage(AccountSecurityPage, state)
    expect(page.find(selector).exists()).toBe(false)
    expect(page.text()).not.toContain('Unavailable')
    state.emailLinks = true
    await context.refreshMe()
    await settle()
    const toggle = page.get(selector)
    expect(toggle.attributes('aria-disabled')).toBe('true')
    expect(page.text()).toContain('Add a passkey or a password first')
    await toggle.trigger('click')
    state.signedIn!.password = '•'
    context.online.value = false
    await context.refreshMe()
    await settle()
    expect(toggle.attributes('aria-disabled')).toBe('true')
    await toggle.trigger('click')
    await settle()
    expect(calls(endpoint)).toHaveLength(0)
  })

  it('follows the sign-in path if the server ends the session', async () => {
    const go = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign: go })
    const { page, settle } = await memberPage(AccountSecurityPage, memberState(), path => {
      if (path === endpoint) return Response.json({ ok: true, email_links: false, signed_out: true })
    })
    await page.get(selector).trigger('click')
    await settle()
    expect(go).toHaveBeenCalledWith(expect.stringMatching(/^\/signin\?/))
    expect(localStorage.getItem('muon.accounts.token')).toBeNull()
    expect(takeDoneNotice()?.text).toContain('Emailed sign-in links')
  })

  it('does not announce a change if the server kept the previous choice', async () => {
    const { page, settle } = await memberPage(AccountSecurityPage, memberState(), path => {
      if (path === endpoint) return Response.json({ ok: true, email_links: true })
    })
    await page.get(selector).trigger('click')
    await settle()
    expect(page.get(selector).attributes('aria-checked')).toBe('true')
    expect(toastState.items[0].kind).toBe('error')
  })

  it.each([409, 404, 500])('retains the server value when saving returns %s', async status => {
    const state = memberState()
    state.emailLinks = true
    const { page, calls, settle, fetch } = await memberPage(AccountSecurityPage, state, path => {
      if (path === endpoint) return problem(status, status === 409 ? 'last_sign_in_method' : 'unavailable')
    })
    const toggle = page.get(selector)
    const control = toggle.element
    await toggle.trigger('click')
    await settle()
    expect(calls(endpoint)).toHaveLength(1)
    expect(control.getAttribute('aria-checked')).toBe('true')
    if (status === 404) {
      expect(page.find(selector).exists()).toBe(false)
      expect(toastState.items).toHaveLength(0)
      return
    }
    expect(toastState.items[0].kind).toBe('error')
    if (status === 409) {
      expect(toastState.items[0].text).toContain('Add a passkey or a password first')
      expect(fetch.mock.calls.map(([path]) => path).filter(path => path === '/v1/me' || path === endpoint))
        .toEqual(['/v1/me', '/v1/me', endpoint, '/v1/me'])
    }
  })
})
