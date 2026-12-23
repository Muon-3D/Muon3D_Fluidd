/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { announceAccount } from '../account-events'
import {
  fetchWithSession, heldSessionFor, mayHaveSession, needsBindings, printerSessionFor, resetPrinterSessions,
  setEndpointResolver, socketUrlWithTicket, SESSION_HEADER
} from '../printer-session'

// KAN-9775 / KAN-12442: from an https page a plain address gets no claim, no session header, no ticket and no probe. The
// page of the other specs is http, so these guards are only exercised here.
const claim = vi.fn()
vi.mock('../api', () => ({
  cloudApi: { lanClaim: (...a: unknown[]) => claim(...a) },
  storedToken: () => 'cloud-token'
}))

const SECURE = 'https://abcdefghijklmnopqrst.muonlan.net'
const PLAIN = 'http://192.168.1.50'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const seen: Array<{ url: string, session: string | null }> = []
const fetcher = vi.fn(async (url: string, init: RequestInit = {}) => {
  seen.push({ url, session: new Headers(init.headers).get(SESSION_HEADER) })
  const path = new URL(url).pathname
  if (path === '/muon/session' && !init.method) return json(200, { gate: 1 })
  if (path === '/muon/session') return json(200, { session: 'sess-1', role: 'operator', expires_at: Math.floor(Date.now() / 1000) + 900 })
  if (path.endsWith('/ws-ticket')) return json(200, { ticket: 'tk-1', expires_in: 30 })
  return json(200, {})
}) as unknown as (u: string, i?: RequestInit) => Promise<Response>

beforeEach(() => {
  seen.length = 0
  announceAccount({ signedIn: true, id: 'a1', name: null })
  setEndpointResolver(o => (o === SECURE || o === PLAIN ? 'e1' : null), async () => {})
  resetPrinterSessions()
  claim.mockReset()
  claim.mockResolvedValue({ claim: 'abcd' })
})

describe('sessions from an https page (KAN-12442)', () => {
  it('a secure name can have a session', async () => {
    expect(mayHaveSession(`${SECURE}/x`)).toBe(true)
    await fetchWithSession(`${SECURE}/x`, {}, fetcher)
    expect(heldSessionFor(SECURE)).toBe('sess-1')
    expect(await socketUrlWithTicket('wss://abcdefghijklmnopqrst.muonlan.net/websocket', fetcher)).toMatch(/muon_ticket=tk-1$/)
  })

  it('a plain address has none: nothing held, nothing to load, no claim, no probe, no header, no ticket', async () => {
    expect(mayHaveSession(`${PLAIN}/x`)).toBe(false)
    expect(needsBindings(`${PLAIN}/websocket`)).toBe(false)
    expect(await printerSessionFor(`${PLAIN}/x`, fetcher)).toBeNull()
    expect(heldSessionFor(PLAIN)).toBeNull()
    await fetchWithSession(`${PLAIN}/x`, {}, fetcher)
    expect(await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)).toBe('ws://192.168.1.50/websocket')
    expect(claim).not.toHaveBeenCalled()
    expect(seen).toEqual([{ url: `${PLAIN}/x`, session: null }])
  })
})
