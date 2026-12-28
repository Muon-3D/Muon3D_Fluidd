import { beforeEach, expect, it, vi } from 'vitest'
import { createPasskey } from '@/services/account/webauthn'
import { accountsResponse } from '../../../e2e/fakes/accounts'
import * as api from '../services/account-api'
import { accountsApi, ApiProblem } from '../services/account-api'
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
beforeEach(() => { vi.clearAllMocks() })

const keys = '/v1/me/passkeys'
const options = keys + '/options'
const add = '[data-tid="passkey-add"]'
function stale () {
  const state = memberState()
  state.signedInAt = new Date(Date.now() - 601000).toISOString()
  return state
}

it('refuses missing, partial and spent confirmation while accepting both fields together', () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now())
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

it.each([
  ['rename', (body: object) => accountsApi.renamePasskey('key', 'Device', body)],
  ['remove', (body: object) => accountsApi.removePasskey('key', body)],
  ['password', (body: object) => accountsApi.changePassword('•'.repeat(12), body)],
  ['email', (body: object) => accountsApi.changeEmail('•••', body)],
  ['delete', (body: object) => accountsApi.deleteAccount(body)]
] as const)('explains a rejected %s and makes at most one confirmed attempt', async (action, change) => {
  const { context, settle, state } = await memberPage(AccountSecurityPage, stale())
  const attempt = vi.fn(change as (body: object) => Promise<unknown>)
  const result = context.withReauth(attempt, 'Confirm', action === 'password' ? 'password' : 'normal')
  await settle()
  expect(context.reauth.value.open).toBe(true)
  if (action === 'password') {
    expect(context.reauth.value.hasPasskey).toBe(false)
    expect(attempt).not.toHaveBeenCalled()
  }
  context.submitReauth({ password: state.signedIn!.password, code: '000000' })
  expect(await result).toBeUndefined()
  expect(attempt).toHaveBeenCalledTimes(action === 'password' ? 1 : 2)
  expect(toastState.items[0].text).toContain('new authenticator code')
  expect(state.signedIn!.deletion).toBeUndefined()
  expect(state.signedIn!.passkeys[0].name).toBe('Device A')
})

it('asks for a separate staff code before starting the first device ceremony', async () => {
  const state = stale()
  state.signedIn!.staff = true
  state.signedIn!.passkeys = []
  const { context, page, settle } = await memberPage(AccountSecurityPage, state)
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(createPasskey).not.toHaveBeenCalled()
  expect(state.seen).not.toContain('POST ' + options)
  expect(context.reauth.value).toMatchObject({ open: true, codeOnly: true })
  expect(state.seen).not.toContain('POST ' + keys)
  context.submitReauth({ code: 'ABCD-1234' })
  await settle()
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(state.signedIn!.passkeys).toHaveLength(1)
  expect(state.validAccess.has('fixture-confirmation')).toBe(false)
})

it.each(['cancel', 'same code', 'expired'])('leaves the device alone at the first staff code prompt on %s', async action => {
  const state = stale()
  Object.assign(state.signedIn!, { staff: true, passkeys: [] })
  const { context, page, settle, calls } = await memberPage(AccountSecurityPage, state)
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(context.reauth.value.codeOnly).toBe(true)
  if (action === 'expired') state.confirmationAt -= 601000
  if (action === 'cancel') context.cancelReauth()
  else context.submitReauth({ code: action === 'expired' ? 'ABCD-1234' : '123456' })
  await settle()
  expect(createPasskey).not.toHaveBeenCalled()
  expect(state.seen).not.toContain('POST ' + keys)
  expect(calls('/v1/auth/sign-out')).toHaveLength(1)
  if (action === 'same code') expect(toastState.items[0].text).toMatch(/new authenticator code/i)
  if (action === 'expired') {
    expect(context.reauth.value).toMatchObject({ open: true, hasPassword: true })
    expect(context.reauth.value.reason).toMatch(/expired/i)
    context.cancelReauth()
  }
})

it.each(['finish', 'cancel', 'expire again'])('renews only the expired first staff passkey confirmation, then %s', async action => {
  const state = stale()
  Object.assign(state.signedIn!, { staff: true, passkeys: [] })
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  const redirect = vi.spyOn(api, 'redirectToSignIn').mockReturnValue(false)
  const { context, page, settle, calls } = await memberPage(AccountSecurityPage, state)
  const confirm = async () => {
    context.submitReauth({ password: state.signedIn!.password, code: '123456' })
    await settle()
    expect(context.reauth.value).toMatchObject({ open: true, codeOnly: true })
  }
  const submitAfterExpiry = async () => {
    vi.mocked(createPasskey).mockImplementationOnce(async () => {
      now.mockReturnValue(state.confirmationAt + 601000)
      return { id: 'new', response: { attestationObject: 'test' } }
    })
    context.submitReauth({ code: 'ABCD-1234' })
    await settle()
    expect(redirect).not.toHaveBeenCalled()
    expect(context.firstLoadError.value).toBeNull()
    expect(localStorage.getItem('muon.accounts.token')).toBe('•')
    expect(state.validAccess.has('fixture-confirmation')).toBe(false)
    expect(state.signedIn!.passkeys).toHaveLength(0)
  }

  await page.get(add).trigger('click')
  await confirm()
  await submitAfterExpiry()
  expect(context.reauth.value).toMatchObject({ open: true, hasPassword: true, needsCode: true, codeOnly: false })
  expect(context.reauth.value.reason).toMatch(/expired/i)
  expect(calls('/v1/auth/sign-in')).toHaveLength(1)
  expect(createPasskey).toHaveBeenCalledOnce()
  if (action === 'cancel') {
    context.cancelReauth()
    await settle()
    expect(calls(options)).toHaveLength(1)
    expect(state.signedIn!.passkeys).toHaveLength(0)
    return
  }

  await confirm()
  expect(calls(options)).toHaveLength(1)
  expect(createPasskey).toHaveBeenCalledOnce()
  if (action === 'expire again') {
    await submitAfterExpiry()
    expect(context.reauth.value.open).toBe(false)
    expect(toastState.items[0].text).toMatch(/expired.*again/i)
  } else {
    context.submitReauth({ code: 'ABCD-1234' })
    await settle()
    expect(page.find('[data-tid="passkey-added"]').exists()).toBe(true)
    expect(state.signedIn!.passkeys).toHaveLength(1)
  }
  expect(calls(options)).toHaveLength(2)
  expect(createPasskey).toHaveBeenCalledTimes(2)
  expect(calls('/v1/auth/sign-out')).toHaveLength(2)
  expect(redirect).not.toHaveBeenCalled()
})

it('keeps a staff account without either proof out of registration', async () => {
  const state = stale()
  Object.assign(state.signedIn!, { staff: true, twoStep: false, passkeys: [] })
  const { page, settle } = await memberPage(AccountSecurityPage, state)
  await page.get(add).trigger('click')
  await settle()
  expect(createPasskey).not.toHaveBeenCalled()
  expect(toastState.items[0].text).toMatch(/administrator/)
})

it('does not open a device window for a bad code', async () => {
  const { context, page, state, settle } = await memberPage(AccountSecurityPage, stale())
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '000000' })
  await settle()
  expect(createPasskey).not.toHaveBeenCalled()
  expect(toastState.items[0].text).toMatch(/new code/)
})

it('uses no second factor for a password-only confirmation', async () => {
  const state = stale()
  state.signedIn!.twoStep = false
  const { context, page, settle } = await memberPage(AccountSecurityPage, state)
  await page.get(add).trigger('click')
  expect(context.reauth.value.needsCode).toBe(false)
  context.submitReauth({ password: state.signedIn!.password })
  await settle()
  expect(state.seen).not.toContain('POST /v1/auth/mfa')
  expect(page.find('[data-tid="passkey-added"]').exists()).toBe(true)
})

it('does not register if the tab signs out while the device window is open', async () => {
  const { clearTokensNow } = await import('../services/api')
  const { context, page, state, settle } = await memberPage(AccountSecurityPage, stale())
  vi.mocked(createPasskey).mockImplementationOnce(async () => {
    clearTokensNow()
    return {}
  })
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(state.seen).not.toContain('POST ' + keys)
  expect(state.validAccess.has('fixture-confirmation')).toBe(false)
})

it('asks for just the code when a token needs a second factor on a recent session', async () => {
  const { context, settle } = await memberPage(AccountSecurityPage)
  const change = vi.fn(async (body: { code?: string }) => {
    if (!body.code) {
      throw new ApiProblem({
        status: 403,
        code: 'second_factor_required',
        ext: { reauth_required: true },
        request_id: null,
        title: 'HTTP 403',
        detail: '',
        retryAfterS: null
      })
    }
    return true
  })
  const result = context.withReauth(change)
  await settle()
  expect(context.reauth.value).toMatchObject({ codeOnly: true, hasPassword: false, hasPasskey: false })
  context.submitReauth({ code: '123456' })
  expect(await result).toBe(true)
})

it('translates a bare refusal on an ordinary account call', async () => {
  await memberPage(AccountSecurityPage, stale(), path => {
    if (path === '/v1/me/sessions?scope=others') return problem(403, 'forbidden', { title: 'HTTP 403' })
  })
  await expect(accountsApi.endOtherSessions()).rejects.toMatchObject({ status: 403, title: expect.stringMatching(/sign in again/i) })
})
