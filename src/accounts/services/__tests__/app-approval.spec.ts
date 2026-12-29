import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AccountsFake } from '../../../../e2e/fakes/accounts'
import { answer, remembered } from '../../__tests__/sign-in-fixture'

const account = { ...remembered(1), password: '•'.repeat(12), twoStep: true, verified: true, passkeys: [] }
const now = Date.UTC(2026, 0, 1, 12)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function fixture () {
  const state = new AccountsFake()
  state.accounts.push(account)
  state.phoneApproval = { now: () => Date.now() }
  const post = (path: string, body: unknown) => answer(state, path, { method: 'POST', body: JSON.stringify(body) })
  const signIn = () => post('/v1/auth/sign-in', account).json()
  const request = () => answer(state, '/__approval/request').json()
  const poll = (token: string) => post('/v1/auth/mfa/approval', { mfa_token: token })
  const decide = (id: string, decision: string, number?: string) => post('/__approval/decision', { id, decision, number })
  const challenge = await signIn()
  return { state, challenge, post, signIn, request, poll, decide }
}

it('keeps the default sign-in fake on codes and offers no phone request', async () => {
  const state = new AccountsFake()
  state.accounts.push(account)
  const challenge = await answer(state, '/v1/auth/sign-in', { method: 'POST', body: JSON.stringify(account) }).json()
  expect(challenge.mfa_required).toBe(true)
  expect(challenge.app_approval).toBeUndefined()
  expect(answer(state, '/__approval/request').ok).toBe(false)
})

it('keeps the offered number on the computer and returns a session only to its matching poll', async () => {
  const { state, challenge, poll, request, decide, post } = await fixture()
  expect(challenge.app_approval).toMatchObject({ number: '47', expires_at: now / 1000 + 120 })
  const phone = await request()
  expect(phone.choices).toEqual(['12', '47', '83'])
  expect(phone.email).toBe(account.email)
  expect(phone.number).toBeUndefined()
  expect(JSON.stringify(phone)).not.toContain(challenge.mfa_token)
  expect((await poll('other')).ok).toBe(false)
  expect(await (await poll(challenge.mfa_token)).json()).toEqual({ state: 'pending' })
  expect(await post('/__approval/match', { id: phone.id, number: '12' }).json()).toEqual({ matches: false })
  expect(decide(phone.id, 'approve', '12').ok).toBe(false)
  expect(await post('/__approval/match', { id: phone.id, number: '47' }).json()).toEqual({ matches: true })
  expect(await decide(phone.id, 'approve', '47').json()).toEqual({ ok: true })
  expect(state.signedIn).toBeUndefined()
  expect(decide(phone.id, 'deny').ok).toBe(false)
  expect(await (await poll(challenge.mfa_token)).json()).toMatchObject({ state: 'approved', session: { account: { email: account.email } } })
  expect(state.signedIn?.email).toBe(account.email)
  expect((await poll(challenge.mfa_token)).ok).toBe(false)
  expect(post('/v1/auth/mfa', { mfa_token: challenge.mfa_token, code: '123456' }).ok).toBe(false)
})

it('lists the browser in Devices & sessions once the computer receives its approval', async () => {
  const { state, challenge, poll, request, decide } = await fixture()
  const previous = { id: 'older', device_label: 'Other browser', current: true }
  state.sessions = [previous]
  const phone = await request()
  expect(decide(phone.id, 'approve', '47').ok).toBe(true)
  expect((await poll('other')).ok).toBe(false)
  expect(state.sessions).toEqual([previous])
  vi.advanceTimersByTime(3000)
  expect((await poll(challenge.mfa_token)).ok).toBe(true)
  expect((await poll(challenge.mfa_token)).ok).toBe(false)
  const list = () => answer(state, '/v1/me/sessions').json()
  const { sessions } = await list()
  expect(sessions).toHaveLength(2)
  expect(sessions[0]).toMatchObject({
    current: true,
    kind: 'browser',
    device_label: phone.browser,
    place: phone.place,
    created_at: now / 1000,
    last_used_at: now / 1000 + 3
  })
  expect(sessions[1]).toEqual({ ...previous, current: false })
  expect(JSON.stringify(sessions)).not.toContain(challenge.mfa_token)
  expect(answer(state, '/v1/me/sessions?scope=others', { method: 'DELETE' }).ok).toBe(true)
  expect((await list()).sessions).toEqual([sessions[0]])
})

it('resends a different number and retires both the old decision and the earlier attempt', async () => {
  const { challenge, request, post, signIn, decide, poll } = await fixture()
  const old = await request()
  const resend = () => post('/v1/auth/mfa/approval/resend', { mfa_token: challenge.mfa_token })
  const newer = await resend().json()
  expect(newer.app_approval?.number).toBe('12')
  expect(decide(old.id, 'approve', '47').ok).toBe(false)
  const current = await request()
  expect(current.id).not.toBe(old.id)
  await signIn()
  expect(decide(current.id, 'approve', '12').ok).toBe(false)
  expect((await poll(challenge.mfa_token)).ok).toBe(false)
  expect(resend().ok).toBe(false)
})

it('closes the whole attempt on denial, including code entry', async () => {
  const { state, challenge, request, post, decide, poll } = await fixture()
  const phone = await request()
  expect(decide(phone.id, 'deny').ok).toBe(true)
  expect(post('/v1/auth/mfa', { mfa_token: challenge.mfa_token, code: '123456' }).ok).toBe(false)
  expect(await (await poll(challenge.mfa_token)).json()).toEqual({ state: 'denied' })
  expect(state.signedIn).toBeUndefined()
  expect(state.sessions).toEqual([])
})

it('expires a phone request at two minutes and keeps the original code deadline on resend', async () => {
  const { challenge, request, post, decide, poll } = await fixture()
  const phone = await request()
  vi.advanceTimersByTime(120000)
  expect(await (await poll(challenge.mfa_token)).json()).toEqual({ state: 'expired' })
  expect(decide(phone.id, 'approve', '47').ok).toBe(false)
  vi.advanceTimersByTime(179000)
  const resend = () => post('/v1/auth/mfa/approval/resend', { mfa_token: challenge.mfa_token })
  expect((await resend().json()).app_approval.expires_at).toBe(now / 1000 + 300)
  vi.advanceTimersByTime(1000)
  expect(resend().ok).toBe(false)
  expect(post('/v1/auth/mfa', { mfa_token: challenge.mfa_token, code: '123456' }).ok).toBe(false)
})

it('finishing with a code retires the phone request', async () => {
  const { challenge, request, post, decide, poll } = await fixture()
  const phone = await request()
  expect(post('/v1/auth/mfa', { mfa_token: challenge.mfa_token, code: '123456' }).ok).toBe(true)
  expect(decide(phone.id, 'approve', '47').ok).toBe(false)
  expect((await poll(challenge.mfa_token)).ok).toBe(false)
})
