import { beforeEach, expect, it, vi } from 'vitest'
import { createPasskey } from '@/services/account/webauthn'
import { accountsResponse } from '../../../e2e/fakes/accounts'
import { accountsApi } from '../services/account-api'
import { toastState } from '../ui/toast'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import AccountOverviewPage from '../views/account/AccountOverviewPage.vue'
import { memberPage, memberState, problem } from './member-fixture'

vi.mock('@/services/account/webauthn', () => ({
  passkeysSupported: () => true,
  cancelledPasskey: (err: Error) => err.name === 'NotAllowedError',
  createPasskey: vi.fn(async () => ({ id: 'new', response: { attestationObject: 'test' } })),
  deviceLabel: () => 'Device'
}))
vi.mock('vue-router/composables', () => ({
  useRoute: () => ({ query: {}, path: '/account' }), useRouter: () => ({ replace: vi.fn() })
}))
beforeEach(() => vi.clearAllMocks())

const keys = '/v1/me/passkeys'
const options = keys + '/options'
const add = '[data-tid="passkey-add"]'
function stale () {
  const state = memberState()
  state.signedInAt = new Date(Date.now() - 601000).toISOString()
  return state
}

it('refuses missing, partial and spent confirmation while accepting both fields together', () => {
  const state = stale()
  const call = (body: object) => accountsResponse(state, 'PATCH', keys + '/key', { name: 'Changed', ...body })
  const password = state.signedIn!.password
  expect(call({}).status).toBe(403)
  expect(call({ password }).status).toBe(403)
  expect(call({ code: '123456' }).status).toBe(403)
  expect(call({ password, code: '123456' }).status).toBe(200)
  expect(call({ password, code: '123456' }).status).toBe(403)
})

it.each(['security', 'overview'])('%s confirms before options and never submits a code after the device window', async entry => {
  const state = stale()
  state.signedIn!.passkeys = []
  const overview = entry === 'overview'
  const { page, context, calls, settle } = await memberPage(overview ? AccountOverviewPage : AccountSecurityPage, state)
  await page.get(overview ? '[data-tid="checkup-action"]' : add).trigger('click')
  await settle()
  expect(context.reauth.value.open).toBe(true)
  expect(calls(options)).toHaveLength(0)
  expect(createPasskey).not.toHaveBeenCalled()
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  const post = calls(keys).filter(call => call.method === 'POST')
  expect(post).toHaveLength(1)
  expect(state.seen.indexOf('POST /v1/auth/mfa')).toBeGreaterThan(state.seen.indexOf('POST /v1/auth/sign-in'))
  expect(state.seen.indexOf('POST /v1/auth/mfa')).toBeLessThan(state.seen.indexOf('POST ' + options))
  expect(JSON.parse(String(post[0].body))).toEqual({ ceremony_id: 'create', credential: expect.any(Object), name: 'Device' })
  for (const init of [calls(options)[0], post[0], calls('/v1/auth/sign-out')[0]]) {
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer fixture-confirmation')
  }
  expect(state.signedIn!.passkeys).toHaveLength(1)
  expect(state.validAccess.has('fixture-confirmation')).toBe(false)
  expect(localStorage.getItem('muon.accounts.token')).toBe('•')
})

it('staff with a passkey must use it, even on a fresh password session', async () => {
  const state = memberState()
  state.signedIn!.staff = true
  const { context, page, settle } = await memberPage(AccountSecurityPage, state)
  await page.get(add).trigger('click')
  await settle()
  expect(context.reauth.value).toMatchObject({ open: true, hasPassword: false, hasPasskey: true })
  await accountsApi.passkeyReauthOptions()
  await accountsApi.passkeyReauth('fixture-reauth', { id: 'key', response: { signature: 'test' } })
  context.submitReauth({})
  await settle()
  expect(page.find('[data-tid="passkey-added"]').exists()).toBe(true)
  expect(state.seen).not.toContain('POST /v1/auth/sign-in')
})

it('ends the temporary session on device cancellation', async () => {
  vi.mocked(createPasskey).mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
  const { page, state, context, calls, settle } = await memberPage(AccountSecurityPage, stale())
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(calls('/v1/auth/sign-out')).toHaveLength(1)
  expect(calls(keys).filter(call => call.method === 'POST')).toHaveLength(0)
  expect(toastState.items).toHaveLength(0)
})

it('does not enroll for another account and still ends the temporary session', async () => {
  const { page, state, context, calls, settle } = await memberPage(AccountSecurityPage, stale(), path => {
    if (path === '/v1/auth/mfa') return Response.json({ token: 'other', account: { id: 'different' } })
  })
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(calls('/v1/auth/sign-out')).toHaveLength(1)
  expect(createPasskey).not.toHaveBeenCalled()
  expect(toastState.items[0].text).toMatch(/sign in again/i)
})

it('explains a refused confirmation without replaying registration', async () => {
  const { page, context, state, calls, settle } = await memberPage(AccountSecurityPage, stale(), (path, init) => {
    if (path === keys && init.method === 'POST') return problem(403, 'console.auth.reauth_required', { title: 'HTTP 403' })
  })
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(calls(keys).filter(call => call.method === 'POST')).toHaveLength(1)
  expect(toastState.items[0].text).toMatch(/sign in again|try again/i)
  expect(toastState.items[0].text).not.toMatch(/403|console\./)
})
