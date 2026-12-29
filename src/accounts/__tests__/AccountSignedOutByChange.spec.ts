import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { defineComponent, h, provide, ref } from 'vue'
import { takeDoneNotice } from '../services/notices'
import { signInAfter, accountsApi } from '../services/account-api'
import AccountProfilePage from '../views/account/AccountProfilePage.vue'
import AccountSecurityPage from '../views/account/AccountSecurityPage.vue'
import { startAccountView } from '../services/shown-account'
import { ACCOUNT_PAGE_KEY, type AccountPageState } from '../views/account/page-state'
import { settled } from '../../../tests/unit/settled'

vi.mock('vue-router/composables', () => ({ useRoute: () => ({ path: '/account/security', query: {}, hash: '' }), useRouter: () => ({ replace: vi.fn() }) }))

/** What the page shows, however long a slow machine takes to show it: no fixed number of rounds (KAN-13965). */
const shown = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 10 })
let calls: Array<{ call: string, body: unknown }>
let assign: ReturnType<typeof vi.fn>
const refreshMe = vi.fn(async () => {})

function mountPage (Page: unknown, me: Record<string, unknown> = {}) {
  const state = {
    me: ref({ account: { email: 'cat@example.test', name: 'Cat' }, email_verified: true, sign_in: { password: true, passkeys: 0, identities: [], two_step: false }, ...me }),
    printers: ref([]),
    online: ref(true),
    writesDisabled: ref(false),
    reloadKey: ref(0),
    refreshMe,
    withReauth: async (fn: (body: object) => Promise<unknown>) => fn({})
  } as unknown as AccountPageState
  const Host = defineComponent({ setup () { provide(ACCOUNT_PAGE_KEY, state); return () => h(Page as ComponentOptions<Vue>) } })
  return mount(Host as unknown as ComponentOptions<Vue>, { stubs: { 'router-link': true, 'qrcode-vue': true, ProfileImages: true } })
}

let view: ReturnType<typeof startAccountView>
beforeEach(async () => {
  view = startAccountView()
  localStorage.setItem('muon.accounts.token', 'account-token')
  calls = []
  refreshMe.mockClear()
  assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, pathname: '/account/security', hostname: 'localhost', protocol: 'http:', origin: 'http://localhost', assign })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ call: `${init?.method ?? 'GET'} ${url}`, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (url === '/v1/me') return Response.json({ account: { id: 'a' } })
    if (url === '/v1/me/totp') return new Response(JSON.stringify({ secret: 'ABCDEFGH', otpauth_url: 'otpauth://totp/x?secret=ABCDEFGH' }))
    if (url === '/v1/me/totp/confirm') return new Response(JSON.stringify({ ok: true, recovery_codes: ['aaaa-bbbb', 'cccc-dddd'], signed_out: true }))
    return new Response(JSON.stringify({ ok: true, passkeys: [], identities: [], providers: [] }))
  }))
  await accountsApi.me()
})

afterEach(() => {
  view.close()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('keeps the recovery codes on the screen until they are saved, though every session has ended', async () => {
  const w = mountPage(AccountSecurityPage)
  const turnOn = () => w.findAll('button').wrappers.find(b => b.text() === 'Turn on')
  await shown(() => expect(turnOn()).toBeDefined())
  await turnOn()!.trigger('click')
  // The box is there at once; the secret it confirms is what the service sends.
  await shown(() => expect(w.text()).toContain('ABCDEFGH'))
  expect(w.findAll('.code-boxes input').length).toBe(6)
  const code = w.get('.code-boxes input')
  await code.setValue('123456')
  await code.trigger('keydown', { key: 'Enter', keyCode: 13 })
  await shown(() => expect(w.text()).toContain('aaaa-bbbb'))
  await settled(fetch, refreshMe, assign)
  // One more request would answer 401 and send the person to sign-in, without the codes.
  expect(refreshMe).not.toHaveBeenCalled()
  expect(assign).not.toHaveBeenCalled()
  expect(localStorage.getItem('muon.accounts.token')).toBeNull()
  // Another tab signs in while the codes are on the screen: its session stays.
  localStorage.setItem('muon.accounts.token', 'other-tab')
  await w.find('[data-tid="codes-saved"]').trigger('click')
  expect(assign).toHaveBeenCalledWith('/signin?return=%2Faccount%2Fsecurity')
  expect(localStorage.getItem('muon.accounts.token')).toBe('other-tab')
  expect(takeDoneNotice()?.text).toContain('Two-step verification is on.')
  w.destroy()
})

it('a change that signs you out ends on sign-in, which says once what happened', () => {
  const go = vi.fn()
  localStorage.setItem('muon.accounts.passkey.a', 'yes')
  signInAfter('password', go)
  expect(localStorage.getItem('muon.accounts.passkey.a')).toBeNull()
  expect(go).toHaveBeenCalledWith('/signin?return=%2Faccount%2Fsecurity')
  expect(takeDoneNotice()?.text).toBe('Password changed. Sign in with your new password.')
  expect(takeDoneNotice()).toBeNull()
  signInAfter('deletion', go)
  expect(go).toHaveBeenLastCalledWith('/signin?return=%2Faccount')
  expect(takeDoneNotice()?.text).toContain('press Keep my account')
})

it('asks for a new email address, and shows it as waiting until the link is opened', async () => {
  const w = mountPage(AccountProfilePage)
  await w.find('[data-tid="profile-edit-email"]').trigger('click')
  await w.find('#acct-new-email').setValue('cat@example.test')
  await w.find('[data-tid="profile-email-send"]').trigger('click')
  expect(w.text()).toContain('That is already your address.')
  await w.find('#acct-new-email').setValue('new@example.test')
  await w.find('[data-tid="profile-email-send"]').trigger('click')
  await shown(() => expect(calls).toContainEqual({ call: 'PUT /v1/me/email', body: { email: 'new@example.test' } }))
  w.destroy()

  const waiting = mountPage(AccountProfilePage, { email_pending: { address: 'new@example.test', expires_at: 1 } })
  expect(waiting.text()).toContain('Open the link we sent to new@example.test.')
  await waiting.find('[data-tid="profile-email-cancel"]').trigger('click')
  await shown(() => expect(calls.map(c => c.call)).toContain('DELETE /v1/me/email/pending'))
  waiting.destroy()
})
