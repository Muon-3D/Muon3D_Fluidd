import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { accountsApi } from '../services/account-api'
import { clearTokensNow } from '../services/api'
import { confirmationChoices, possibleProofs } from '../services/confirmation'
import { HELP_URL } from '../services/links'
import AccountReauthDialog from '../views/account/AccountReauthDialog.vue'

const here = '[data-tid="reauth-passkey"]'
const phone = '[data-tid="reauth-phone"]'
const security = '[data-tid="reauth-security"]'
const passwordRow = '[data-tid="reauth-password"]'
const field = '#acct-reauth-password'
const hint = 'muon.accounts.passkey.a'
const bytes = new Uint8Array([1]).buffer
const key = { id: 'AQ', type: 'public-key', rawId: bytes, response: { signature: bytes, clientDataJSON: bytes } }
const allowCredentials = [{ id: key.id, transports: ['internal', 'hybrid', 'usb'], type: key.type }]
const get = vi.fn()
const open = (props = {}) => mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
  propsData: { open: true, hasPasskey: true, accountId: 'a', needsCode: true, ...props }
})
const order = (w: ReturnType<typeof open>) => w.findAll('.reauth__row').wrappers.map(row => row.attributes('data-tid'))

beforeEach(() => {
  get.mockReset().mockResolvedValue(key)
  vi.stubGlobal('PublicKeyCredential', class {})
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get } })
  vi.spyOn(accountsApi, 'passkeyReauthOptions').mockResolvedValue({
    ceremony_id: 'one',
    expires_at: Date.now() / 1000 + 60,
    options: { publicKey: { challenge: 'AQ', allowCredentials, userVerification: 'required' } }
  })
  vi.spyOn(accountsApi, 'passkeyReauth').mockResolvedValue({ ok: true })
})
afterEach(() => {
  localStorage.clear()
  Reflect.deleteProperty(navigator, 'credentials')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([
  ['local', here, ['client-device']],
  ['phone', phone, ['hybrid']],
  ['security key', security, ['security-key']]
])('asks on a press only, for this account’s keys, without immediate mediation: %s', async (name, row, hints) => {
  const w = open()
  expect(get).not.toHaveBeenCalled()
  expect(accountsApi.passkeyReauthOptions).not.toHaveBeenCalled()
  await w.get(row).trigger('click')
  await vi.waitFor(() => expect(w.emitted('submit')).toEqual([[{}]]))
  const request = get.mock.calls[0][0]
  expect(request.mediation).toBeUndefined()
  expect(request.publicKey).toMatchObject({ hints, userVerification: 'required', allowCredentials: [{ id: bytes, transports: allowCredentials[0].transports }] })
  expect(localStorage.getItem(hint)).toBe(name === 'local' ? 'yes' : null)
  w.destroy()
})

it('puts this device first only where a passkey is remembered for this account', () => {
  localStorage.setItem('muon.accounts.passkey.b', 'yes')
  const unknown = open()
  expect(order(unknown)).toEqual(['reauth-phone', 'reauth-passkey', 'reauth-security', 'reauth-password'])
  expect(unknown.get(here).text()).toContain('Passkey on this device')
  expect(unknown.get(phone).text()).toContain('Passkey on your phone')
  expect(unknown.get(phone).text()).toContain('Scan a QR code with your phone')
  expect(unknown.get('a').attributes('href')).toBe(HELP_URL)
  unknown.destroy()
  localStorage.setItem(hint, 'yes')
  const known = open()
  expect(order(known)).toEqual(['reauth-passkey', 'reauth-phone', 'reauth-security', 'reauth-password'])
  known.destroy()
})

it('opens the password fields in place on a press, and at once where it is the only way', async () => {
  const w = open()
  expect(w.find(field).exists()).toBe(false)
  expect(w.get(passwordRow).attributes('aria-expanded')).toBe('false')
  expect(w.get(passwordRow).text()).toContain('Password and authenticator code')
  await w.get(passwordRow).trigger('click')
  expect(w.get(passwordRow).attributes('aria-expanded')).toBe('true')
  await w.get(field).setValue('•••')
  await w.get('form').trigger('submit')
  await w.get('[data-tid="reauth-back"]').trigger('click')
  expect((w.get(field).element as HTMLInputElement).value).toBe('')
  expect(w.get(phone).exists()).toBe(true)
  w.destroy()
  const only = open({ hasPasskey: false, needsCode: false })
  expect(only.get(field).exists()).toBe(true)
  expect(only.get(passwordRow).text()).not.toContain('authenticator')
  only.destroy()
})

it.each(['NotAllowedError', 'AbortError'])('returns to the list on %s without submitting', async name => {
  get.mockRejectedValueOnce(new DOMException('', name))
  const w = open({ staff: true, hasPassword: false })
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(w.text()).toContain('cancelled'))
  expect(order(w)).toEqual(['reauth-phone', 'reauth-passkey', 'reauth-security'])
  expect(w.get(phone).attributes('aria-disabled')).toBeUndefined()
  expect(w.text()).toMatch(/administrator/)
  expect(w.find('[role=alert]').exists()).toBe(false)
  expect(accountsApi.passkeyReauth).not.toHaveBeenCalled()
  w.destroy()
})

it('hides only this device on a definite miss and says so', async () => {
  localStorage.setItem(hint, 'yes')
  get.mockRejectedValueOnce(new DOMException('', 'NotFoundError'))
  const w = open()
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(w.find(here).exists()).toBe(false))
  expect(w.text()).toContain('No passkey for this account on this device')
  expect(order(w)).toEqual(['reauth-phone', 'reauth-security', 'reauth-password'])
  expect(localStorage.getItem(hint)).toBeNull()
  w.destroy()
})

it('does not submit or remember after sign-out during confirmation', async () => {
  get.mockImplementationOnce(async () => { clearTokensNow(); return key })
  const w = open()
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
  expect(accountsApi.passkeyReauth).not.toHaveBeenCalled()
  expect(w.emitted('submit')).toBeUndefined()
  expect(localStorage.getItem(hint)).toBeNull()
  w.destroy()
})

it('never broadens an empty account allow list to all discoverable keys', async () => {
  vi.mocked(accountsApi.passkeyReauthOptions).mockResolvedValueOnce({
    ceremony_id: 'one',
    expires_at: Date.now() / 1000 + 60,
    options: { publicKey: { challenge: 'AQ', allowCredentials: [] } }
  })
  const w = open()
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(w.text()).toContain('No passkey found'))
  expect(get).not.toHaveBeenCalled()
  expect(order(w)).toEqual(['reauth-password'])
  w.destroy()
})

const me = (staff: boolean, passkeys = 1) => ({
  account: { id: 'a' },
  staff_roles: staff ? ['admin'] : [],
  sign_in: { password: true, passkeys, two_step: true }
}) as unknown as Parameters<typeof confirmationChoices>[0]

it('reads only the names it knows, and nothing from a missing list', () => {
  expect(possibleProofs({})).toBeUndefined()
  expect(possibleProofs({ possible_proofs: 'passkey' })).toBeUndefined()
  expect(possibleProofs({ possible_proofs: ['passkey', 'email_code', 'email_app_code', 'other', 1] })).toEqual(['passkey'])
  expect(confirmationChoices(me(true), 'enroll', {})).toMatchObject({ listed: false, hasPasskey: true, hasPassword: false })
})

it.each([
  [['passkey'], { hasPasskey: true, hasPassword: false, recentOnly: false }],
  [['password_app_code'], { hasPasskey: false, hasPassword: true, needsCode: true, allowRecovery: false }],
  [['password_recovery_code'], { hasPassword: true, needsCode: true, allowRecovery: true }],
  [['password'], { hasPassword: true, needsCode: false }],
  [['recent_sign_in'], { hasPassword: false, recentOnly: true }],
  [['email_code', 'email_app_code'], { hasPasskey: false, hasPassword: false, recentOnly: false, listed: true }]
])('offers what the list names when adding a passkey: %j', (list, expected) => {
  expect(confirmationChoices(me(true), 'enroll', { possible_proofs: list })).toMatchObject(expected)
})

it('ignores a list for any other change', () => {
  for (const mode of ['normal', 'method', 'password'] as const) {
    expect(confirmationChoices(me(false), mode, { possible_proofs: [] })).toMatchObject({ listed: false, hasPassword: true })
  }
})

it('shows a later way disabled with its date, and drops a bad or missing date', async () => {
  const year = new Date().getFullYear() + 1
  const answer = {
    possible_proofs: ['passkey'],
    proofs_later: [
      { proof: 'password_app_code', from: `${year}-01-03T12:00:00Z` },
      { proof: 'password', from: 'soon' },
      { proof: 'recent_sign_in' },
      { proof: 'email_code', from: `${year}-01-03` },
      null
    ]
  }
  const w = open(confirmationChoices(me(true), 'enroll', answer))
  const later = w.findAll('[data-tid="reauth-later"]')
  expect(later.length).toBe(1)
  expect(later.at(0).attributes('aria-disabled')).toBe('true')
  expect(later.at(0).text()).toContain('Password and authenticator code')
  expect(later.at(0).text()).toContain('Works from January 3')
  await later.at(0).trigger('click')
  expect(w.find(field).exists()).toBe(false)
  expect(w.emitted('submit')).toBeUndefined()
  w.destroy()
})

it.each([[true, 'Ask another administrator'], [false, 'Sign in again another way']])('says what to do where the list is empty, staff %s', (staff, sentence) => {
  const w = open(confirmationChoices(me(staff as boolean), 'enroll', { possible_proofs: [] }))
  expect(w.findAll('.reauth__row').length).toBe(0)
  expect(w.text()).toContain(sentence)
  expect(w.find('form').exists()).toBe(false)
  w.destroy()
})

it('asks for an authenticator code only where a recovery code does not count', async () => {
  const w = open(confirmationChoices(me(true), 'enroll', { possible_proofs: ['password_app_code'] }))
  expect(w.text()).toContain('Then enter a code from your authenticator app.')
  expect(w.text()).not.toContain('recovery')
  await w.get(field).setValue('•••')
  await w.get('form').trigger('submit')
  expect(w.find('[data-tid="use-recovery"]').exists()).toBe(false)
  w.destroy()
})
