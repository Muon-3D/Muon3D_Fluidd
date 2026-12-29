import { describe, expect, it, vi } from 'vitest'
import { toastState } from '../ui/toast'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import { memberPage, memberState, problem } from './member-fixture'
import { answer, button } from './sign-in-fixture'

vi.hoisted(() => {
  vi.stubEnv('VITE_ACCOUNTS_PHONE_APPROVAL', 'true')
})

function phones (count = 2, authenticator = true) {
  const state = memberState()
  state.phoneApproval = {
    now: () => Date.now(),
    approvers: Array.from({ length: count }, (_, i) => ({
      id: 'phone/' + i,
      name: 'Phone ' + String.fromCharCode(65 + i),
      app: 'Muon app',
      created_at: 1234,
      last_used_at: i ? null : Math.floor(Date.now() / 1000 - 120)
    })),
    authenticator,
    enabled: count > 0
  }
  return state
}

const open = '[data-tid="approvers-open"]'
const phone = '[data-tid="approver-card"]'
const menu = '[data-tid="approver-menu"]'
const toggle = '[role="switch"][aria-label="Approve sign-ins in the app"]'
const endpoint = '/v1/me/approvers'
const first = endpoint + '/phone%2F0'

async function panel (state = phones(), refuse = false) {
  const result = await memberPage(AccountSecurityPage, state, path => {
    if (path === first && refuse) return problem(409, 'last_step')
  })
  await result.page.get(open).trigger('click')
  await result.settle()
  return result
}

describe('Phones that approve sign-ins (6.2a)', () => {
  it('keeps the ordinary security page when the account has no phone settings', async () => {
    const { page } = await memberPage(AccountSecurityPage)
    expect(page.find(open).exists()).toBe(false)
    expect(page.text()).toContain('Passkeys')
  })

  it('shows the app and dates, the order of second steps, enrolment guidance and a way back', async () => {
    const { page } = await panel()
    expect(page.findAll(phone)).toHaveLength(2)
    expect(page.get(phone).text()).toContain('Phone A · Muon app')
    expect(page.get(phone).text()).toContain('last used 2 min ago')
    expect(page.text()).toContain('last used not yet')
    expect(page.text()).toContain('Add a phone by signing in to the MUON3D app')
    expect(page.text()).toMatch(/First choice.*match a number.*2 phones.*Authenticator app.*Recovery codes.*8 left/i)
    expect(page.find('[data-tid="passkey-card"]').exists()).toBe(false)
    await button(page, 'Add a phone').trigger('click')
    expect(page.get('[role="dialog"]').text()).toContain('MUON3D app')
    await button(page, 'Done').trigger('click')
    await page.get('[data-tid="approvers-back"]').trigger('click')
    expect(page.text()).toContain('Passkeys')
  })

  it('opens the configured authenticator and explains how to use a saved recovery code', async () => {
    const { page } = await panel()
    await page.get('[data-tid="approvers-authenticator"]').trigger('click')
    expect(page.get('[role="dialog"]').text()).toContain('Two-step verification is on')
    await button(page, 'Close').trigger('click')
    await page.get('[data-tid="approvers-recovery"]').trigger('click')
    expect(page.get('[role="dialog"]').text()).toContain('8 left.')
    expect(page.get('[role="dialog"]').text()).toContain('Each works once')
  })

  it('renames after confirmation and reloads the reported display name', async () => {
    const { page, calls, settle, fetch } = await panel()
    await page.get(menu).trigger('click')
    await button(page, 'Rename').trigger('click')
    await page.get('#approver-name').setValue('   ')
    await button(page, 'Save').trigger('click')
    expect(calls(first)).toHaveLength(0)
    await page.get('#approver-name').setValue('  Device C  ')
    await button(page, 'Save').trigger('click')
    await settle()
    expect(calls(first)[0].method).toBe('PATCH')
    expect(JSON.parse(String(calls(first)[0].body))).toEqual({ name: 'Device C' })
    expect(fetch.mock.calls.map(([path]) => path).filter(path => path === '/v1/me' || path === first))
      .toEqual(['/v1/me', '/v1/me', first, '/v1/me'])
    expect(page.get(phone).text()).toContain('Device C · Muon app')
  })

  it('asks before removing and leaves the list alone on cancel', async () => {
    const { page, calls, settle } = await panel()
    await page.get(menu).trigger('click')
    await button(page, 'Remove').trigger('click')
    expect(page.get('[role="alertdialog"]').text()).toContain('signs it out')
    await button(page, 'Cancel').trigger('click')
    expect(calls(first)).toHaveLength(0)
    await page.get(menu).trigger('click')
    await button(page, 'Remove').trigger('click')
    await button(page, 'Remove phone').trigger('click')
    await settle()
    expect(calls(first)[0].method).toBe('DELETE')
    expect(page.findAll(phone)).toHaveLength(1)
    expect(page.get(phone).text()).toContain('Phone B')
  })

  it('retains the device when the server declines a change', async () => {
    const { page, settle } = await panel(phones(), true)
    await page.get(menu).trigger('click')
    await button(page, 'Remove').trigger('click')
    await button(page, 'Remove phone').trigger('click')
    await settle()
    expect(page.findAll(phone)).toHaveLength(2)
    expect(toastState.items[0].kind).toBe('error')
  })

  it('protects the last second step in both the page and the fixture', async () => {
    const { page, state, calls } = await panel(phones(1, false))
    expect(page.get(toggle).attributes('aria-disabled')).toBe('true')
    await page.get(menu).trigger('click')
    expect(button(page, 'Remove').attributes('disabled')).toBeDefined()
    expect(calls(first)).toHaveLength(0)
    expect(answer(state, first, { method: 'DELETE' }).status).toBe(409)
    expect(answer(state, endpoint, { method: 'PUT', body: JSON.stringify({ enabled: false }) }).status).toBe(409)
  })

  it('updates the fake sign-in choice and disables writes offline', async () => {
    const { page, state, context, calls, settle } = await panel()
    await page.get(toggle).trigger('click')
    await settle()
    expect(calls(endpoint)[0].method).toBe('PUT')
    expect(page.get(toggle).attributes('aria-checked')).toBe('false')
    expect(state.phoneApproval!.enabled).toBe(false)
    const signIn = () => answer(state, '/v1/auth/sign-in', { method: 'POST', body: JSON.stringify(state.signedIn) })
    expect((await signIn().json()).app_approval).toBeUndefined()
    await page.get(toggle).trigger('click')
    await settle()
    expect((await signIn().json()).app_approval).toBeDefined()
    context.online.value = false
    await page.vm.$nextTick()
    expect(page.get(toggle).attributes('aria-disabled')).toBe('true')
    expect(page.get(menu).attributes('disabled')).toBeDefined()
  })

  it('keeps adding available but the switch off with no phones', async () => {
    const { page } = await panel(phones(0))
    expect(page.findAll(phone)).toHaveLength(0)
    expect(page.get(toggle).attributes('aria-checked')).toBe('false')
    expect(page.get(toggle).attributes('aria-disabled')).toBe('true')
    expect(button(page, 'Add a phone').exists()).toBe(true)
  })
})
