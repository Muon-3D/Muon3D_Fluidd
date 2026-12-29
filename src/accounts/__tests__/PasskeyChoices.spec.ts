import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { accountsApi } from '../services/account-api'
import { clearTokensNow } from '../services/api'
import { HELP_URL } from '../services/links'
import AccountReauthDialog from '../views/account/AccountReauthDialog.vue'

const here = '[data-tid="reauth-passkey"]'
const phone = '[data-tid="reauth-phone"]'
const hint = 'muon.accounts.passkey.a'
const bytes = new Uint8Array([1]).buffer
const key = { id: 'AQ', type: 'public-key', rawId: bytes, response: { signature: bytes, clientDataJSON: bytes } }
const allowCredentials = [{ id: key.id, transports: ['internal', 'hybrid', 'usb'], type: key.type }]
const get = vi.fn()
const capabilities = vi.fn()
const open = (props = {}) => mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
  propsData: { open: true, hasPasskey: true, accountId: 'a', needsCode: true, ...props }
})

beforeEach(() => {
  get.mockReset().mockResolvedValue(key)
  capabilities.mockReset().mockResolvedValue({ immediateGet: true })
  vi.stubGlobal('PublicKeyCredential', class { static getClientCapabilities = capabilities })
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

it('checks capability without a sheet and asks for immediate mediation only on a local tap', async () => {
  const w = open()
  await vi.waitFor(() => expect(capabilities).toHaveBeenCalledOnce())
  expect(get).not.toHaveBeenCalled()
  expect(accountsApi.passkeyReauthOptions).not.toHaveBeenCalled()
  expect(w.get(here).text()).toBe('A passkey on this device')
  expect(w.get(phone).text()).toBe('Your phone or a security key')
  expect(w.get('a').attributes('href')).toBe(HELP_URL)
  expect(w.text()).toContain('Then enter an authenticator or recovery code.')
  expect(w.text()).not.toContain('A code by email')
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(w.emitted('submit')).toEqual([[{}]]))
  expect(get.mock.calls[0][0]).toMatchObject({ mediation: 'immediate', publicKey: { userVerification: 'required', allowCredentials: [{ id: bytes }] } })
  expect(accountsApi.passkeyReauth).toHaveBeenCalledOnce()
  expect(localStorage.getItem(hint)).toBe('yes')
  w.destroy()
})

it('keeps phone, server transports and password after a local miss and never remembers the phone as local', async () => {
  get.mockRejectedValueOnce(new DOMException('', 'NotFoundError'))
  const w = open()
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(w.find(here).exists()).toBe(false))
  expect(w.get('#acct-reauth-password').exists()).toBe(true)
  expect(w.find('[role=alert]').exists()).toBe(false)
  expect(accountsApi.passkeyReauth).not.toHaveBeenCalled()
  await w.get(phone).trigger('click')
  await vi.waitFor(() => expect(w.emitted('submit')).toEqual([[{}]]))
  const request = get.mock.calls[1][0]
  expect(request.mediation).toBeUndefined()
  expect(request.publicKey).toMatchObject({ hints: ['hybrid', 'security-key'], allowCredentials: [{ id: bytes, transports: allowCredentials[0].transports }] })
  expect(localStorage.getItem(hint)).toBeNull()
  w.destroy()
})

it.each(['NotAllowedError', 'AbortError'])('keeps the alternatives on %s without submitting', async name => {
  get.mockRejectedValueOnce(new DOMException('', name))
  const w = open({ staff: true, hasPassword: false })
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(w.text()).toContain('cancelled'))
  expect(w.get(phone).attributes('aria-disabled')).toBeUndefined()
  expect(w.text()).toMatch(/administrator/)
  expect(w.find('form').exists()).toBe(false)
  expect(w.find('[role=alert]').exists()).toBe(false)
  expect(accountsApi.passkeyReauth).not.toHaveBeenCalled()
  w.destroy()
})

it('uses only this account’s yes when capability detection fails and preserves both unknown choices', async () => {
  capabilities.mockRejectedValue(new Error())
  localStorage.setItem('muon.accounts.passkey.b', 'yes')
  const w = open()
  expect(w.get(here).classes()).toContain('a-btn--secondary')
  expect(w.get(phone).classes()).toContain('a-btn--secondary')
  await w.setProps({ open: false })
  localStorage.setItem(hint, 'yes')
  await w.setProps({ open: true })
  expect(w.get(here).classes()).toContain('a-btn--primary')
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(w.emitted('submit')).toEqual([[{}]]))
  expect(get.mock.calls[0][0].mediation).toBeUndefined()
  w.destroy()
})

it('does not submit or restore a local hint after sign-out during confirmation', async () => {
  get.mockImplementationOnce(async () => { clearTokensNow(); return key })
  const w = open()
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
  expect(accountsApi.passkeyReauth).not.toHaveBeenCalled()
  expect(w.emitted('submit')).toBeUndefined()
  expect(localStorage.getItem(hint)).toBeNull()
  w.destroy()
})

it('offers a way back without carrying a password over to a passkey', async () => {
  const w = open()
  await w.get('#acct-reauth-password').setValue('•••')
  await w.get('form').trigger('submit')
  await w.get('[data-tid="reauth-back"]').trigger('click')
  expect((w.get('#acct-reauth-password').element as HTMLInputElement).value).toBe('')
  expect(w.get(phone).exists()).toBe(true)
  w.destroy()
})

it('keeps an advertised email proof separate from authenticator input', () => {
  const w = open({ emailOffered: true })
  expect(w.text()).toContain('A code by email')
  expect(w.find('.code-boxes').exists()).toBe(false)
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
  expect(w.find('#acct-reauth-password').exists()).toBe(true)
  w.destroy()
})

it('forgets a stale hint on a definite miss but keeps the phone and password available', async () => {
  localStorage.setItem(hint, 'yes')
  get.mockResolvedValueOnce(null)
  const w = open()
  await w.get(here).trigger('click')
  await vi.waitFor(() => expect(w.find(here).exists()).toBe(false))
  expect(localStorage.getItem(hint)).toBeNull()
  expect(w.get(phone).exists()).toBe(true)
  expect(w.get('#acct-reauth-password').exists()).toBe(true)
  w.destroy()
})
