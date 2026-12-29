import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPasskey } from '@/services/account/webauthn'
import { ISSUER } from '../../../e2e/fakes/accounts'
import { accountsApi } from '../services/account-api'
import { TOKEN_KEY, REFRESH_KEY } from '../services/api'
import { resetSignOutForTests, signOut } from '../services/session'
import { resetOAuthForTests } from '../services/oauth'
import { toastState } from '../ui/toast'
import AccountProfilePage from '../views/account/AccountProfilePage.vue'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import { memberPage, memberState, problem } from './member-fixture'
import { answer } from './sign-in-fixture'

vi.mock('@/services/account/webauthn', () => ({
  passkeysSupported: () => true,
  cancelledPasskey: () => false,
  createPasskey: vi.fn(),
  deviceLabel: () => 'Device'
}))

const assign = vi.fn()
const reload = vi.fn()
beforeEach(() => {
  resetOAuthForTests()
  resetSignOutForTests()
  assign.mockClear()
  reload.mockClear()
  vi.stubGlobal('location', { ...window.location, reload, assign })
})
afterEach(() => { sessionStorage.clear() })

const first = '•'
const next = 'renewed'
const changes: [string, () => Promise<unknown>][] = [
  ['display name', () => accountsApi.rename('Changed')],
  ['password', () => accountsApi.changePassword('•'.repeat(12))],
  ['email', () => accountsApi.changeEmail('•••')],
  ['passkey options', () => accountsApi.passkeyCreateOptions()],
  ['add passkey', () => accountsApi.passkeyCreate('create', {}, 'Device', 'a')],
  ['rename passkey', () => accountsApi.renamePasskey('key', 'Device')],
  ['remove passkey', () => accountsApi.removePasskey('key')],
  ['create token', () => accountsApi.createToken({ name: 'Tool', expires_in_days: 90, apps: ['cli'], permissions: ['files:read'] })],
  ['revoke token', () => accountsApi.revokeToken('token')],
  ['leave printer', () => accountsApi.removePrinter('printer')],
  ['picture', () => accountsApi.updateImage('picture', null)],
  ['delete account', () => accountsApi.deleteAccount()]
]

async function shown (same = false, Page: unknown = AccountProfilePage) {
  const state = memberState()
  const original = state.signedIn!
  const other = { ...original, name: 'Account B', email: '••••' }
  state.accounts.push(other)
  state.providers.find(p => p.id === 'apple')!.enabled = true
  const sent: RequestInit[] = []
  const profile = vi.fn()
  let expired = false
  const result = await memberPage(Page, state, (path, init) => {
    const token = (init.headers as Record<string, string> | undefined)?.Authorization
    if (path === '/token') return Response.json({ access_token: next })
    if (path.startsWith(window.location.origin + '/authorize?')) {
      const nonce = new URL(path).searchParams.get('state')
      return { ok: true, redirected: true, url: window.location.origin + '/auth/callback?code=c&state=' + nonce + '&iss=' + encodeURIComponent(ISSUER) } as Response
    }
    if (path === '/v1/me' && init.method === 'GET') {
      profile(token)
      if (expired && token === 'Bearer ' + first) return problem(401, 'expired')
      if (token === 'Bearer ' + next) state.signedIn = same ? original : other
    }
    if (init.method !== 'GET' && path.startsWith('/v1/')) {
      sent.push(init)
      if (expired && token === 'Bearer ' + first) return problem(401, 'expired')
      if (Page === AccountProfilePage) return Response.json({ ok: true })
    }
  })
  const originalId = result.context.me.value!.account.id
  const renew = () => {
    expired = true
    localStorage.setItem(REFRESH_KEY, 'refresh')
  }
  return { ...result, originalId, other, sent, profile, renew }
}

it('gives separate accounts stable distinct ids', async () => {
  const state = memberState()
  const read = async () => (await answer(state, '/v1/me').json()).account.id
  const id = await read()
  const original = state.signedIn
  state.signedIn = { ...original!, name: 'Account B' }
  expect(await read()).not.toBe(id)
  state.signedIn = original
  expect(await read()).toBe(id)
})

it.each(changes)('checks the shown account on renewal before changing %s', async (_, change) => {
  const { renew, sent, context, originalId, calls } = await shown()
  renew()
  await change().catch(() => {})
  expect(calls('/token')).toHaveLength(1)
  expect(sent).toHaveLength(0)
  expect(reload).toHaveBeenCalledOnce()
  expect(context.me.value?.account.id).toBe(originalId)
  await accountsApi.rename('Later').catch(() => {})
  expect(sent).toHaveLength(0)
  expect(reload).toHaveBeenCalledOnce()
})

it.each(changes)('names the shown account on %s after renewal for the same account', async (_, change) => {
  const { renew, sent, originalId, profile } = await shown(true)
  renew()
  await change()
  expect(profile).toHaveBeenCalledWith('Bearer ' + next)
  expect(sent).toHaveLength(1)
  const headers = new Headers(sent[0].headers)
  expect(headers.get('X-Muon-Account')).toBe(originalId)
  expect(headers.get('Authorization')).toBe('Bearer ' + next)
  expect(reload).not.toHaveBeenCalled()
  expect(toastState.items).toHaveLength(0)
})

it('also checks a silent authorization that renews a read', async () => {
  const { calls } = await shown()
  localStorage.removeItem(TOKEN_KEY)
  await accountsApi.sessions().catch(() => {})
  expect(calls('/token')).toHaveLength(1)
  expect(calls('/v1/me/sessions')).toHaveLength(0)
  expect(reload).toHaveBeenCalledOnce()
})

it('shows one sentence with the newly loaded account after another tab changes it', async () => {
  const { settle, other, state, page } = await shown()
  localStorage.setItem(TOKEN_KEY, next)
  window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY, newValue: next }))
  await settle()
  expect(reload).toHaveBeenCalledOnce()
  page.destroy()
  state.signedIn = other
  const again = await memberPage(AccountProfilePage, state)
  await again.context.refreshMe()
  expect(toastState.items.map(t => t.text)).toEqual(['You’re now viewing ' + other.email + '.'])
})

it('compares a token supplied by another tab before the storage event', async () => {
  const { sent } = await shown()
  localStorage.setItem(TOKEN_KEY, next)
  await accountsApi.deleteAccount().catch(() => {})
  expect(sent).toHaveLength(0)
  expect(reload).toHaveBeenCalledOnce()
})

it('checks the account again when a change itself receives a 401', async () => {
  const { fetch, sent, renew, originalId } = await shown()
  renew()
  const original = fetch.getMockImplementation()!
  fetch.mockImplementation(async (path, init) => {
    if (path === '/v1/me' && init.method === 'GET' && (init.headers as Record<string, string> | undefined)?.Authorization === 'Bearer ' + first) {
      return answerState
    }
    return original(path, init)
  })
  const answerState = Response.json({ account: { id: originalId } })
  await accountsApi.rename('Changed').catch(() => {})
  expect(sent).toHaveLength(1)
  expect(reload).toHaveBeenCalledOnce()
})

it('checks the visible account even with a separate passkey confirmation session', async () => {
  const { page, state, context, settle, calls, originalId } = await shown(false, AccountSecurityPage)
  vi.mocked(createPasskey).mockImplementationOnce(async () => {
    localStorage.setItem(TOKEN_KEY, next)
    return { id: 'new', response: { attestationObject: 'test' } }
  })
  await page.get('[data-tid="passkey-add"]').trigger('click')
  await settle()
  context.submitReauth({ password: state.signedIn!.password, code: '123456' })
  await settle()
  const options = calls('/v1/me/passkeys/options')
  expect(options).toHaveLength(1)
  // The page session's placeholder token is no legal header value, so read the record itself.
  expect((options[0].headers as Record<string, string>)['X-Muon-Account']).toBe(originalId)
  expect(calls('/v1/me/passkeys').filter(call => call.method === 'POST')).toHaveLength(0)
  expect(reload).toHaveBeenCalledOnce()
  expect(state.validAccess.has('fixture-confirmation')).toBe(false)
  for (const route of ['/v1/auth/sign-in', '/v1/auth/mfa', '/v1/auth/sign-out']) {
    expect(new Headers(calls(route)[0].headers).get('X-Muon-Account')).toBe(originalId)
  }
})

it('checks which account is shown before signing out from the account menu', async () => {
  const { sent, renew } = await shown()
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
  renew()
  await signOut()
  expect(reload).toHaveBeenCalledOnce()
  expect(sent).toHaveLength(0)
  expect(submit).not.toHaveBeenCalled()
  expect(localStorage.getItem(TOKEN_KEY)).toBe(next)
})

it('includes the shown account when ending its own session', async () => {
  const { sent, originalId } = await shown(true)
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
  localStorage.setItem(TOKEN_KEY, next)
  localStorage.setItem('muon.accounts.passkey.' + originalId, 'yes')
  localStorage.setItem('muon.accounts.passkey.other', 'yes')
  await signOut()
  expect(localStorage.getItem('muon.accounts.passkey.' + originalId)).toBeNull()
  expect(localStorage.getItem('muon.accounts.passkey.other')).toBe('yes')
  expect(sent).toHaveLength(1)
  expect(new Headers(sent[0].headers).get('X-Muon-Account')).toBe(originalId)
  expect(submit).toHaveBeenCalledOnce()
})

it('does not send a change if the profile has no id', async () => {
  const { fetch, sent } = await shown()
  fetch.mockResolvedValueOnce(Response.json({ account: {} }))
  await expect(accountsApi.rename('Changed')).rejects.toThrow()
  expect(sent).toHaveLength(0)
})

it('checks a token rotation while reading the profile', async () => {
  const { fetch, originalId, sent } = await shown()
  fetch.mockImplementationOnce(async () => {
    localStorage.setItem(TOKEN_KEY, next)
    return Response.json({ account: { id: originalId } })
  })
  await accountsApi.deleteAccount().catch(() => {})
  expect(sent).toHaveLength(0)
  expect(reload).toHaveBeenCalledOnce()
})

const linkKey = 'muon3d.account.link.pending'
for (const id of ['google', 'apple']) {
  const row = '[data-tid="provider-row-' + id + '"] button'
  it(id + ' checks the browser session after another tab signs in, even with a valid token here', async () => {
    const { page, state, other, profile, calls, settle, fetch } = await shown(false, AccountSecurityPage)
    const firstTab = state.signedIn
    state.signedIn = other
    state.consoleAuth = true
    state.bearerAccount = firstTab
    localStorage.setItem(REFRESH_KEY, 'previous')
    const reply = fetch.getMockImplementation()!
    fetch.mockImplementation(async (path, init) => {
      if (path === '/v1/me') {
        state.bearerAccount = new Headers(init?.headers).get('Authorization') === 'Bearer ' + next ? other : firstTab
      }
      return reply(path, init)
    })
    await page.get(row).trigger('click')
    await settle()
    expect(assign).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(linkKey)).toBeNull()
    expect(calls('/token')).toHaveLength(1)
    expect(new URLSearchParams(String(calls('/token')[0].body)).get('grant_type')).toBe('authorization_code')
    expect(profile).toHaveBeenLastCalledWith('Bearer ' + next)
    expect(localStorage.getItem(TOKEN_KEY)).toBe(next)
    expect(reload).toHaveBeenCalledOnce()
    page.destroy()
    await memberPage(AccountSecurityPage, state)
    expect(toastState.items.map(t => t.text)).toEqual(['You’re now viewing ' + other.email + '.'])
  })

  it(id + ' starts once after a fresh browser check for the same account', async () => {
    const { page, calls, profile, fetch, settle } = await shown(true, AccountSecurityPage)
    localStorage.removeItem(TOKEN_KEY)
    await accountsApi.me()
    const link = page.get(row)
    await link.trigger('click')
    await link.trigger('click')
    await settle()
    const authorizations = fetch.mock.calls.filter(([url]) => url.startsWith(location.origin + '/authorize?'))
    expect(authorizations).toHaveLength(2)
    expect(new URL(authorizations[1][0]).searchParams.get('prompt')).toBe('none')
    expect(calls('/token')).toHaveLength(2)
    expect(profile).toHaveBeenLastCalledWith('Bearer ' + next)
    expect(assign).toHaveBeenCalledOnce()
    expect(assign).toHaveBeenCalledWith('/oauth/' + id + '/start?intent=link')
    expect(sessionStorage.getItem(linkKey)).toBe(id)
    expect(reload).not.toHaveBeenCalled()
  })
}

it('keeps the link available for retry if the browser cannot confirm the account', async () => {
  const { page, fetch, settle } = await shown(true, AccountSecurityPage)
  fetch.mockResolvedValueOnce(problem(401, 'login_required'))
  const link = page.get('[data-tid="provider-row-google"] button')
  await link.trigger('click')
  await settle()
  expect(assign).not.toHaveBeenCalled()
  expect(sessionStorage.getItem(linkKey)).toBeNull()
  expect(toastState.items[0].text).toMatch(/sign in again/i)
  await link.trigger('click')
  await settle()
  expect(assign).toHaveBeenCalledOnce()
})

it('says who remains signed in after the account changes during sign-out', async () => {
  const { renew, page, state, other } = await shown()
  renew()
  await signOut()
  page.destroy()
  const again = await memberPage(AccountProfilePage, state)
  await again.context.refreshMe()
  expect(toastState.items.map(t => t.text)).toEqual(['You’re still signed in as ' + other.email + '. Choose Sign out again to sign out of this account.'])
})

it('uses the latest token if another tab renews during both profile checks', async () => {
  const { fetch, sent, originalId, profile } = await shown(true)
  for (const token of ['rotated', next]) {
    fetch.mockImplementationOnce(async () => {
      localStorage.setItem(TOKEN_KEY, token)
      return Response.json({ account: { id: originalId } })
    })
  }
  await accountsApi.rename('Updated')
  expect(profile).toHaveBeenLastCalledWith('Bearer ' + next)
  expect(sent).toHaveLength(1)
  expect(new Headers(sent[0].headers).get('Authorization')).toBe('Bearer ' + next)
  expect(assign).not.toHaveBeenCalled()
})

it('keeps the sign-out explanation when another tab’s profile check finishes first', async () => {
  const { page, state, settle, other } = await shown()
  localStorage.setItem(TOKEN_KEY, next)
  window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY, newValue: next }))
  await settle()
  expect(reload).toHaveBeenCalledOnce()
  await signOut()
  page.destroy()
  await memberPage(AccountProfilePage, state)
  expect(toastState.items.map(t => t.text)).toEqual(['You’re still signed in as ' + other.email + '. Choose Sign out again to sign out of this account.'])
})
