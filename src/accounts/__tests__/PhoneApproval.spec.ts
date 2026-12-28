import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { AccountsFake } from '../../../e2e/fakes/accounts'
import router from '../router'
import { answer, button, remembered, settle } from './sign-in-fixture'

vi.hoisted(() => {
  vi.stubEnv('VITE_ACCOUNTS_PHONE_APPROVAL', 'true')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function phonePage (details?: unknown) {
  const state = new AccountsFake()
  const account = { ...remembered(1), password: '•'.repeat(12), twoStep: true, verified: true, passkeys: [] }
  state.phoneApproval = { now: () => Date.now() }
  state.accounts.push(account)
  answer(state, '/v1/auth/sign-in', { method: 'POST', body: JSON.stringify(account) })
  const fetch = vi.fn(async (path: string, init: RequestInit) =>
    details && path === '/__approval/request' ? Response.json(details) : answer(state, path, init))
  vi.stubGlobal('fetch', fetch)
  const { route } = router.resolve('/__approval')
  expect(route.name).toBe('PhoneApproval')
  const load = route.matched[0].components.default as unknown as () => Promise<{ default: ComponentOptions<Vue> }>
  const page = mount((await load()).default)
  await settle()
  return { page, account, state, fetch }
}

it('has three distinct choices, shows the request details and enables approval only for the match', async () => {
  const { page, state, account, fetch } = await phonePage()
  try {
    expect(page.get('h1').text()).toBe('Approve this sign-in?')
    expect(page.text()).toContain(account.email)
    expect(page.text()).toContain('Chrome on Windows')
    expect(page.text()).toContain('(approximate)')
    expect(page.text()).toContain('Time')
    const approve = button(page, 'Approve')
    expect(approve.attributes('disabled')).toBeDefined()
    expect(page.findAll('button[aria-pressed]').wrappers.map(w => w.text())).toEqual(['12', '47', '83'])
    await button(page, '12').trigger('click')
    await settle()
    expect(approve.attributes('disabled')).toBeDefined()
    expect(state.approval?.state).toBe('pending')
    await button(page, '47').trigger('click')
    await settle()
    expect(button(page, '47').attributes('aria-pressed')).toBe('true')
    expect(approve.attributes('disabled')).toBeUndefined()
    await approve.trigger('click')
    await approve.trigger('click')
    await settle()
    expect(state.approval?.state).toBe('approved')
    expect(page.get('h1').text()).toBe('Sign-in approved')
    expect(fetch.mock.calls.filter(([path]) => path === '/__approval/decision')).toHaveLength(1)
    expect(state.signedIn).toBeUndefined()
  } finally { page.destroy() }
})

it('denies without a number and offers the password change step', async () => {
  const { page, state } = await phonePage()
  try {
    expect(page.text()).toContain('change your password')
    await button(page, 'Deny').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe('Sign-in denied')
    expect(page.get('a').attributes('href')).toBe('/signin?reset=1')
    expect(state.approval?.state).toBe('denied')
    expect(page.find('button').exists()).toBe(false)
  } finally { page.destroy() }
})

it('does not show success when the request changes after a match', async () => {
  const { page, state } = await phonePage()
  try {
    await button(page, '47').trigger('click')
    await settle()
    answer(state, '/v1/auth/mfa/approval/resend', {
      method: 'POST', body: JSON.stringify({ mfa_token: state.approval!.token })
    })
    await button(page, 'Approve').trigger('click')
    await settle()
    expect(page.get('[role=alert]').text()).toContain('request')
    expect(page.find('button[aria-pressed]').exists()).toBe(false)
    expect(state.approval?.state).toBe('pending')
  } finally { page.destroy() }
})

it.each([{}, { id: 'test', choices: ['12', '12', '12'] }])('has no decision controls without a current, complete request', async details => {
  const { page } = await phonePage(details)
  try {
    expect(page.get('[role=alert]').text()).toContain('request')
    expect(page.find('button').exists()).toBe(false)
  } finally { page.destroy() }
})

it('ignores a late match for a number that is no longer selected', async () => {
  const { page, fetch } = await phonePage()
  let reply!: (value: Response) => void
  fetch.mockImplementationOnce(() => new Promise(resolve => { reply = resolve }))
  try {
    await button(page, '47').trigger('click')
    await button(page, '12').trigger('click')
    await settle()
    reply(Response.json({ matches: true }))
    await settle()
    expect(button(page, '12').attributes('aria-pressed')).toBe('true')
    expect(button(page, '47').attributes('aria-pressed')).toBe('false')
    expect(button(page, 'Approve').attributes('disabled')).toBeDefined()
  } finally { page.destroy() }
})

it('clears the pending decision if the phone preview is left', async () => {
  const { page } = await phonePage()
  try {
    window.dispatchEvent(new Event('pagehide'))
    await settle()
    expect(page.get('[role=alert]').text()).toContain('request')
    expect(page.find('button').exists()).toBe(false)
  } finally { page.destroy() }
})
