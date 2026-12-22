/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9775: the printer WebSocket and the gate (muon-link 8c995fef, gate.rs). The socket opens with a one-shot ticket
 * minted from the session (never the session in the address); a viewer's refused call comes back as the gate's JSON-RPC
 * error and is not retried as a guest; an open printer with no account opens as an open guest; the gate's 1008 close
 * (session ran out) is a quiet reconnect with a fresh ticket.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WebSocketClient } from '../socketClient'
import { resetPrinterSessions, setEndpointResolver, SESSION_HEADER } from '@/services/muon-cloud/printer-session'
import { announceAccount } from '@/services/muon-cloud/account-events'

const order: string[] = []
const gateRefuses = vi.hoisted(() => ({ on: false }))
vi.mock('@/api/httpClientActions', () => ({
  httpClientActions: {
    accessOneshotTokenGet: vi.fn(async () => {
      order.push('token')
      if (gateRefuses.on) throw Object.assign(new Error('gate'), { isAxiosError: true, response: { status: 401, data: { error: 'session_required' } } })
      return { data: { result: 't' } }
    })
  }
}))
let signedIn = true
const claim = vi.fn()
vi.mock('@/services/muon-cloud/api', async importOriginal => ({
  ...(await importOriginal<object>()),
  cloudApi: { lanClaim: (...a: unknown[]) => claim(...a) },
  storedToken: () => (signedIn ? 'cloud-token' : null)
}))

type Listener = (event: unknown) => void
const sockets: FakeSocket[] = []
class FakeSocket {
  readyState = 1
  listeners = new Map<string, Listener>()
  constructor (public url: string) { sockets.push(this) }
  addEventListener (name: string, fn: Listener) { this.listeners.set(name, fn) }
  send () {}
  closed = false
  close () { this.closed = true }
  emit (name: string, event: unknown) { this.listeners.get(name)?.(event) }
}

const store = () => ({ state: { socket: {}, files: {} }, dispatch: vi.fn(), commit: vi.fn() })
// A session only goes over https (a secure name) from this https page: a plain address gets none (KAN-12442).
const WS = 'wss://abcdefghijklmnopqrst.muonlan.net/websocket'
const ORIGIN = 'https://abcdefghijklmnopqrst.muonlan.net'
const PLAIN_WS = 'ws://192.168.2.3/websocket'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

let open = false
let n = 0
const calls: Array<{ path: string, method: string, session: string | null }> = []
function stubGate (role: string, opts: { locked?: boolean, gate?: boolean } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname
    const method = init.method ?? 'GET'
    if (path.endsWith('/ws-ticket')) order.push('ticket')
    calls.push({ path, method, session: new Headers(init.headers).get(SESSION_HEADER) })
    if (opts.gate === false) return json(404, {})
    if (path === '/muon/session' && method === 'GET') return json(200, { gate: 1, open })
    if (path === '/muon/session') return json(200, { session: `sess-${++n}`, role, expires_at: Math.floor(Date.now() / 1000) + 900, link_id: 'ab' })
    if (path === '/muon/session/ws-ticket' && opts.locked && !new Headers(init.headers).get(SESSION_HEADER)) { gateRefuses.on = true; return json(401, { error: 'session_required' }) }
    if (path === '/muon/session/ws-ticket') { gateRefuses.on = false; return json(200, { ticket: `tk-${calls.length}`, expires_in: 30 }) }
    return json(404, {})
  }))
}

beforeEach(() => {
  sockets.length = 0; calls.length = 0; order.length = 0; gateRefuses.on = false; n = 0; open = false; signedIn = true
  announceAccount({ signedIn: true, id: 'acct-1', name: null })
  setEndpointResolver(o => (o === ORIGIN ? 'e1' : null))
  resetPrinterSessions()
  claim.mockReset()
  claim.mockResolvedValue({ claim: 'ab'.repeat(8) })
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeSocket)
})
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); setEndpointResolver(null); resetPrinterSessions()
  announceAccount({ signedIn: false, id: null, name: null })
})

it("a viewer's socket opens with a ticket from the viewer session, and the gate's refusal of a pause is surfaced, not retried as a guest", async () => {
  stubGate('viewer')
  const s = store()
  const client = new WebSocketClient({ url: WS, reconnectEnabled: true, store: s } as never)
  await client.connect()
  expect(sockets).toHaveLength(1)
  expect(sockets[0].url).toMatch(/^wss:\/\/abcdefghijklmnopqrst\.muonlan\.net\/websocket\?muon_ticket=tk-\d+&token=t$/)
  expect(sockets[0].url).not.toContain('sess-')
  expect(calls.find(c => c.path.endsWith('/ws-ticket'))?.session).toBe('sess-1')
  const before = calls.length
  // The gate answers a viewer's printer.print.pause locally with its policy error and never forwards it.
  sockets[0].emit('message', { data: JSON.stringify({ jsonrpc: '2.0', error: { code: -32001, message: 'muon-link policy refused this request: a viewer may not pause' }, id: 8 }) })
  expect(s.dispatch).toHaveBeenCalledWith('socket/onSocketError', expect.objectContaining({ code: -32001 }))
  await vi.advanceTimersByTimeAsync(5000)
  expect(sockets).toHaveLength(1)
  expect(calls).toHaveLength(before)
  expect(claim).toHaveBeenCalledTimes(1)
})

it('an open printer with no account: the socket opens by a ticket asked with no session, and no claim is made', async () => {
  signedIn = false
  open = true
  announceAccount({ signedIn: false, id: null, name: null })
  stubGate('operator')
  const client = new WebSocketClient({ url: WS, reconnectEnabled: true, store: store() } as never)
  await client.connect()
  expect(sockets[0].url).toMatch(/\?muon_ticket=tk-/)
  expect(calls.every(c => c.session === null)).toBe(true)
  expect(claim).not.toHaveBeenCalled()
})

it('the gate closing the socket with 1008 (session ran out) reconnects at once, with a fresh ticket and no backoff', async () => {
  stubGate('operator')
  const client = new WebSocketClient({ url: WS, reconnectEnabled: true, store: store() } as never)
  await client.connect()
  sockets[0].emit('close', { code: 1008, reason: '' })
  await vi.advanceTimersByTimeAsync(50)
  expect(sockets).toHaveLength(2)
  expect(sockets[1].url).not.toBe(sockets[0].url)
  expect(calls.filter(c => c.path.endsWith('/ws-ticket'))).toHaveLength(2)
})
it('1008 closes over and over (a caller over its request budget) back off: the fast reconnect is taken once a minute', async () => {
  stubGate('operator')
  const client = new WebSocketClient({ url: WS, reconnectEnabled: true, store: store() } as never)
  await client.connect()
  sockets[0].emit('close', { code: 1008, reason: '' })
  await vi.advanceTimersByTimeAsync(50)
  expect(sockets).toHaveLength(2)
  sockets[1].emit('close', { code: 1008, reason: '' })
  await vi.advanceTimersByTimeAsync(50)
  expect(sockets).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(sockets.length).toBeGreaterThan(2)
  // A minute after the last fast one it is taken again.
  const n = sockets.length
  await vi.advanceTimersByTimeAsync(61_000)
  sockets.at(-1)?.emit('close', { code: 1008, reason: '' })
  await vi.advanceTimersByTimeAsync(50)
  expect(sockets.length).toBeGreaterThan(n)
})

it('the ws-ticket is asked for before the one-shot token, so the token cannot lapse during a renewal', async () => {
  setEndpointResolver(o => (o === 'https://abcdefghijklmnopqrst.muonlan.net' ? 'e1' : null))
  stubGate('operator')
  const client = new WebSocketClient({ url: 'wss://abcdefghijklmnopqrst.muonlan.net/websocket', reconnectEnabled: true, store: store() } as never)
  await client.connect()
  expect(order).toEqual(['ticket', 'token'])
  expect(sockets[0].url).toMatch(/muon_ticket=tk-\d+&token=t$/)
})

const tick = () => vi.advanceTimersByTimeAsync(50)

it('a socket opened by a session ticket is closed on an account change, and the reconnect uses the new account\'s session', async () => {
  stubGate('operator')
  const client = new WebSocketClient({ url: WS, reconnectEnabled: true, store: store() } as never)
  await client.connect()
  expect(sockets).toHaveLength(1)
  announceAccount({ signedIn: true, id: 'acct-2', name: null })
  await tick()
  expect(sockets[0].closed).toBe(true)
  expect(sockets).toHaveLength(2)
  const tickets = calls.filter(c => c.path.endsWith('/ws-ticket'))
  expect(tickets.map(t => t.session)).toEqual(['sess-1', 'sess-2'])
  expect(claim).toHaveBeenCalledTimes(2)
})

it('on a sign-out the ticket socket is closed and the reconnect asks for nothing from the old account', async () => {
  stubGate('operator')
  const client = new WebSocketClient({ url: WS, reconnectEnabled: true, store: store() } as never)
  await client.connect()
  signedIn = false
  announceAccount({ signedIn: false, id: null, name: null })
  await tick()
  expect(sockets[0].closed).toBe(true)
  expect(claim).toHaveBeenCalledTimes(1)
  expect(calls.filter(c => c.path.endsWith('/ws-ticket')).at(-1)?.session).toBeNull()
})

it('a socket that never used a session is left alone on an account change', async () => {
  stubGate('operator', { gate: false })
  const client = new WebSocketClient({ url: WS, reconnectEnabled: true, store: store() } as never)
  await client.connect()
  announceAccount({ signedIn: true, id: 'acct-2', name: null })
  await tick()
  expect(sockets).toHaveLength(1)
  expect(sockets[0].closed).toBe(false)
})

it('a locked printer is not given up on after a failed mint: it retries, and connects once a session can be minted', async () => {
  setEndpointResolver(o => (o === 'https://abcdefghijklmnopqrst.muonlan.net' ? 'e1' : null))
  stubGate('operator', { locked: true })
  claim.mockRejectedValueOnce(new Error('cloud blip'))
  const s = store()
  const client = new WebSocketClient({ url: 'wss://abcdefghijklmnopqrst.muonlan.net/websocket', reconnectEnabled: true, store: s } as never)
  await client.connect()
  expect(sockets).toHaveLength(0)
  expect(client.retryPending).toBe(true)
  expect(s.dispatch).toHaveBeenCalledWith('socket/onSocketClose', expect.objectContaining({ reason: 'session_required' }))
  await vi.advanceTimersByTimeAsync(120_000)
  // (The fake socket never answers, so later silence reconnects add more; the first is what matters.)
  expect(sockets.length).toBeGreaterThanOrEqual(1)
  expect(sockets[0].url).toMatch(/muon_ticket=/)
  // Never opened as a guest.
  expect(calls.filter(c => c.path.endsWith('/ws-ticket') && c.session === null).length).toBeGreaterThan(0)
  expect(sockets.every(x => x.url.includes('muon_ticket'))).toBe(true)
})

it.each([false, true])('a plain address from an https page gets no claim, no session header and no ticket (open printer: %s), and still connects', async (isOpen) => {
  open = isOpen
  setEndpointResolver(o => (o === 'http://192.168.2.3' ? 'e1' : null))
  stubGate('operator')
  const client = new WebSocketClient({ url: PLAIN_WS, reconnectEnabled: true, store: store() } as never)
  await client.connect()
  expect(sockets).toHaveLength(1)
  expect(sockets[0].url).toBe(PLAIN_WS)
  expect(calls).toEqual([])
  expect(claim).not.toHaveBeenCalled()
  // Nor does a call over HTTP to it carry a session.
  const { fetchWithSession } = await import('@/services/muon-cloud/printer-session')
  await fetchWithSession('http://192.168.2.3/printer/info', {}, async (url, init) => { calls.push({ path: new URL(url).pathname, method: 'GET', session: new Headers(init?.headers).get(SESSION_HEADER) }); return json(200, {}) })
  expect(calls).toEqual([{ path: '/printer/info', method: 'GET', session: null }])
  expect(claim).not.toHaveBeenCalled()
})
