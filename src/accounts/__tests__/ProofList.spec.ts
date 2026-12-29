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
async function staff (extra: Record<string, unknown> | undefined, accept = (body: Record<string, unknown>) => !!body.password && body.code === '123456') {
  vi.mocked(createPasskey).mockClear()
  const state = memberState()
  state.signedIn!.staff = true
  const writes: Array<Record<string, unknown>> = []
  const screen = await memberPage(AccountSecurityPage, state, (path, init) => {
    if (path !== keys || init.method !== 'POST') return
    const body = JSON.parse(String(init.body))
    writes.push(body)
    if (body.ceremony_id && accept(body)) return Response.json({ id: 'added', name: 'Device' })
    return problem(403, 'reauth_required', { reauth_required: true, detail: 'enter a current code from your authenticator app', ...extra })
  })
  await screen.page.get(add).trigger('click')
  await screen.settle()
  return { ...screen, writes }
}

it('asks for the list without a ceremony or a proof', async () => {
  const { writes, context } = await staff({ possible_proofs: ['passkey', 'password_app_code'] })
  expect(writes).toEqual([{ ceremony_id: '', credential: { id: '', response: { clientDataJSON: '' } }, name: '' }])
  expect(createPasskey).not.toHaveBeenCalled()
  expect(context.reauth.value).toMatchObject({ open: true, hasPasskey: true, hasPassword: true, needsCode: true, allowRecovery: false })
  expect(context.reauth.value.reason).not.toMatch(/extra permissions/)
  context.cancelReauth()
})

it('sends the password and the code with the write itself, with no second sign-in', async () => {
  const { writes, context, state, page, settle } = await staff({ possible_proofs: ['password_app_code'] })
  context.submitReauth({ password, code: '123456' })
  await settle()
  expect(writes[1]).toMatchObject({ ceremony_id: 'create', password, code: '123456' })
  expect(state.seen).not.toContain('POST /v1/auth/sign-in')
  expect(page.find('[data-tid="passkey-added"]').exists()).toBe(true)
})

it('stays with the passkey only when the server sends no list', async () => {
  const { context } = await staff(undefined)
  expect(context.reauth.value).toMatchObject({ open: true, hasPasskey: true, hasPassword: false, listed: false })
  expect(context.reauth.value.reason).toMatch(/needs one you already have/)
  context.cancelReauth()
})

it('never offers email to staff', async () => {
  const { context } = await staff({ possible_proofs: ['email_code', 'email_app_code'] })
  expect(context.reauth.value).toMatchObject({ open: true, hasPasskey: false, hasPassword: false, listed: true })
  expect(document.body.textContent).not.toMatch(/by email/i)
  context.cancelReauth()
})

it('after a second refusal asks no more, and names no recovery code', async () => {
  const { context, settle } = await staff({ possible_proofs: ['password_app_code'] }, () => false)
  context.submitReauth({ password, code: '123456' })
  await settle()
  expect(context.reauth.value.open).toBe(true)
  context.submitReauth({ password, code: '654321' })
  await settle()
  expect(context.reauth.value.open).toBe(false)
  expect(toastState.items[0].text).toMatch(/new code from your authenticator app/)
  expect(toastState.items[0].text).not.toMatch(/recovery/)
})
