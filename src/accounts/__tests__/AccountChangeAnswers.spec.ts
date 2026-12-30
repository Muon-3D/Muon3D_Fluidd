import { expect, it, vi } from 'vitest'
import { memberPage, memberState, problem } from './member-fixture'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import AccountPrivacyPage from '../views/account/AccountPrivacyPage.vue'
import { accountsApi } from '../services/account-api'
import { toastState } from '../ui/toast'
import { takeDoneNotice } from '../services/notices'

vi.mock('vue-router/composables', () => ({
  useRoute: () => ({ query: {}, path: '/account', hash: '' }), useRouter: () => ({ replace: vi.fn() })
}))

const setup = '[data-tid="twostep-btn"]'
const totp = '/v1/me/totp'

it.each([409, 429, 503])('ends a refused setup without empty code boxes for %i', async status => {
  const state = memberState()
  state.signedIn!.twoStep = false
  const { page, settle } = await memberPage(AccountSecurityPage, state, path =>
    path === totp ? problem(status, 'fixture_detail') : undefined)
  await page.get(setup).trigger('click')
  await settle()
  expect(page.find('.code-boxes').exists()).toBe(false)
  expect(toastState.items[0].text).toBe(status === 429
    ? 'Wait a few minutes and try again.'
    : 'Check your settings and try again.')
  expect(page.get(setup).text()).toBe('Turn on')
})

it('returns to sign-in after the server ends the session during setup', async () => {
  const state = memberState()
  state.signedIn!.twoStep = false
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  const { page, settle } = await memberPage(AccountSecurityPage, state, path =>
    path === totp ? Response.json({ ok: true, signed_out: true }) : undefined)
  await page.get(setup).trigger('click')
  await settle()
  expect(page.find('.code-boxes').exists()).toBe(false)
  expect(assign).toHaveBeenCalledOnce()
  expect(takeDoneNotice()?.text).toContain('Two-step verification is off')
})

it.each(['confirm', 'off'])('renews staff passkey proof before finishing two-step %s', async action => {
  const state = memberState()
  Object.assign(state.signedIn!, { staff: true, twoStep: action === 'off' })
  let tries = 0
  const { page, settle, calls, context } = await memberPage(AccountSecurityPage, state, (path, init) => {
    if (path === totp && init.method === 'POST') return Response.json({ secret: '•', otpauth_url: '' })
    if (path === totp + '/confirm' || (path === totp && init.method === 'DELETE')) {
      if (!tries++) return Response.json({ reauth_required: true, error: 'confirm with a passkey it had before you signed in' }, { status: 403 })
      return Response.json({ ok: true, recovery_codes: ['••••'] })
    }
  })
  const prove = async () => {
    expect(context.reauth.value).toMatchObject({ open: true, hasPasskey: true, hasPassword: false })
    await accountsApi.passkeyReauthOptions()
    await accountsApi.passkeyReauth('fixture-reauth', { id: 'key', response: { signature: 'test' } })
    context.submitReauth({})
    await settle()
  }
  await page.get(setup).trigger('click')
  await settle()
  if (action === 'confirm') await prove()
  await page.get('.code-boxes input').setValue('012345')
  await page.findAll('.a-dialog button').wrappers.find(b => b.text() === (action === 'off' ? 'Turn off' : 'Turn on'))!.trigger('click')
  await settle()
  expect(tries).toBe(1)
  await prove()
  expect(tries).toBe(2)
  expect(calls(action === 'off' ? totp : totp + '/confirm').map(c => JSON.parse(String(c.body)))).toEqual([{ code: '012345' }, { code: '012345' }])
  expect(page.find('[data-tid="codes-saved"]').exists()).toBe(action === 'confirm')
})

it('keeps the dialog open until a recovery code request finishes', async () => {
  let finish!: (result: { ok: boolean, recovery_codes: string[] }) => void
  vi.spyOn(accountsApi, 'newRecoveryCodes').mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const { page, settle } = await memberPage(AccountSecurityPage)
  await page.get(setup).trigger('click')
  await page.findAll('button').wrappers.find(b => b.text() === 'New recovery codes')!.trigger('click')
  await page.get('.a-dialog-scrim').trigger('keydown.esc')
  expect(page.find('.a-dialog').exists()).toBe(true)
  finish({ ok: true, recovery_codes: ['••••'] })
  await settle()
  expect(page.get('[data-tid="codes-saved"]').exists()).toBe(true)
})

it('explains the account role before a deletion can be scheduled', async () => {
  const { page, settle } = await memberPage(AccountPrivacyPage, memberState(), (path, init) =>
    path === '/v1/me' && init.method === 'DELETE'
      ? Response.json({ code: 'two_custodians_required', error: 'fixture_detail' }, { status: 409 })
      : undefined)
  await page.get('[data-tid="privacy-delete-btn"]').trigger('click')
  await page.get('[data-tid="delete-confirm-checkbox"]').setChecked()
  await page.get('[data-tid="delete-confirm-submit"]').trigger('click')
  await settle()
  expect(toastState.items[0].text).toMatch(/administrator/i)
  expect(page.get('.a-dialog').text()).toContain('when my account is deleted')
})

it('reports a verified address without claiming a new message was sent', async () => {
  const state = memberState()
  state.signedIn!.verified = false
  const { default: Profile } = await import('../views/account/AccountProfilePage.vue')
  const { page, settle } = await memberPage(Profile, state, path => {
    if (path === '/v1/me/email/verification') {
      state.signedIn!.verified = true
      return Response.json({ ok: true, already_verified: true })
    }
  })
  await page.findAll('button').wrappers.find(b => b.text() === 'Resend the email')!.trigger('click')
  await settle()
  expect(toastState.items[0].text).toBe('This email is already verified.')
  expect(page.text()).not.toContain('Resend the email')
})

it('updates the page when recovery codes are no longer available', async () => {
  const { page, settle, state } = await memberPage(AccountSecurityPage, memberState(), path => {
    if (path === totp + '/recovery-codes') {
      state.signedIn!.twoStep = false
      return problem(409, 'fixture_detail')
    }
  })
  await page.get(setup).trigger('click')
  await page.findAll('button').wrappers.find(b => b.text() === 'New recovery codes')!.trigger('click')
  await settle()
  expect(page.find('.a-dialog').exists()).toBe(false)
  expect(page.get(setup).text()).toBe('Turn on')
  expect(toastState.items[0].text).toBe('Check your settings and try again.')
})

it.each(['confirm', 'off'])('distinguishes a service interruption from an incorrect code on %s', async action => {
  const state = memberState()
  state.signedIn!.twoStep = action === 'off'
  const { page, settle } = await memberPage(AccountSecurityPage, state, (path, init) => {
    if (path === totp && init.method === 'POST') return Response.json({ secret: '•', otpauth_url: '' })
    if (path === totp + '/confirm' || (path === totp && init.method === 'DELETE')) return problem(503, 'fixture_detail')
  })
  await page.get(setup).trigger('click')
  await settle()
  await page.get('.code-boxes input').setValue('012345')
  await page.findAll('.a-dialog button').wrappers.find(b => b.text() === (action === 'off' ? 'Turn off' : 'Turn on'))!.trigger('click')
  await settle()
  expect(page.get('.a-dialog').text()).toContain('Check your settings and try again.')
  expect(page.text()).not.toContain('fixture_detail')
})
