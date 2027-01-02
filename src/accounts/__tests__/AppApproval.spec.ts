import { afterEach, expect, it, vi } from 'vitest'
import { clearPendingSession } from '../services/session'
import { answer, passwordChallenge } from './sign-in-fixture'

vi.hoisted(() => {
  vi.stubEnv('VITE_ACCOUNTS_PHONE_APPROVAL', 'true')
})

afterEach(() => {
  clearPendingSession()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const poll = '/v1/auth/mfa/approval'
const tick = () => vi.advanceTimersByTimeAsync(0)

it('shows the full account, a two-minute countdown and a number, then waits for Continue', async () => {
  const { state, page, button, go } = await passwordChallenge()
  try {
    expect(page.get('h1').text()).toBe('Approve on your phone')
    expect(page.get('.account-chip__email').text()).toBe(state.accounts[0].email)
    expect(page.get('artpanel-stub').attributes('step')).toBe('code')
    expect(page.get('.approval-number b').text()).toBe('47')
    expect(page.text()).toContain('Waiting for approval')
    expect(page.text()).toContain('2:00')
    expect(page.html()).not.toContain(state.approval!.token)
    expect(JSON.stringify(history.state)).not.toContain(state.approval!.token)
    await vi.advanceTimersByTimeAsync(1500)
    expect(page.text()).toContain('1:59')
    expect(state.seen.filter(call => call.endsWith(poll))).toHaveLength(1)
    const decision = { id: state.approval!.id, decision: 'approve', number: '47' }
    answer(state, '/__approval/decision', { method: 'POST', body: JSON.stringify(decision) })
    await vi.advanceTimersByTimeAsync(3000)
    expect(page.get('h1').text()).toBe('Approved on your phone')
    expect(page.get('artpanel-stub').attributes('step')).toBe('done')
    expect(page.text()).toContain('Approved on your iPhone at')
    expect(page.text()).toContain('Chrome on Windows')
    expect(page.get('a[href="/account/sessions"]').text()).toBe('Devices & sessions')
    expect(go).not.toHaveBeenCalled()
    expect(state.seen).not.toContain('POST /v1/handoff')
    const done = button('Continue to Muon3D Print')
    await done.trigger('click')
    await done.trigger('click')
    await vi.dynamicImportSettled()
    await tick()
    expect(go).toHaveBeenCalledOnce()
    expect(state.seen.filter(call => call === 'POST /v1/handoff')).toHaveLength(1)
    expect(go).toHaveBeenCalledWith('/handoff?code=fixture-handoff&next=%2Faccount')
    expect(state.seen).not.toContain('POST /v1/auth/mfa')
  } finally { page.destroy() }
})

it('cancels pending work on the alternatives screen and can send again with a new number', async () => {
  const { state, page, button } = await passwordChallenge({ hasPasskey: true })
  try {
    await button('Use another way').trigger('click')
    expect(page.get('h1').text()).toBe('Use another way')
    expect(page.get('artpanel-stub').attributes('step')).toBe('choose')
    const methods = page.findAll('.approval-method')
    expect(methods.wrappers.map(row => row.get('b').text())).toEqual(['Approve in the MUON3D app', 'Passkey', 'Authenticator app code', 'Recovery code'])
    expect(page.text()).toContain('Recommended')
    expect(page.text()).toContain('Lost your phone?')
    await vi.advanceTimersByTimeAsync(3000)
    expect(state.seen).not.toContain('POST ' + poll)
    await methods.at(0).trigger('click')
    await tick()
    expect(page.get('.approval-number b').text()).toBe('12')
    expect(state.seen).toContain('POST ' + poll + '/resend')
    await button('Send the request again').trigger('click')
    await tick()
    expect(page.get('.approval-number b').text()).toBe('47')
    await vi.advanceTimersByTimeAsync(1500)
    expect(state.seen.filter(c => c.endsWith(poll))).toHaveLength(1)
  } finally { page.destroy() }
})

it.each(['code', 'recovery'])('offers the existing %s entry with the same challenge, without a passkey if absent', async method => {
  const { page, state, button, go } = await passwordChallenge()
  try {
    await button('Use another way').trigger('click')
    const rows = page.findAll('.approval-method')
    expect(rows.length).toBe(3)
    await rows.at(method === 'code' ? 1 : 2).trigger('click')
    if (method === 'code') {
      expect(page.get('h1').text()).toBe('Enter your authenticator code')
      page.findComponent({ name: 'CodeBoxes' }).vm.$emit('complete', '123456')
    } else {
      expect(page.get('h1').text()).toBe('Enter a recovery code')
      await page.get('#accounts-recovery-code').setValue('ABCD-1234')
      await page.get('form').trigger('submit')
    }
    await vi.advanceTimersByTimeAsync(5000)
    expect(go).toHaveBeenCalledOnce()
    expect(state.seen).toContain('POST /v1/auth/mfa')
    expect(state.seen).not.toContain('POST ' + poll)
  } finally { page.destroy() }
})

it('choosing passkey leaves the pending attempt and starts normal passkey sign-in', async () => {
  const { page, state, button } = await passwordChallenge({ hasPasskey: true })
  try {
    await button('Use another way').trigger('click')
    await page.findAll('.approval-method').at(1).trigger('click')
    await vi.advanceTimersByTimeAsync(2000)
    expect(state.seen).toContain('POST /v1/auth/passkey/options')
    expect(state.seen).not.toContain('POST ' + poll)
    expect(state.seen).not.toContain('POST /v1/handoff')
  } finally { page.destroy() }
})

it('a denial offers a fresh start and closes every other option', async () => {
  const { state, page, button, go } = await passwordChallenge()
  try {
    state.approval!.state = 'denied'
    await vi.advanceTimersByTimeAsync(6000)
    expect(page.text()).toContain('Sign-in denied')
    expect(page.text()).not.toContain('Use another way')
    expect(button('Back to sign-in').exists()).toBe(true)
    expect(page.find('.approval-number').exists()).toBe(false)
    expect(state.seen.filter(call => call.endsWith(poll))).toHaveLength(1)
    expect(go).not.toHaveBeenCalled()
  } finally { page.destroy() }
})

it('expires a waiting request after two minutes and ignores a late response', async () => {
  let release!: (r: Response) => void
  let signal: AbortSignal | null | undefined
  const { page, go, button } = await passwordChallenge({
    reply: async (state, path, init) => {
      if (path !== poll) return answer(state, path, init)
      signal = init!.signal
      return new Promise(resolve => { release = resolve })
    }
  })
  try {
    await vi.advanceTimersByTimeAsync(120000)
    expect(signal?.aborted).toBe(true)
    expect(page.text()).toContain('The request expired')
    expect(page.find('.approval-number').exists()).toBe(false)
    release(Response.json({ state: 'approved', session: { token: 'fixture', account: { name: '', email: '' } } }))
    await tick()
    expect(go).not.toHaveBeenCalled()
    expect(button('Use another way').exists()).toBe(true)
    await vi.advanceTimersByTimeAsync(180000)
    await button('Send the request again').trigger('click')
    expect(page.get('h1').text()).toBe('Enter your password')
    expect(page.text()).toContain('That took too long')
  } finally { page.destroy() }
})

it.each(['pagehide', 'destroy', 'fallback'])('aborts an outstanding check on %s', async action => {
  let signal: AbortSignal | null | undefined
  const { page, button } = await passwordChallenge({
    reply: async (state, path, init) => {
      if (path !== poll) return answer(state, path, init)
      signal = init!.signal
      return new Promise(() => {})
    }
  })
  try {
    await vi.advanceTimersByTimeAsync(1500)
    expect(signal?.aborted).toBe(false)
    if (action === 'fallback') await button('Use another way').trigger('click')
    if (action === 'pagehide') window.dispatchEvent(new Event('pagehide'))
    if (action === 'destroy') page.destroy()
    expect(signal?.aborted).toBe(true)
  } finally { if (action !== 'destroy') page.destroy() }
})

it.each([{}, { number: '1', expires_at: 9000000000 }, { number: '12', expires_at: 1 }])('keeps codes for incomplete or expired offers', async offer => {
  const { page } = await passwordChallenge({
    reply: async (state, path, init) => path === '/v1/auth/sign-in'
      ? Response.json({ mfa_token: 'fixture', app_approval: offer }, { status: 403 })
      : answer(state, path, init)
  })
  try { expect(page.get('h1').text()).toBe('Enter your authenticator code') } finally { page.destroy() }
})

it.each<Record<string, string>>([{ client: 'admin', other: '1' }, { client: 'fluidd', prompt: 'login' }])('keeps codes for staff and step-up requests', async query => {
  const { page } = await passwordChallenge({ query })
  try { expect(page.get('h1').text()).toBe('Enter your authenticator code') } finally { page.destroy() }
})

it.each([{ state: 'approved' }, { state: 'unknown' }, { state: 'approved', session: { token: 'fixture', account: {} } }])('requires a complete approval response', async body => {
  const { page, go, button } = await passwordChallenge({
    reply: async (state, path, init) => path === poll ? Response.json(body) : answer(state, path, init)
  })
  try {
    await vi.advanceTimersByTimeAsync(1500)
    expect(page.get('[role=alert]').text()).toContain('couldn’t check')
    expect(go).not.toHaveBeenCalled()
    expect(button('Use another way').exists()).toBe(true)
  } finally { page.destroy() }
})

it('keeps a leading zero and caps the clock without inventing phone or location details', async () => {
  const { page } = await passwordChallenge({
    reply: async (state, path, init) => path === '/v1/auth/sign-in'
      ? Response.json({ mfa_token: 'fixture', app_approval: { number: '07', expires_at: Date.now() / 1000 + 600 } }, { status: 403 })
      : answer(state, path, init)
  })
  try {
    expect(page.get('.approval-number b').text()).toBe('07')
    expect(page.text()).toContain('2:00')
    expect(page.text()).toContain('on your phone')
    expect(page.text()).not.toContain('Sent ')
    expect(page.text()).not.toContain('iPhone')
  } finally { page.destroy() }
})

it('a failed resend keeps alternate methods available and never resumes the previous timer', async () => {
  const { page, state, button } = await passwordChallenge({
    reply: async (state, path, init) => path === poll + '/resend' ? Response.json({}) : answer(state, path, init)
  })
  try {
    await button('Send the request again').trigger('click')
    await vi.advanceTimersByTimeAsync(5000)
    expect(page.get('[role=alert]').text()).toContain('couldn’t send')
    expect(page.find('.approval-number').exists()).toBe(false)
    expect(state.seen).not.toContain('POST ' + poll)
    await button('Use another way').trigger('click')
    expect(page.get('h1').text()).toBe('Use another way')
  } finally { page.destroy() }
})
