import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { remembered } from './sign-in-fixture'
import { memberPage, memberState } from './member-fixture'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import AccountOverviewPage from '../views/account/AccountOverviewPage.vue'
import AccountReauthDialog from '../views/account/AccountReauthDialog.vue'
import { redirectToSignIn, signInAfter } from '../services/account-api'
import { ceremonyOpen } from '../services/confirmation'
import { signOut } from '../services/session'
import { startAccountView } from '../services/shown-account'
import { toastState } from '../ui/toast'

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
const after = '[data-tid="passkey-next-sign-in"]'
const password = '•'.repeat(12)
const next = 'The new passkey counts from your next sign-in.'
const app = 'Set up an authenticator app too'
const other = 'signed in with another account now'

function staffState (twoStep: boolean) {
  const state = memberState()
  Object.assign(state.signedIn!, { staff: true, twoStep })
  state.possibleProofs = ['passkey']
  state.lastPasskeyAt = null
  return state
}

async function addOn (page: typeof AccountSecurityPage | typeof AccountOverviewPage, state = memberState()) {
  const screen = await memberPage(page, state)
  await screen.page.get(page === AccountOverviewPage ? '[data-tid="checkup-action"]' : add).trigger('click')
  await screen.settle()
  return screen
}

it('names the shown account on the write, and saves nothing where another has signed in since', async () => {
  const state = memberState()
  state.signedIn!.passkeys = []
  state.signedInAt = new Date(Date.now() - 601000).toISOString()
  const screen = await addOn(AccountSecurityPage, state)
  const shown = screen.context.me.value!.account.id
  // Somebody else signs in while the dialog is open.
  const somebody = { ...remembered(1), password, verified: true, twoStep: false, passkeys: [] }
  const writes: Array<Record<string, unknown>> = []
  const real = screen.fetch.getMockImplementation()!
  screen.fetch.mockImplementation(async (path, init) => {
    if (path !== keys || init.method !== 'POST') return real(path, init)
    writes.push(JSON.parse(String(init.body)))
    return new Response(JSON.stringify({ code: 'account_changed', error: 'another account' }), { status: 409 })
  })
  state.accounts.push(somebody)
  screen.context.submitReauth({ password, code: '123456' })
  await screen.settle()
  expect(writes).toEqual([expect.objectContaining({ account_id: shown })])
  expect(toastState.items.map(item => item.text)).toEqual([expect.stringContaining(other)])
  expect(screen.page.find('[data-tid="passkey-added"]').exists()).toBe(false)
  expect(localStorage.getItem('muon.accounts.passkey.' + shown)).toBeNull()
})

it('tells staff with a passkey only what to do, and afterwards to set up an app', async () => {
  const state = staffState(false)
  const screen = await addOn(AccountSecurityPage, state)
  const dialog = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, { propsData: screen.context.reauth.value })
  const said = () => dialog.text() + document.body.textContent
  expect(said()).toContain('Use the passkey you already have. If it\'s on your phone, choose another device and scan the code.')
  expect(said()).toContain('Don\'t have it any more? Ask another admin.')
  expect(said()).not.toContain('Ask your account administrator')
  expect(said()).not.toContain(app)
  dialog.destroy()
  state.lastPasskeyAt = new Date().toISOString()
  screen.context.submitReauth({})
  await screen.settle()
  const line = screen.page.get(after)
  expect(line.text()).toContain(next)
  expect(line.get('a').text()).toContain(app)
  expect(line.get('a').attributes('href')).toBe('/account/security')
})

it.each([
  ['security', AccountSecurityPage], ['overview', AccountOverviewPage]
])('says on the %s page when a staff passkey counts, and nothing to anyone else', async (_, page) => {
  for (const staff of [true, false]) {
    const state = memberState()
    state.signedIn!.passkeys = []
    state.signedIn!.staff = staff
    state.signedInAt = new Date(Date.now() - 601000).toISOString()
    state.spentCodes.clear()
    const screen = await addOn(page, state)
    screen.context.submitReauth({ password, code: '123456' })
    await screen.settle()
    // A first staff passkey takes a second code.
    if (screen.context.reauth.value.open) {
      screen.context.submitReauth({ code: 'ABCD-1234' })
      await screen.settle()
    }
    expect(state.signedIn!.passkeys).toHaveLength(1)
    expect(screen.page.find(after).exists()).toBe(staff)
    if (staff) {
      expect(screen.page.get(after).text()).toContain(next)
      // They have an authenticator app already.
      expect(screen.page.get(after).text()).not.toContain(app)
    }
    screen.page.destroy()
  }
})

const hint = (id: string) => 'muon.accounts.passkey.' + id

it('forgets the hint where the server ended the session', async () => {
  const state = memberState()
  const screen = await memberPage(AccountSecurityPage, state)
  const id = screen.context.me.value!.account.id
  startAccountView()
  const view = startAccountView()
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ account: { id } })))
  await view.check('bearer', 'profile')
  localStorage.setItem(hint(id), 'yes')
  localStorage.setItem(hint('other'), 'yes')
  sessionStorage.clear()
  expect(redirectToSignIn(() => {})).toBe(true)
  expect(localStorage.getItem(hint(id))).toBeNull()
  expect(localStorage.getItem(hint('other'))).toBe('yes')
  view.close()
})

it('forgets the hint of the account shown when another one takes its place', async () => {
  const view = startAccountView()
  const profile = vi.fn()
    .mockResolvedValueOnce(Response.json({ account: { id: 'a' } }))
    .mockResolvedValueOnce(Response.json({ account: { id: 'b' } }))
  vi.stubGlobal('fetch', profile)
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload: vi.fn() } })
  await view.check('first', 'profile')
  localStorage.setItem(hint('a'), 'yes')
  await expect(view.check('second', 'profile')).rejects.toMatchObject({ code: 'account_changed' })
  expect(localStorage.getItem(hint('a'))).toBeNull()
  view.close()
  signInAfter('password', () => {})
})

it('forgets the hint on a sign-out from a page without an account view', async () => {
  localStorage.setItem(hint('a'), 'yes')
  localStorage.setItem(hint('other'), 'yes')
  localStorage.setItem('kept', 'yes')
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
  await signOut()
  expect(localStorage.getItem(hint('a'))).toBeNull()
  expect(localStorage.getItem(hint('other'))).toBeNull()
  expect(localStorage.getItem('kept')).toBe('yes')
})

it('uses an early set-up again only while the whole of the browser’s question fits', () => {
  vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
  expect(ceremonyOpen({}, 1_000_000 - 20_000)).toBe(true)
  // Four minutes old leaves one minute of a five-minute question.
  expect(ceremonyOpen({}, 1_000_000 - 240_000)).toBe(false)
  expect(ceremonyOpen({ timeout: 300000 }, 1_000_000 - 31_000)).toBe(false)
  expect(ceremonyOpen({ timeout: 60000 }, 1_000_000 - 31_000)).toBe(false)
})
