import Vue from 'vue'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpClientPlugin } from '../httpClient'
import { fetchWithSession, heldSessionFor, resetPrinterSessions, setEndpointResolver, SESSION_HEADER } from '@/services/muon-cloud/printer-session'
import { announceAccount } from '@/services/muon-cloud/account-events'

// KAN-9775: the axios hook sends the held printer session only to the printer it belongs to, and a refusal by the gate
// is not Moonraker refusing the user's sign-in.
vi.mock('@/services/muon-cloud/api', async importOriginal => ({
  ...(await importOriginal<object>()),
  cloudApi: { lanClaim: async () => ({ claim: 'abcd' }) },
  storedToken: () => 'cloud-token'
}))

const store = { state: { config: { apiUrl: '' } }, dispatch: vi.fn(async () => false), commit: vi.fn() }
const P = 'http://192.168.1.50'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const gateFetch = async (url: string, init: RequestInit = {}) => {
  const path = new URL(url).pathname
  if (path === '/muon/session' && !init.method) return json(200, { gate: 1 })
  if (path === '/muon/session') return json(200, { session: 'sess-1', role: 'viewer', expires_at: Math.floor(Date.now() / 1000) + 900 })
  return json(200, {})
}

let seen: Array<{ url: string, session: string | null }> = []
function answer (status: number, body: unknown) {
  seen = []
  Vue.$httpClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    seen.push({ url: Vue.$httpClient.getUri(config), session: (config.headers.get(SESSION_HEADER) as string | undefined) ?? null })
    if (status < 400) return { data: body, status, statusText: '', headers: {}, config }
    throw new AxiosError('refused', 'ERR_BAD_REQUEST', config, {}, { data: body, status, statusText: '', headers: {}, config })
  }
}

describe('the printer session on the axios hook (KAN-9775)', () => {
  beforeEach(async () => {
    store.dispatch.mockClear()
    HttpClientPlugin.install(Vue, { store: store as any })
    announceAccount({ signedIn: true, id: 'a1', name: null })
    setEndpointResolver(o => (o === P ? 'e1' : null))
    resetPrinterSessions()
    await fetchWithSession(`${P}/x`, {}, gateFetch)
    expect(heldSessionFor(P)).toBe('sess-1')
  })

  it('goes only to the bound origin: not another address, not a relative one', async () => {
    answer(200, {})
    await Vue.$httpClient.get(`${P}/printer/info`)
    await Vue.$httpClient.get('http://192.168.1.99/printer/info')
    await Vue.$httpClient.get('http://192.168.1.50:7125/printer/info')
    await Vue.$httpClient.get('/printer/info')
    expect(seen.map(s => s.session)).toEqual(['sess-1', null, null, null])
  })

  it('a gate 401 (session_required) does not sign the user out', async () => {
    answer(401, { error: 'session_required' })
    await expect(Vue.$httpClient.get(`${P}/printer/info`)).rejects.toBeInstanceOf(AxiosError)
    expect(store.dispatch).not.toHaveBeenCalledWith('auth/logout')
  })

  it('a Moonraker 401 still does', async () => {
    answer(401, { error: { message: 'Unauthorized' } })
    await expect(Vue.$httpClient.get(`${P}/printer/info`)).rejects.toBeInstanceOf(AxiosError)
    expect(store.dispatch).toHaveBeenCalledWith('auth/logout')
  })

  it('a session_invalid forgets the session, so it is not sent again', async () => {
    answer(401, { error: 'session_invalid' })
    await expect(Vue.$httpClient.get(`${P}/printer/info`)).rejects.toBeInstanceOf(AxiosError)
    expect(heldSessionFor(P)).toBeNull()
    expect(store.dispatch).not.toHaveBeenCalledWith('auth/logout')
  })
})
