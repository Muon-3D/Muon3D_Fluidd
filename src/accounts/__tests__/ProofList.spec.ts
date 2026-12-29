import { expect, it, vi } from 'vitest'
import { createPasskey } from '@/services/account/webauthn'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import { toastState } from '../ui/toast'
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

const keys = '/v1/me/passkeys'
const add = '[data-tid="passkey-add"]'
const password = '•'.repeat(12)

// A staff account with a passkey, and a server that names what it takes.
async function staff (ways: string[] | undefined, accept = (body: Record<string, unknown>) => !!body.password && body.code === '123456', onSave = ways) {
  vi.mocked(createPasskey).mockClear()
  const state = memberState()
  state.signedIn!.staff = true
  state.possibleProofs = ways
  const writes: Array<Record<string, unknown>> = []
  let ceremonies = 0
  const screen = await memberPage(AccountSecurityPage, state, (path, init) => {
    if (path === keys + '/options') {
      return Response.json({
        ceremony_id: 'ceremony-' + ++ceremonies,
        options: { publicKey: { challenge: 'Zm9v', timeout: 300000 } },
        ...(ways ? { possible_proofs: ways } : {})
      })
    }
    if (path !== keys || init.method !== 'POST') return
    const body = JSON.parse(String(init.body))
    writes.push(body)
    if (accept(body)) return Response.json({ id: 'added', name: 'Device' })
    return problem(403, 'reauth_required', { reauth_required: true, detail: 'enter a current code from your authenticator app', ...(onSave ? { possible_proofs: onSave } : {}) })
  })
  await screen.page.get(add).trigger('click')
  await screen.settle()
  return { ...screen, writes, ceremonies: () => ceremonies }
}

it('shows the ways from the options answer, before any write or device prompt', async () => {
  const { writes, context, ceremonies } = await staff(['passkey', 'password_app_code'])
  expect(ceremonies()).toBe(1)
  expect(writes).toEqual([])
  expect(createPasskey).not.toHaveBeenCalled()
  expect(context.reauth.value).toMatchObject({ open: true, hasPasskey: true, hasPassword: true, needsCode: true, allowRecovery: false })
  expect(context.reauth.value.reason).not.toMatch(/extra permissions/)
  context.cancelReauth()
})

it('creates one passkey with that ceremony and sends the password and code with the write', async () => {
  const { writes, context, state, page, settle, ceremonies } = await staff(['password_app_code'])
  context.submitReauth({ password, code: '123456' })
  await settle()
  expect(ceremonies()).toBe(1)
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({ ceremony_id: 'ceremony-1', password, code: '123456' })
  expect(state.seen).not.toContain('POST /v1/auth/sign-in')
  expect(page.find('[data-tid="passkey-added"]').exists()).toBe(true)
})

it('asks for a fresh ceremony where the choice took too long, and creates once', async () => {
  const { writes, context, settle, ceremonies } = await staff(['password_app_code'])
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301000)
  context.submitReauth({ password, code: '123456' })
  await settle()
  expect(ceremonies()).toBe(2)
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(writes[0]).toMatchObject({ ceremony_id: 'ceremony-2' })
})

it('stays with the passkey only when the server sends no list', async () => {
  const { context, writes } = await staff(undefined)
  expect(context.reauth.value).toMatchObject({ open: true, hasPasskey: true, hasPassword: false, listed: false })
  expect(context.reauth.value.reason).toMatch(/needs one you already have/)
  expect(writes).toEqual([])
  context.cancelReauth()
})

it('still takes the list from a refused write, without a second passkey', async () => {
  const { writes, context, settle } = await staff(undefined, body => !!body.password, ['password_app_code'])
  context.submitReauth({})
  await settle()
  expect(context.reauth.value).toMatchObject({ open: true, listed: true, hasPassword: true })
  context.submitReauth({ password, code: '123456' })
  await settle()
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(writes).toHaveLength(2)
})

it('never offers email to staff', async () => {
  const { context } = await staff(['email_code', 'email_app_code'])
  expect(context.reauth.value).toMatchObject({ open: true, hasPasskey: false, hasPassword: false, listed: true })
  expect(document.body.textContent).not.toMatch(/by email/i)
  context.cancelReauth()
})

it('after a second refusal asks no more, and names no recovery code', async () => {
  const { context, settle } = await staff(['password_app_code'], () => false)
  context.submitReauth({ password, code: '123456' })
  await settle()
  expect(context.reauth.value.open).toBe(true)
  context.submitReauth({ password, code: '654321' })
  await settle()
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(context.reauth.value.open).toBe(false)
  expect(toastState.items[0].text).toMatch(/new code from your authenticator app/)
  expect(toastState.items[0].text).not.toMatch(/recovery/)
})

it('never makes a second passkey by itself when the confirmation runs out after the first', async () => {
  vi.mocked(createPasskey).mockClear()
  const state = memberState()
  state.signedInAt = new Date(Date.now() - 601000).toISOString()
  state.signedIn!.passkeys = []
  const { page, context, settle } = await memberPage(AccountSecurityPage, state, (path, init) => {
    if (path === keys && init.method === 'POST') return problem(401, 'unauthorized')
  })
  await page.get(add).trigger('click')
  await settle()
  context.submitReauth({ password, code: '123456' })
  await settle()
  expect(createPasskey).toHaveBeenCalledOnce()
  expect(context.reauth.value.open).toBe(false)
  expect(toastState.items[0].text).toMatch(/expired/i)
})
