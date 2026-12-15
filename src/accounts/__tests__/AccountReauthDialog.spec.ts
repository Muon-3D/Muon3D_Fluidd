import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import AccountReauthDialog from '../views/account/AccountReauthDialog.vue'
import { usePasskey } from '@/services/account/webauthn'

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

async function flush () {
  for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0))
}

function stubReauthFetch () {
  const calls: string[] = []
  // The account pages' own bearer (KAN-9877), so no sign-in round trip comes first.
  localStorage.setItem('muon.accounts.token', 'account-token')
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = String(input)
    calls.push(url)
    if (url === '/v1/me/reauth/passkey/options') {
      return new Response(JSON.stringify({
        ceremony_id: 'ceremony-1',
        options: { publicKey: { challenge: 'Zm9v' } },
        expires_at: Math.floor(Date.now() / 1000) + 300
      }))
    }
    if (url === '/v1/me/reauth/passkey') {
      return new Response(JSON.stringify({ ok: true }))
    }
    return new Response(JSON.stringify({}), { status: 404 })
  }))
  return calls
}

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('AccountReauthDialog', () => {
  it('a passkey-only account confirms with a passkey and submits no password', async () => {
    const calls = stubReauthFetch()
    const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
      propsData: { open: true, hasPassword: false, hasPasskey: true, reason: 'Confirm to continue.' }
    })
    expect(w.find('#acct-reauth-password').exists()).toBe(false)
    await w.find('[data-tid="reauth-passkey"]').trigger('click')
    await flush()
    expect(calls).toEqual(['/v1/me/reauth/passkey/options', '/v1/me/reauth/passkey'])
    expect(w.emitted('submit')).toEqual([[{}]])
    w.destroy()
  })

  it('a cancelled passkey sheet sends nothing and shows why', async () => {
    const calls = stubReauthFetch()
    vi.mocked(usePasskey).mockRejectedValueOnce(new DOMException('Cancelled', 'NotAllowedError'))
    const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
      propsData: { open: true, hasPassword: false, hasPasskey: true, reason: 'Confirm to continue.' }
    })
    await w.find('[data-tid="reauth-passkey"]').trigger('click')
    await flush()
    expect(calls).toEqual(['/v1/me/reauth/passkey/options'])
    expect(w.emitted('submit')).toBeUndefined()
    expect(w.text()).toContain('Passkey confirmation cancelled. No action was sent.')
    w.destroy()
  })

  it('ignores a passkey result after cancellation and reopening', async () => {
    const calls = stubReauthFetch()
    let finish!: () => void
    vi.mocked(usePasskey).mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({}) }))
    const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
      propsData: { open: true, hasPassword: true, hasPasskey: true }
    })
    expect(w.find('form').exists()).toBe(false)
    await w.find('[data-tid="reauth-passkey"]').trigger('click')
    await flush()
    await w.setProps({ open: false })
    await w.setProps({ open: true })
    finish()
    await flush()
    expect(calls).toEqual(['/v1/me/reauth/passkey/options'])
    expect(w.emitted('submit')).toBeUndefined()
    w.destroy()
  })

  it('a password account submits the form once with its password', async () => {
    const w = mount(AccountReauthDialog as unknown as ComponentOptions<Vue>, {
      propsData: { open: true, hasPassword: true, hasPasskey: false, needsCode: true, reason: 'Confirm to continue.' }
    })
    await w.find('#acct-reauth-password').setValue('secret-password')
    await w.find('#acct-reauth-code').setValue('123456')
    await w.find('form').trigger('submit')
    expect(w.emitted('submit')).toEqual([[{ password: 'secret-password', code: '123456' }]])
    w.destroy()
  })
})
