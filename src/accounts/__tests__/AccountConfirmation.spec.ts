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
  expect(localStorage.getItem('muon.accounts.passkey.' + context.me.value!.account.id)).toBe('yes')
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
  expect(context.reauth.value.reason).toMatch(/new passkey needs one you already have/i)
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

async function staffOptions (needs: unknown, repeated = false) {
  const state = stale()
  Object.assign(state.signedIn!, { staff: true, passkeys: [] })
  const response = (id: string, requested?: unknown) => Response.json({
    ceremony_id: id, options: { publicKey: { challenge: id } }, needs: requested
  })
  const screen = await memberPage(AccountSecurityPage, state, (path, init) => {
    if (path === options) {
      if (!init.body) return response('first', needs)
      if (JSON.parse(String(init.body)).code === '000000') {
        return problem(403, 'reauth_required', { detail: 'enter a current code from your authenticator app', reauth_required: true })
      }
      return response('second', repeated ? needs : undefined)
    }
    if (path === keys && init.method === 'POST') {
      if (JSON.parse(String(init.body)).code === '000000') {
        return problem(403, 'reauth_required', { detail: 'enter a current code from your authenticator app', reauth_required: true })
      }
      return Response.json({ id: 'added' })
    }
  })
  await screen.page.get(add).trigger('click')
  screen.context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await screen.settle()
  const submit = async (code: string) => {
    screen.context.submitReauth({ code })
    await screen.settle()
  }
  const saves = () => screen.calls(keys).filter(c => c.method === 'POST').map(c => JSON.parse(String(c.body)))
  return { ...screen, submit, saves }
}

it('uses the newest options and the same staff code at registration only when requested', async () => {
  const { calls, submit, saves, context } = await staffOptions(['code'])
  await submit('ABCD-1234')
  const requests = calls(options)
  expect(requests).toHaveLength(2)
  expect(requests[0].body).toBeUndefined()
  expect(JSON.parse(String(requests[1].body))).toEqual({ code: 'ABCD-1234' })
  for (const request of requests) {
    expect(new Headers(request.headers).get('Authorization')).toBe('Bearer fixture-confirmation')
    expect(new Headers(request.headers).get('X-Muon-Account')).toBe(context.me.value!.account.id)
  }
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(vi.mocked(createPasskey).mock.calls[0][0]).toEqual({ challenge: 'second' })
  expect(saves()).toEqual([{ ceremony_id: 'second', credential: expect.any(Object), name: 'Device', code: 'ABCD-1234' }])
})

it.each([
  [['code']], ['code'], [{ code: true }]
])('stops before the device if options decline the second staff code for %j', async needs => {
  const { submit, saves, state } = await staffOptions(needs)
  await submit('000000')
  expect(createPasskey).not.toHaveBeenCalled()
  expect(saves()).toEqual([])
  expect(toastState.items[0].text).toMatch(/new authenticator code/i)
  expect(state.validAccess.has('fixture-confirmation')).toBe(false)
})

it('keeps the original ceremony for one new staff code when only registration asks again', async () => {
  const { context, submit, calls, saves } = await staffOptions(undefined)
  await submit('000000')
  expect(calls(options)).toHaveLength(1)
  expect(calls(options)[0].body).toBeUndefined()
  expect(context.reauth.value).toMatchObject({ open: true, codeOnly: true })
  await submit('ABCD-1234')
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(saves()).toHaveLength(2)
  expect(saves()[1]).toEqual({ ...saves()[0], code: 'ABCD-1234' })
})

it.each(['password', 'password and code'])('supplies just the requested %s on both steps', async kind => {
  const both = kind === 'password and code'
  const { context, submit, calls, saves, settle } = await staffOptions(both ? ['password', 'code'] : ['password'])
  await submit('ABCD-1234')
  expect(createPasskey).not.toHaveBeenCalled()
  expect(context.reauth.value).toMatchObject({ open: true, hasPassword: true, needsCode: both })
  const proof = { password: '•'.repeat(12), ...(both ? { code: 'ABCD-1234' } : {}) }
  context.submitReauth(proof)
  await settle()
  expect(JSON.parse(String(calls(options)[1].body))).toEqual(proof)
  expect(saves()[0]).toEqual({ ceremony_id: 'second', name: 'Device', credential: expect.any(Object), ...proof })
})

it.each(['custodian', 'unknown', 'repeated'])('stops at %s options before the device', async kind => {
  const repeat = kind === 'repeated'
  const { submit, saves, calls } = await staffOptions([repeat ? 'code' : kind], repeat)
  await submit('ABCD-1234')
  expect(createPasskey).not.toHaveBeenCalled()
  expect(saves()).toEqual([])
  expect(calls(options)).toHaveLength(repeat ? 2 : 1)
  expect(toastState.items[0].text).toMatch(kind === 'custodian' ? /administrator/i : /try again/i)
})

it('follows a sign-in request before opening the device', async () => {
  const redirect = vi.spyOn(api, 'redirectToSignIn').mockReturnValue(true)
  try {
    const { submit, saves } = await staffOptions(['sign_in'])
    await submit('ABCD-1234')
    expect(redirect).toHaveBeenCalledOnce()
    expect(createPasskey).not.toHaveBeenCalled()
    expect(saves()).toEqual([])
  } finally { redirect.mockRestore() }
})

it('uses a requested passkey confirmation before asking for the final options', async () => {
  const state = stale()
  state.signedIn!.staff = true
  let count = 0
  const { page, context, settle, calls } = await memberPage(AccountSecurityPage, state, path => {
    if (path === options && !count++) return Response.json({ needs: ['passkey'] })
  })
  await page.get(add).trigger('click')
  context.submitReauth({})
  await settle()
  expect(createPasskey).not.toHaveBeenCalled()
  expect(context.reauth.value).toMatchObject({ open: true, hasPasskey: true, hasPassword: false })
  await accountsApi.passkeyReauthOptions()
  await accountsApi.passkeyReauth('fixture-reauth', { id: 'key', response: { signature: 'test' } })
  context.submitReauth({})
  await settle()
  expect(calls(options)).toHaveLength(2)
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(state.signedIn!.passkeys).toHaveLength(2)
})

it.each(['cancel', 'finish', 'repeat', 'leave'])('requests fresh proof once when saving a passkey, %s', async mode => {
  let saves = 0
  const state = stale()
  state.signedIn!.passkeys = []
  const { page, context, calls, settle } = await memberPage(AccountSecurityPage, state, (path, init) => {
    if (path === keys && init.method === 'POST') {
      if (++saves === 1 || mode === 'repeat') return Response.json({ reauth_required: true }, { status: 403 })
      return Response.json({ id: 'added' })
    }
  })
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(context.reauth.value).toMatchObject({ open: true, needsCode: true, hasPassword: true })
  expect(saves).toBe(1)
  if (mode === 'leave') context.me.value = null
  if (mode === 'cancel') context.cancelReauth()
  else context.submitReauth({ password: state.signedIn!.password, code: '012345' })
  await settle()
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(calls(options)).toHaveLength(1)
  expect(calls('/v1/auth/sign-out')).toHaveLength(1)
  expect(saves).toBe(['leave', 'cancel'].includes(mode) ? 1 : 2)
  if (saves === 2) {
    const posts = calls(keys).filter(c => c.method === 'POST').map(c => JSON.parse(String(c.body)))
    expect(posts[1]).toEqual({ ...posts[0], password: state.signedIn!.password, code: '012345' })
  }
  expect(context.reauth.value.open).toBe(false)
  expect(page.find('[data-tid="passkey-added"]').exists()).toBe(mode === 'finish')
})

it('restarts an expired temporary password confirmation without using the old device response', async () => {
  let tries = 0
  const { page, state, context, calls, settle } = await memberPage(AccountSecurityPage, stale(), path => {
    if (path === options && ++tries === 1) return Response.json({}, { status: 401 })
  })
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(context.reauth.value.open).toBe(true)
  expect(calls('/v1/auth/sign-out')).toHaveLength(1)
  expect(createPasskey).not.toHaveBeenCalled()
  context.cancelReauth()
  await settle()
  expect(calls(options)).toHaveLength(1)
})

it('finishes on the page session after confirming with an existing passkey', async () => {
  let posts = 0
  const { context, page, state, calls, settle } = await memberPage(AccountSecurityPage, stale(), (path, init) => {
    if (path === keys && init.method === 'POST') {
      if (++posts === 1) return Response.json({ reauth_required: true }, { status: 403 })
      return Response.json({ id: 'added' })
    }
  })
  await page.get(add).trigger('click')
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(context.reauth.value.hasPasskey).toBe(true)
  await accountsApi.passkeyReauthOptions()
  await accountsApi.passkeyReauth('fixture-reauth', { id: 'key', response: { signature: 'test' } })
  context.submitReauth({})
  await settle()
  const saves = calls(keys).filter(c => c.method === 'POST')
  expect(saves).toHaveLength(2)
  expect(saves[1].body).toEqual(saves[0].body)
  expect(saves[1].headers).toMatchObject({ Authorization: 'Bearer •' })
  expect(page.find('[data-tid="passkey-added"]').exists()).toBe(true)
})

it('clears the account hint when a passkey is removed even if the session stays open', async () => {
  const { page, context, state, settle } = await memberPage(AccountSecurityPage)
  const hint = 'muon.accounts.passkey.' + context.me.value!.account.id
  localStorage.setItem(hint, 'yes')
  await page.get('[data-tid="passkey-menu"]').trigger('click')
  await page.get('.pk-opt--danger').trigger('click')
  await page.get('[role="alertdialog"] .a-btn--danger').trigger('click')
  await settle()
  expect(state.signedIn!.passkeys).toHaveLength(0)
  expect(localStorage.getItem(hint)).toBeNull()
})

it('asks directly for the first staff code when there is no password on a recent session', async () => {
  const state = memberState()
  Object.assign(state.signedIn!, { staff: true, passkeys: [], password: '' })
  const { context, page, settle } = await memberPage(AccountSecurityPage, state)
  await page.get(add).trigger('click')
  expect(context.reauth.value).toMatchObject({ codeOnly: true, recentOnly: false, hasPassword: false, hasPasskey: false })
  context.submitReauth({ code: '123456' })
  await settle()
  expect(state.signedIn!.passkeys).toHaveLength(1)
  expect(state.seen).not.toContain('POST /v1/auth/sign-in')
})

it.each([true, false])('reads a future email option only from this refusal (offered %s)', async offered => {
  const { context, settle } = await memberPage(AccountSecurityPage)
  const request = context.withReauth(async () => {
    throw new ApiProblem({
      status: 403,
      code: 'reauth_required',
      title: '',
      detail: '',
      request_id: null,
      retryAfterS: null,
      ext: { reauth_required: true, email_links: true, possible_proofs: offered ? ['email_code'] : 'email_code' }
    })
  })
  await settle()
  expect(context.reauth.value.emailOffered).toBe(offered)
  context.cancelReauth()
  await request
})

it('stops asking a passwordless account for codes once the server requires a new sign-in', async () => {
  const state = stale()
  Object.assign(state.signedIn!, { staff: true, passkeys: [], password: '' })
  const { context, page, settle } = await memberPage(AccountSecurityPage, state)
  await page.get(add).trigger('click')
  context.submitReauth({ code: '123456' })
  await settle()
  expect(context.reauth.value.open).toBe(false)
  expect(toastState.items[0].text).toMatch(/sign in again/i)
  expect(state.signedIn!.passkeys).toHaveLength(0)
})

it('honours an explicit second factor request after refreshing a stale session with a passkey', async () => {
  const { context, settle } = await memberPage(AccountSecurityPage, stale())
  let calls = 0
  const result = context.withReauth(async body => {
    calls++
    if (calls === 3) return body
    throw new ApiProblem({
      status: 403,
      code: calls === 1 ? 'reauth_required' : 'second_factor_required',
      title: '',
      detail: '',
      ext: { reauth_required: true },
      request_id: null,
      retryAfterS: null
    })
  })
  await settle()
  expect(context.reauth.value.hasPasskey).toBe(true)
  context.submitReauth({})
  await settle()
  expect(context.reauth.value).toMatchObject({ open: true, hasPassword: false, hasPasskey: false, codeOnly: true })
  context.submitReauth({ code: '123456' })
  expect(await result).toEqual({ code: '123456' })
})

it('offers the future email slot on the specific enrollment retry that advertised it', async () => {
  const state = memberState()
  const { context, page, settle } = await memberPage(AccountSecurityPage, state, (path, init) => {
    if (path === keys && init.method === 'POST') {
      return problem(403, 'reauth_required', { reauth_required: true, possible_proofs: ['email_code'] })
    }
  })
  await page.get(add).trigger('click')
  expect(context.reauth.value.emailOffered).toBe(false)
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  expect(context.reauth.value.emailOffered).toBe(true)
  context.cancelReauth()
  await settle()
})

it('the simulated reauth challenge lists only the current account’s passkeys', async () => {
  const state = memberState()
  await memberPage(AccountSecurityPage, state)
  const result = await accountsApi.passkeyReauthOptions()
  expect(result.options.publicKey.allowCredentials).toEqual([{ id: 'key', type: 'public-key' }])
})

it('allows code confirmation when setting a first staff password without a passkey', async () => {
  const state = memberState()
  Object.assign(state.signedIn!, { staff: true, passkeys: [], password: '' })
  const { context, settle } = await memberPage(AccountSecurityPage, state)
  const result = context.withReauth(body => accountsApi.changePassword('•'.repeat(12), body), 'Confirm', 'password')
  await settle()
  expect(context.reauth.value).toMatchObject({ open: true, codeOnly: true, hasPassword: false })
  context.submitReauth({ code: '123456' })
  expect(await result).toBeTruthy()
})
