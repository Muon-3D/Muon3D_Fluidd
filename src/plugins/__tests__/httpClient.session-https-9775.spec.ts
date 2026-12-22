/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import Vue from 'vue'
import { type InternalAxiosRequestConfig } from 'axios'
import { beforeEach, expect, it, vi } from 'vitest'
import { HttpClientPlugin } from '../httpClient'
import { fetchWithSession, heldSessionFor, resetPrinterSessions, setEndpointResolver, SESSION_HEADER } from '@/services/muon-cloud/printer-session'
import { announceAccount } from '@/services/muon-cloud/account-events'

// KAN-9775 / KAN-12442: from an https page the axios hook sends the printer session to a secure name, never to a plain
// address, even one bound to the same printer.
vi.mock('@/services/muon-cloud/api', async importOriginal => ({
  ...(await importOriginal<object>()),
  cloudApi: { lanClaim: async () => ({ claim: 'abcd' }) },
  storedToken: () => 'cloud-token'
}))

const SECURE = 'https://abcdefghijklmnopqrst.muonlan.net'
const PLAIN = 'http://192.168.1.50'
const store = { state: { config: { apiUrl: '' } }, dispatch: vi.fn(async () => false), commit: vi.fn() }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const gateFetch = async (url: string, init: RequestInit = {}) => {
  const path = new URL(url).pathname
  if (path === '/muon/session' && !init.method) return json(200, { gate: 1 })
  if (path === '/muon/session') return json(200, { session: 'sess-1', role: 'viewer', expires_at: Math.floor(Date.now() / 1000) + 900 })
  return json(200, {})
}

beforeEach(async () => {
  HttpClientPlugin.install(Vue, { store: store as any })
  announceAccount({ signedIn: true, id: 'a1', name: null })
  setEndpointResolver(o => (o === SECURE || o === PLAIN ? 'e1' : null))
  resetPrinterSessions()
  await fetchWithSession(`${SECURE}/x`, {}, gateFetch)
  expect(heldSessionFor(SECURE)).toBe('sess-1')
})

it('goes to the secure name and not to a plain address of the same printer', async () => {
  const sent: Array<string | null> = []
  Vue.$httpClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push((config.headers.get(SESSION_HEADER) as string | undefined) ?? null)
    return { data: {}, status: 200, statusText: '', headers: {}, config }
  }
  await Vue.$httpClient.get(`${SECURE}/printer/info`)
  await Vue.$httpClient.get(`${PLAIN}/printer/info`)
  expect(sent).toEqual(['sess-1', null])
})
