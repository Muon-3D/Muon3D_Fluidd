import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceAccount } from '../account-events'
import {
  fetchWithSession, heldSessionFor, resetPrinterSessions, setEndpointResolver, socketUrlWithTicket,
  forgetPrinterSession, isGateErrorCode, SESSION_HEADER, FAILURE_TTL_MS
} from '../printer-session'

const claim = vi.fn()
let signedIn = true
vi.mock('../api', () => ({
  cloudApi: { lanClaim: (...a: unknown[]) => claim(...a) },
  storedToken: () => (signedIn ? 'cloud-token' : null)
}))

const P = 'http://192.168.1.50'
const bind = (id: string) => setEndpointResolver(o => (o === P ? id : null))
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

interface Seen { url: string, method: string, session: string | null }
function printer (opts: { gate?: boolean, expires?: number, refuseOnce?: boolean } = {}) {
  const seen: Seen[] = []
  let n = 0
  let refuse = !!opts.refuseOnce
  const fetcher = vi.fn(async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    seen.push({ url, method: init.method ?? 'GET', session: headers.get(SESSION_HEADER) })
    const path = new URL(url).pathname
    if (opts.gate === false) return json(404, { error: 'not_found' })
    if (path === '/muon/session' && (init.method ?? 'GET') === 'GET') return json(200, { gate: 1, open: false, role: null, guest: false, expires_at: null })
    if (path === '/muon/session') {
      n += 1
      return json(200, { session: `sess-${n}`, role: 'viewer', expires_at: Math.floor(Date.now() / 1000) + (opts.expires ?? 900), link_id: 'ab' })
    }
    if (path === '/muon/session/ws-ticket') return json(200, { ticket: `tk-${seen.length}`, expires_in: 30 })
    if (refuse && headers.get(SESSION_HEADER)) { refuse = false; return json(401, { error: 'session_invalid' }) }
    return json(200, { ok: true })
  })
  return { seen, fetcher: fetcher as unknown as (u: string, i?: RequestInit) => Promise<Response> }
}

afterEach(() => { vi.useRealTimers() })

beforeEach(() => {
  announceAccount({ signedIn: false, id: null, name: null })
  setEndpointResolver(null)
  resetPrinterSessions()
  signedIn = true
  claim.mockReset()
  claim.mockResolvedValue({ claim: 'ab'.repeat(194) })
  vi.useRealTimers()
})

describe('printer session (KAN-9775)', () => {
  it('an old printer (probe 404) gets today\'s request: no header, no ticket', async () => {
    bind('e1')
    const { seen, fetcher } = printer({ gate: false })
    await fetchWithSession(`${P}/printer/info`, {}, fetcher)
    expect(await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)).toBe('ws://192.168.1.50/websocket')
    expect(seen.filter(s => s.session)).toEqual([])
    expect(seen.some(s => s.url.endsWith('/ws-ticket'))).toBe(false)
    expect(claim).not.toHaveBeenCalled()
  })

  it('an old printer whose nginx answers /muon/session with an HTML page is an old printer', async () => {
    bind('e1')
    const seen: string[] = []
    const fetcher = async (url: string, init: RequestInit = {}) => {
      seen.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`)
      return new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })
    }
    await fetchWithSession(`${P}/printer/info`, {}, fetcher)
    expect(await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)).toBe('ws://192.168.1.50/websocket')
    expect(seen).toEqual(['GET /muon/session', 'GET /printer/info'])
    expect(claim).not.toHaveBeenCalled()
  })

  it('a probe that cannot connect is treated as an old printer', async () => {
    bind('e1')
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const fetcher = vi.fn(async (url: string, _init?: RequestInit) => { if (url.includes('/muon/session')) throw new TypeError('Failed to fetch'); return json(200, {}) })
    const r = await fetchWithSession(`${P}/printer/info`, {}, fetcher as any)
    expect(r.status).toBe(200)
    expect(fetcher.mock.calls.every(c => !new Headers(c[1]?.headers).has(SESSION_HEADER))).toBe(true)
  })

  it('claim -> session -> header', async () => {
    bind('E1')
    const { seen, fetcher } = printer()
    await fetchWithSession(`${P}/printer/info`, {}, fetcher)
    expect(claim).toHaveBeenCalledWith('e1')
    expect(seen.find(s => s.url.endsWith('/printer/info'))?.session).toBe('sess-1')
    // the probe is a plain GET: no custom header
    expect(seen[0]).toMatchObject({ url: `${P}/muon/session`, method: 'GET', session: null })
  })

  it('caches the session until about 60 s before it expires, then replaces it', async () => {
    bind('e1')
    const { fetcher } = printer({ expires: 900 })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(1)
    expect(heldSessionFor(P)).toBe('sess-1')
    const real = Date.now
    Date.now = () => real() + 845_000
    try {
      await fetchWithSession(`${P}/c`, {}, fetcher)
      expect(claim).toHaveBeenCalledTimes(2)
      expect(heldSessionFor(P)).toBe('sess-2')
    } finally { Date.now = real }
  })

  it('a 401 session_invalid is retried once with a fresh session', async () => {
    bind('e1')
    const { seen, fetcher } = printer({ refuseOnce: true })
    const r = await fetchWithSession(`${P}/printer/info`, {}, fetcher)
    expect(r.status).toBe(200)
    const sent = seen.filter(s => s.url.endsWith('/printer/info')).map(s => s.session)
    expect(sent).toEqual(['sess-1', 'sess-2'])
  })

  it('a second 401 is returned, not retried again', async () => {
    bind('e1')
    const fetcher = vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname
      if (path === '/muon/session' && !init.method) return json(200, { gate: 1, open: false })
      if (path === '/muon/session') return json(200, { session: 's', role: 'viewer', expires_at: Math.floor(Date.now() / 1000) + 900 })
      return json(401, { error: 'session_invalid' })
    })
    const r = await fetchWithSession(`${P}/x`, {}, fetcher as any)
    expect(r.status).toBe(401)
    expect(fetcher.mock.calls.filter(c => (c[0] as string).endsWith('/x'))).toHaveLength(2)
  })

  it('signed out: no claim, no header', async () => {
    signedIn = false
    bind('e1')
    const { seen, fetcher } = printer()
    await fetchWithSession(`${P}/printer/info`, {}, fetcher)
    expect(claim).not.toHaveBeenCalled()
    expect(seen.every(s => !s.session)).toBe(true)
  })

  it('a printer Control has no endpoint id for is never asked (a LAN scan mints nothing)', async () => {
    const { seen, fetcher } = printer()
    await fetchWithSession(`${P}/server/muon/identity`, {}, fetcher)
    expect(seen).toHaveLength(1)
    expect(claim).not.toHaveBeenCalled()
  })

  it('a refused claim falls back to no header and is not hammered', async () => {
    bind('e1')
    claim.mockRejectedValue(new Error('403'))
    const { seen, fetcher } = printer()
    await fetchWithSession(`${P}/a`, {}, fetcher)
    await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(1)
    expect(seen.every(s => !s.session)).toBe(true)
  })

  it('the WebSocket gets a fresh one-shot ticket per open, and never muon_session', async () => {
    bind('e1')
    const { seen, fetcher } = printer()
    const a = await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)
    const b = await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)
    expect(a).toMatch(/\?muon_ticket=tk-\d+$/)
    expect(b).toMatch(/\?muon_ticket=tk-\d+$/)
    expect(a).not.toBe(b)
    expect(`${a}${b}`).not.toContain('muon_session')
    expect(`${a}${b}`).not.toContain('sess-')
    const tickets = seen.filter(s => s.url.endsWith('/ws-ticket'))
    expect(tickets.map(t => t.session)).toEqual(['sess-1', 'sess-1'])
  })

  it('a ticket is asked for without a header when signed out (open printer)', async () => {
    signedIn = false
    bind('e1')
    const { seen, fetcher } = printer()
    const url = await socketUrlWithTicket('ws://192.168.1.50/websocket?x=1', fetcher)
    expect(url).toMatch(/\?x=1&muon_ticket=tk-/)
    expect(seen.find(s => s.url.endsWith('/ws-ticket'))?.session).toBeNull()
  })

  it('a printer Control has no endpoint id for opens its socket with no probe and no wait', async () => {
    const { seen, fetcher } = printer()
    expect(await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)).toBe('ws://192.168.1.50/websocket')
    expect(seen).toEqual([])
  })

  it('forgetting a printer re-probes it', async () => {
    bind('e1')
    const { seen, fetcher } = printer()
    await fetchWithSession(`${P}/a`, {}, fetcher)
    forgetPrinterSession(P)
    await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(seen.filter(s => s.url === `${P}/muon/session` && s.method === 'GET')).toHaveLength(2)
  })

  it('does not log the session or ticket', async () => {
    const spies = (['log', 'debug', 'info', 'warn', 'error'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    bind('e1')
    const { fetcher } = printer()
    await fetchWithSession(`${P}/a`, {}, fetcher)
    await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toMatch(/sess-|tk-/)
    spies.forEach(s => s.mockRestore())
  })

  it("account B never uses account A's session (sign-out or a switch forgets it)", async () => {
    announceAccount({ signedIn: true, id: 'A', name: 'A' })
    bind('e1')
    const { seen, fetcher } = printer()
    await fetchWithSession(`${P}/a`, {}, fetcher)
    expect(heldSessionFor(P)).toBe('sess-1')
    announceAccount({ signedIn: true, id: 'B', name: 'B' })
    expect(heldSessionFor(P)).toBeNull()
    await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(2)
    expect(seen.filter(s => s.url.endsWith('/b')).map(s => s.session)).toEqual(['sess-2'])
    announceAccount({ signedIn: false, id: null, name: null })
    expect(heldSessionFor(P)).toBeNull()
  })

  it('a poll (wait: false) never waits for a mint: it goes without, the mint carries on', async () => {
    bind('e1')
    let release!: (v: { claim: string }) => void
    claim.mockReturnValue(new Promise(resolve => { release = resolve }))
    const { seen, fetcher } = printer()
    const r = await fetchWithSession(`${P}/poll`, {}, fetcher, { wait: false })
    expect(r.status).toBe(200)
    expect(seen.find(s => s.url.endsWith('/poll'))?.session).toBeNull()
    release({ claim: 'cc' })
    await vi.waitFor(() => expect(heldSessionFor(P)).toBe('sess-1'))
  })

  it('a request waits for a mint at most MINT_WAIT_MS, then goes without', async () => {
    vi.useFakeTimers()
    bind('e1')
    claim.mockReturnValue(new Promise(() => {}))
    const { seen, fetcher } = printer()
    const pending = fetchWithSession(`${P}/x`, {}, fetcher)
    await vi.advanceTimersByTimeAsync(2100)
    await pending
    expect(seen.find(s => s.url.endsWith('/x'))?.session).toBeNull()
  })

  it("renews in the background at about 80% of the session's life", async () => {
    vi.useFakeTimers()
    bind('e1')
    const { fetcher } = printer({ expires: 900 })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(700_000)
    expect(claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(claim).toHaveBeenCalledTimes(2)
    expect(heldSessionFor(P)).toBe('sess-2')
  })

  it('a refused claim survives forgetting the printer (a reconnect loop is not a claim loop)', async () => {
    bind('e1')
    claim.mockRejectedValue(new Error('403'))
    const { fetcher } = printer()
    await fetchWithSession(`${P}/a`, {}, fetcher)
    forgetPrinterSession(P)
    await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(1)
    forgetPrinterSession()
    await fetchWithSession(`${P}/c`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(2)
  })

  it("only the gate's own session_invalid is retried; another 401 body is Moonraker's", async () => {
    bind('e1')
    const fetcher = vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname
      if (path === '/muon/session' && !init.method) return json(200, { gate: 1, open: false })
      if (path === '/muon/session') return json(200, { session: 's', role: 'viewer', expires_at: Math.floor(Date.now() / 1000) + 900 })
      return json(401, { error: { message: 'Unauthorized' } })
    })
    const r = await fetchWithSession(`${P}/x`, {}, fetcher as any)
    expect(r.status).toBe(401)
    expect(fetcher.mock.calls.filter(c => (c[0] as string).endsWith('/x'))).toHaveLength(1)
  })

  it('a printer with no authenticated binding is never claimed for, whatever it says it is', async () => {
    setEndpointResolver(() => null)
    const { seen, fetcher } = printer()
    await fetchWithSession(`${P}/a`, {}, fetcher)
    expect(await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)).toBe('ws://192.168.1.50/websocket')
    expect(claim).not.toHaveBeenCalled()
    expect(seen).toHaveLength(1)
  })
})

// The contract is muon-link main 8c995fef, crates/muon-link-device/src/gate.rs.
describe('the gate.rs contract (muon-link 8c995fef)', () => {
  const PAUSE = '/printer/print/pause'
  const REFUSED = 'muon-link policy refused this request: a viewer may not pause'

  /** A gate that knows roles: the claim names it, a viewer's pause is the proxy's plain-text 403. */
  function gate (opts: { role?: string, open?: boolean, expiresAt?: () => number, mintStatus?: number, retryAfter?: string } = {}) {
    const seen: Seen[] = []
    const roles = new Map<string, string>()
    const claims: unknown[] = []
    let n = 0
    const fetcher = vi.fn(async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers)
      const session = headers.get(SESSION_HEADER)
      const method = init.method ?? 'GET'
      seen.push({ url, method, session })
      const path = new URL(url).pathname
      if (path === '/muon/session' && method === 'GET') return json(200, { gate: 1, open: !!opts.open, role: null, guest: false, expires_at: null })
      if (path === '/muon/session') {
        claims.push(JSON.parse(String(init.body)).claim)
        if (opts.mintStatus) {
          const res = json(opts.mintStatus, { error: opts.mintStatus === 429 ? 'locked_out' : 'claim_rejected' })
          if (opts.retryAfter) res.headers.set('Retry-After', opts.retryAfter)
          return res
        }
        n += 1
        const token = `sess-${n}`
        roles.set(token, opts.role ?? 'viewer')
        return json(200, { session: token, role: opts.role ?? 'viewer', expires_at: (opts.expiresAt ?? (() => Math.floor(Date.now() / 1000) + 900))(), link_id: 'ab' })
      }
      if (path === '/muon/session/ws-ticket') return json(200, { ticket: `tk-${seen.length}`, expires_in: 30 })
      const role = session ? roles.get(session) : opts.open ? 'operator' : undefined
      if (session && !role) return json(401, { error: 'session_invalid' })
      if (!role) return json(401, { error: 'session_required' })
      if (path === PAUSE && role === 'viewer') return new Response(REFUSED, { status: 403, headers: { 'content-type': 'text/plain' } })
      return json(200, { ok: true })
    })
    return { seen, claims, forgetAll: () => roles.clear(), fetcher: fetcher as unknown as (u: string, i?: RequestInit) => Promise<Response> }
  }

  it("a viewer's pause is refused over HTTP: the gate's 403 reaches the caller, once, and is never retried as a guest", async () => {
    bind('e1')
    const { seen, fetcher } = gate({ role: 'viewer' })
    const r = await fetchWithSession(`${P}${PAUSE}`, { method: 'POST' }, fetcher)
    expect(r.status).toBe(403)
    expect(await r.text()).toBe(REFUSED)
    const pauses = seen.filter(s => s.url.endsWith(PAUSE))
    expect(pauses).toHaveLength(1)
    expect(pauses[0].session).toBe('sess-1')
    expect(claim).toHaveBeenCalledTimes(1)
  })

  it("a viewer's WebSocket opens with a ticket minted from the viewer session, and no session value in the address", async () => {
    bind('e1')
    const { seen, fetcher } = gate({ role: 'viewer' })
    const url = await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)
    expect(url).toMatch(/\?muon_ticket=tk-\d+$/)
    expect(url).not.toContain('sess-')
    expect(seen.find(s => s.url.endsWith('/ws-ticket'))?.session).toBe('sess-1')
  })

  it('an open printer with no account: no claim, no session header, requests and ticket as an open guest', async () => {
    signedIn = false
    bind('e1')
    const { seen, fetcher } = gate({ open: true })
    const r = await fetchWithSession(`${P}${PAUSE}`, { method: 'POST' }, fetcher)
    expect(r.status).toBe(200)
    expect(await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)).toMatch(/\?muon_ticket=tk-/)
    expect(claim).not.toHaveBeenCalled()
    expect(seen.every(s => s.session === null)).toBe(true)
  })

  it('a session the printer no longer knows is replaced quietly: the call gets the fresh session and its answer', async () => {
    bind('e1')
    const { seen, forgetAll, fetcher } = gate({ role: 'operator' })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    // The printer lost the session (its link id changed, or it restarted): the next call is told session_invalid.
    forgetAll()
    const r = await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(r.status).toBe(200)
    const sent = seen.filter(s => s.url.endsWith('/b')).map(s => s.session)
    expect(sent).toEqual(['sess-1', 'sess-2'])
  })

  it('sends the claim as the lower-case hex the gate accepts', async () => {
    bind('e1')
    claim.mockResolvedValue({ claim: ' ABCDEF0123 ' })
    const { claims, fetcher } = gate()
    await fetchWithSession(`${P}/a`, {}, fetcher)
    expect(claims).toEqual(['abcdef0123'])
  })

  it('a 429 on the session call is waited out for as long as Retry-After says, not 30 s', async () => {
    vi.useFakeTimers()
    bind('e1')
    const { fetcher } = gate({ mintStatus: 429, retryAfter: '120' })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(FAILURE_TTL_MS + 5000)
    await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100_000)
    await fetchWithSession(`${P}/c`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(2)
  })

  it("the printer's clock is not the browser's: an expires_at far from now still gives a session that is held and renewed", async () => {
    bind('e1')
    // A printer whose clock is a day ahead (the browser would think the session already ran 24 h): held, not discarded.
    const { fetcher } = gate({ expiresAt: () => Math.floor(Date.now() / 1000) + 86_400 + 900 })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    expect(heldSessionFor(P)).toBe('sess-1')
    forgetPrinterSession()
    // A printer whose clock is behind: expires_at is already past here. The session is still used; 401 session_invalid heals.
    const behind = gate({ expiresAt: () => Math.floor(Date.now() / 1000) - 3600 })
    await fetchWithSession(`${P}/a`, {}, behind.fetcher)
    expect(heldSessionFor(P)).toBe('sess-1')
  })

  it('ticket_invalid is one of the gate\'s own codes', () => {
    expect(isGateErrorCode('ticket_invalid')).toBe(true)
    expect(isGateErrorCode('claim_rejected')).toBe(false)
  })

  // Opus security read of 72ea5f9cc.
  it('a failed background renewal keeps the session that is still good, and it is sent until it really expires', async () => {
    vi.useFakeTimers()
    bind('e1')
    const { seen, fetcher } = gate({ role: 'operator' })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    claim.mockRejectedValue(new Error('cloud blip'))
    await vi.advanceTimersByTimeAsync(730_000)
    expect(claim).toHaveBeenCalledTimes(2)
    expect(heldSessionFor(P)).toBe('sess-1')
    await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(seen.filter(s => s.url.endsWith('/b')).map(s => s.session)).toEqual(['sess-1'])
    expect(await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)).toMatch(/muon_ticket=/)
    expect(seen.filter(s => s.url.endsWith('/ws-ticket')).map(s => s.session)).toEqual(['sess-1'])
    await vi.advanceTimersByTimeAsync(200_000)
    expect(heldSessionFor(P)).toBeNull()
  })

  it('the claim, the ticket and a session-carrying request never follow a redirect', async () => {
    bind('e1')
    const { fetcher } = gate({ role: 'operator' })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    await socketUrlWithTicket('ws://192.168.1.50/websocket', fetcher)
    const calls = (fetcher as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls
    const carrying = calls.filter(([url, init]) => !url.endsWith('/muon/session') || init?.method === 'POST')
    expect(carrying.length).toBeGreaterThan(2)
    for (const [, init] of carrying) expect(init.redirect).toBe('error')
  })

  it('a renewal is never scheduled sooner than 20 s, and a short life does not re-mint on every request', async () => {
    vi.useFakeTimers()
    bind('e1')
    const { fetcher } = gate({ expiresAt: () => Math.floor(Date.now() / 1000) + 50 })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    await fetchWithSession(`${P}/b`, {}, fetcher)
    await vi.advanceTimersByTimeAsync(1000)
    await fetchWithSession(`${P}/c`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(1)
    forgetPrinterSession()
    const quick = gate({ expiresAt: () => Math.floor(Date.now() / 1000) + 10 })
    claim.mockClear()
    await fetchWithSession(`${P}/a`, {}, quick.fetcher)
    await vi.advanceTimersByTimeAsync(19_000)
    expect(claim).toHaveBeenCalledTimes(1)
  })

  it('a claim the account service answers 404 (not a member) is not asked again for about 10 minutes', async () => {
    vi.useFakeTimers()
    bind('e1')
    claim.mockRejectedValue(Object.assign(new Error('not a member'), { status: 404 }))
    const { fetcher } = gate()
    await fetchWithSession(`${P}/a`, {}, fetcher)
    await vi.advanceTimersByTimeAsync(300_000)
    await fetchWithSession(`${P}/b`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(320_000)
    await fetchWithSession(`${P}/c`, {}, fetcher)
    expect(claim).toHaveBeenCalledTimes(2)
  })

  it.each(['forgotten', 'account switched'])('a held session that is %s while a mint is under way is not returned when the mint fails', async (how) => {
    vi.useFakeTimers()
    bind('e1')
    announceAccount({ signedIn: true, id: 'a1', name: null })
    const { seen, fetcher } = gate({ role: 'operator', expiresAt: () => Math.floor(Date.now() / 1000) + 50 })
    await fetchWithSession(`${P}/a`, {}, fetcher)
    expect(heldSessionFor(P)).toBe('sess-1')
    // Its renewal fails, and the session is within its re-mint margin when the next request comes.
    let fail!: (e: Error) => void
    claim.mockReturnValue(new Promise((_resolve, reject) => { fail = reject }))
    await vi.advanceTimersByTimeAsync(41_000)
    const pending = fetchWithSession(`${P}/b`, {}, fetcher)
    await vi.advanceTimersByTimeAsync(10)
    if (how === 'forgotten') forgetPrinterSession(P)
    else announceAccount({ signedIn: true, id: 'a2', name: null })
    fail(new Error('cloud blip'))
    await vi.advanceTimersByTimeAsync(10)
    await pending
    expect(seen.filter(s => s.url.endsWith('/b')).map(s => s.session)).toEqual([null])
  })

  it("a mint begun under the old account does not mark the new account refused, or delete the new account's pending mint", async () => {
    bind('e1')
    announceAccount({ signedIn: true, id: 'a1', name: null })
    let failOld!: (e: Error) => void
    let finishNew!: (v: { claim: string }) => void
    claim.mockReturnValueOnce(new Promise((_resolve, reject) => { failOld = reject }))
    claim.mockReturnValueOnce(new Promise(resolve => { finishNew = resolve }))
    const { seen, fetcher } = gate({ role: 'operator' })
    const old = fetchWithSession(`${P}/a`, {}, fetcher, { wait: false })
    await vi.waitFor(() => expect(claim).toHaveBeenCalledTimes(1))
    announceAccount({ signedIn: true, id: 'a2', name: null })
    const fresh = fetchWithSession(`${P}/b`, {}, fetcher, { wait: false })
    await vi.waitFor(() => expect(claim).toHaveBeenCalledTimes(2))
    failOld(new Error('late'))
    await old
    await new Promise(resolve => setTimeout(resolve, 10))
    // The new account's mint is still the one in flight: a request now joins it (the old account's failure left no
    // refusal behind and did not delete it), so it gets the session the new account's claim earns.
    const joined = fetchWithSession(`${P}/c`, {}, fetcher)
    await new Promise(resolve => setTimeout(resolve, 10))
    finishNew({ claim: 'abcd' })
    await fresh
    await joined
    expect(claim).toHaveBeenCalledTimes(2)
    expect(seen.find(s => s.url.endsWith('/c'))?.session).toBe('sess-1')
  })
})
