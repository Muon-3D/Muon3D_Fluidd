/**
 * Shared by the two cookie-passkey-step-up specs, one per console origin (KAN-9666). Not a spec itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markCookieSignedIn, resetCookieSession, setCookieMode } from '@/services/muon-cloud/session'
import { accountRequest, AccountError } from '../client'
import { confirmAccount } from '../confirmation'
import { confirmStaff } from '@/services/admin/client'

interface Call { path: string, method: string, headers: Record<string, string>, init: RequestInit }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const buffer = (...bytes: number[]) => new Uint8Array(bytes).buffer

export function stepUpTests (origin: string) {
  let calls: Call[] = []
  let gets: unknown[] = []
  let guardedAnswers = 0

  beforeEach(() => {
    localStorage.setItem('muon.cloud.url', origin)
    setCookieMode(true)
    markCookieSignedIn({ id: 'a1' })
    calls = []
    gets = []
    guardedAnswers = 0
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential () {})
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: {
        get: async (options: unknown) => {
          gets.push(options)
          return { id: 'YQ', rawId: buffer(1), type: 'public-key', response: { clientDataJSON: buffer(1), authenticatorData: buffer(2), signature: buffer(3) } }
        }
      }
    })
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(input)
      calls.push({ path: url.pathname, method: init.method ?? 'GET', headers: (init.headers ?? {}) as Record<string, string>, init })
      if (url.pathname === '/v1/me/reauth/passkey/options') return json({ ceremony_id: 'c1', options: { publicKey: { challenge: 'YQ' } }, expires_at: Date.now() / 1000 + 60 })
      if (url.pathname === '/v1/admin/session') return json({ actor: 'staff', staff_expires_at: Date.now() / 1000 + 120 })
      // The guarded action: refused until the person has confirmed, then it goes through.
      if (url.pathname === '/v1/me/passkeys/p1') return guardedAnswers++ === 0 ? json({ error: 'confirm it is you', reauth_required: true }, 403) : json({ ok: true })
      return json({ ok: true })
    }))
  })
  afterEach(() => {
    resetCookieSession()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    Reflect.deleteProperty(navigator, 'credentials')
    localStorage.clear()
  })

  function expectCookieCall (call: Call) {
    expect(Object.keys(call.headers).map(key => key.toLowerCase())).not.toContain('authorization')
    expect(call.headers['x-muon-csrf']).toBe('1')
    expect(call.init.credentials).toBe('same-origin')
  }

  describe(`passkey step-up in the cookie mode on ${origin}`, () => {
    it('succeeds end to end: options, the browser ceremony, the proof, and the guarded action retried', async () => {
      const error = await accountRequest('DELETE', '/v1/me/passkeys/p1').catch((e: unknown) => e)
      expect(error).toBeInstanceOf(AccountError)
      expect((error as AccountError).reauthRequired).toBe(true)
      await confirmAccount()
      await expect(accountRequest('DELETE', '/v1/me/passkeys/p1')).resolves.toEqual({ ok: true })
      expect(calls.map(call => `${call.method} ${call.path}`)).toEqual([
        'DELETE /v1/me/passkeys/p1',
        'POST /v1/me/reauth/passkey/options',
        'POST /v1/me/reauth/passkey',
        'DELETE /v1/me/passkeys/p1'
      ])
      expect(gets).toHaveLength(1)
      for (const call of calls) expectCookieCall(call)
      for (const call of calls) expect(call.init.credentials).toBe('same-origin')
    })

    it('the staff confirmation does the same, with no bearer', async () => {
      await confirmStaff()
      expect(calls.map(call => `${call.method} ${call.path}`)).toEqual([
        'POST /v1/me/reauth/passkey/options', 'POST /v1/me/reauth/passkey', 'POST /v1/admin/session'
      ])
      expect(gets).toHaveLength(1)
      for (const call of calls) expectCookieCall(call)
    })
  })
}
