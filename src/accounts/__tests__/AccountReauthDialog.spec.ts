import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { startAccountView } from '../services/shown-account'
import { accountsApi } from '../services/account-api'
import AccountReauthDialog from '../views/account/AccountReauthDialog.vue'
import { usePasskey } from '@/services/account/webauthn'
import { settled } from '../../../tests/unit/settled'

vi.mock('@/services/account/webauthn', () => ({
  passkeysSupported: () => true,
  usePasskey: vi.fn(async () => ({ id: 'cred-1', type: 'public-key', response: {} })),
  cancelledPasskey: (error: unknown) => error instanceof DOMException && error.name === 'NotAllowedError',
  createPasskey: vi.fn(),
  deviceLabel: () => 'Test device'
}))

// The account calls load the OAuth module with a dynamic import. Load it once up front: its first (cold) transform can take
// longer than any fixed number of ticks on a slow runner.
beforeAll(async () => { await import('../services/oauth') })

/** What the page shows, however long a slow machine takes to show it: no fixed number of rounds (KAN-13965). */
const shown = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 10 })

let view: ReturnType<typeof startAccountView> | undefined
async function stubReauthFetch () {
  view = startAccountView()
  const calls: string[] = []
  // The account pages' own bearer (KAN-9877), so no sign-in round trip comes first.
  localStorage.setItem('muon.accounts.token', 'account-token')
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = String(input)
    calls.push(url)
    if (url === '/v1/me') return Response.json({ account: { id: 'a' } })
    if (url === '/v1/me/reauth/passkey/options') {
      return new Response(JSON.stringify({
        ceremony_id: 'ceremony-1',
        options: { publicKey: { challenge: 'Zm9v', allowCredentials: [{ type: 'public-key', id: 'cred-1' }] } },
        expires_at: Math.floor(Date.now() / 1000) + 300
      }))
    }
    if (url === '/v1/me/reauth/passkey') {
      return new Response(JSON.stringify({ ok: true }))
    }
    return new Response(JSON.stringify({}), { status: 404 })
  }))
  await accountsApi.me()
  return calls
}

afterEach(() => {
  view?.close()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('AccountReauthDialog', () => {
  it('a passkey-only account confirms with a passkey and submits no password', async () => {
    const calls = await stubReauthFetch()
    const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
      propsData: { open: true, hasPassword: false, hasPasskey: true, reason: 'Confirm to continue.' }
    })
    expect(w.find('#acct-reauth-password').exists()).toBe(false)
    await w.find('[data-tid="reauth-passkey"]').trigger('click')
    await shown(() => expect(w.emitted('submit')).toEqual([[{}]]))
    expect(calls).toEqual(['/v1/me', '/v1/me', '/v1/me/reauth/passkey/options', '/v1/me', '/v1/me/reauth/passkey'])
    w.destroy()
  })

  it('a cancelled passkey sheet sends nothing and shows why', async () => {
    const calls = await stubReauthFetch()
    vi.mocked(usePasskey).mockRejectedValueOnce(new DOMException('Cancelled', 'NotAllowedError'))
    const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
      propsData: { open: true, hasPassword: false, hasPasskey: true, reason: 'Confirm to continue.' }
    })
    await w.find('[data-tid="reauth-passkey"]').trigger('click')
    await shown(() => expect(w.text()).toContain('Passkey confirmation cancelled. No action was sent.'))
    await settled(fetch)
    expect(calls).toEqual(['/v1/me', '/v1/me', '/v1/me/reauth/passkey/options'])
    expect(w.emitted('submit')).toBeUndefined()
    w.destroy()
  })

  it('a password account submits the form once with its password', async () => {
    const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
      propsData: { open: true, hasPassword: true, hasPasskey: false, needsCode: true, reason: 'Confirm to continue.' }
    })
    await w.find('#acct-reauth-password').setValue('secret-password')
    expect(w.find('.code-boxes').exists()).toBe(false)
    await w.get('form').trigger('submit')
    expect(w.emitted('submit')).toBeUndefined()
    expect(w.find('#acct-reauth-password').exists()).toBe(false)
    expect(w.text()).toContain('Authenticator code')
    const digits = w.findAll('.code-boxes input')
    expect(digits.length).toBe(6)
    await digits.at(0).setValue('123456')
    await digits.at(2).setValue('')
    await w.get('form').trigger('submit')
    expect(w.emitted('submit')).toBeUndefined()
    await digits.at(2).setValue('3')
    await w.find('form').trigger('submit')
    expect(w.emitted('submit')).toEqual([[{ password: 'secret-password', code: '123456' }]])
    w.destroy()
  })

  it('only accepts recovery text on request and clears credentials on cancel', async () => {
    const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
      propsData: { open: true, needsCode: true }
    })
    await w.get('#acct-reauth-password').setValue('••••')
    await w.get('form').trigger('submit')
    await w.get('[data-tid="use-recovery"]').trigger('click')
    expect(w.text()).toContain('Recovery code')
    await w.get('form input').setValue('ABCD-1234')
    await w.get('form').trigger('submit')
    expect(w.emitted('submit')).toEqual([[{ password: '••••', code: 'ABCD-1234' }]])
    await w.setProps({ open: false })
    await w.setProps({ open: true })
    expect((w.get('#acct-reauth-password').element as HTMLInputElement).value).toBe('')
    w.destroy()
  })
})

it('names the current confirmation method in the dialog heading', async () => {
  const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
    propsData: { open: true, needsCode: true }
  })
  await w.get('#acct-reauth-password').setValue('••••')
  await w.get('form').trigger('submit')
  expect(w.get('h2').text()).toBe('Enter your authenticator code')
  await w.get('[data-tid="use-recovery"]').trigger('click')
  expect(w.get('h2').text()).toBe('Enter a recovery code')
  await w.setProps({ open: false })
  await w.setProps({ open: true, hasPassword: false, hasPasskey: true })
  expect(w.get('h2').text()).toBe('Confirm with passkey')
  w.destroy()
})
