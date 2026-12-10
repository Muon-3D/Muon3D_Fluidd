/**
 * A printer that enforces the muon-link LAN gate (KAN-9771 phase 1), laid over the shared mock for one page.
 *
 *  - `gate`: has `/muon/session` (probe, claim -> session, ws-ticket). A claim reads `claim:<owner|operator|viewer>`.
 *    The role in the session decides: a viewer's pause is refused (HTTP 403 text, JSON-RPC error on the socket).
 *    `open`: a call with no session is an open guest Operator; locked (`open: false`): no session reaches only discovery.
 *  - `old`: no gate at all (every /muon/session path serves Control's index.html, 200 HTML), as a printer without the gate answers today.
 *
 * It answers the CORS preflight the way the gate does (an allow-list that includes this page's origin and
 * X-Muon-Session), and records every request so a test can assert on what was sent.
 */
import type { Page, Route } from '@playwright/test'
import { MOCK_PORT } from '../ports'

export const PRINTER = `http://localhost:${MOCK_PORT}`
export const PAUSE_REFUSED = 'muon-link policy refused: viewer may not pause'

export interface Seen { method: string, path: string, session: string | null, hasSessionParam: boolean, ticket: string | null }

export interface GatePrinter {
  seen: Seen[]
  /** Tickets and sessions the printer minted, by role. */
  sessions: Map<string, string>
  tickets: Map<string, string>
  /** Pauses the printer ACCEPTED, per carrier. */
  paused: { http: number, ws: number }
  /** Pauses the printer REFUSED over the socket. */
  refusedWs: number
  /** Every WebSocket upgrade URL, as sent. */
  upgrades: string[]
  /** The gate closes every open socket with this code (1008: the session ran out). */
  closeSockets: (code: number, reason: string) => Promise<void>
}

export async function useGatePrinter (page: Page, kind: 'gate' | 'old', opts: { open?: boolean } = {}): Promise<GatePrinter> {
  const open = opts.open ?? false
  const state: GatePrinter = { seen: [], sessions: new Map(), tickets: new Map(), paused: { http: 0, ws: 0 }, refusedWs: 0, upgrades: [], closeSockets: async () => {} }
  const open_: Array<{ close: (o: { code: number, reason: string }) => Promise<void> }> = []
  state.closeSockets = async (code, reason) => { await Promise.all(open_.splice(0).map(w => w.close({ code, reason }).catch(() => {}))) }
  let n = 0

  const cors = (route: Route) => {
    const origin = route.request().headers().origin ?? '*'
    return {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': 'X-Muon-Session, Content-Type',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-private-network': 'true',
      'access-control-expose-headers': '*'
    }
  }
  const roleOf = (session: string | null): string | null => (session ? state.sessions.get(session) ?? null : open ? 'operator' : null)

  await page.route(`${PRINTER}/**`, async route => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const path = url.pathname
    const session = request.headers()['x-muon-session'] ?? null
    if (method === 'OPTIONS') {
      state.seen.push({ method, path, session: null, hasSessionParam: false, ticket: null })
      // An old printer answers a preflight as it does today: the shared mock.
      if (kind === 'old') return route.fallback()
      return route.fulfill({ status: 204, headers: cors(route) })
    }
    state.seen.push({ method, path, session, hasSessionParam: url.searchParams.has('muon_session'), ticket: url.searchParams.get('muon_ticket') })
    if (path.startsWith('/muon/session')) {
      // An old printer's nginx serves Control's own index.html for a path it does not know: 200 HTML.
      if (kind === 'old') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body>Fluidd</body></html>', headers: cors(route) })
      if (path === '/muon/session' && method === 'GET') {
        return route.fulfill({ json: { gate: 1, open, role: roleOf(session), guest: !session && open, expires_at: null }, headers: cors(route) })
      }
      if (path === '/muon/session' && method === 'POST') {
        const claim = JSON.parse(request.postData() ?? '{}').claim as string | undefined
        const role = /^claim:(owner|operator|viewer)$/.exec(claim ?? '')?.[1]
        if (!role) return route.fulfill({ status: 403, json: { error: 'claim_rejected' }, headers: cors(route) })
        const token = `s${++n}-${role}`
        state.sessions.set(token, role)
        return route.fulfill({ json: { session: token, role, expires_at: Math.floor(Date.now() / 1000) + 900, link_id: 'aa' }, headers: cors(route) })
      }
      if (path === '/muon/session/ws-ticket' && method === 'POST') {
        const role = roleOf(session)
        if (session && !role) return route.fulfill({ status: 401, json: { error: 'session_invalid' }, headers: cors(route) })
        if (!role) return route.fulfill({ status: 401, json: { error: 'session_required' }, headers: cors(route) })
        const ticket = `t${++n}`
        state.tickets.set(ticket, role)
        return route.fulfill({ json: { ticket, expires_in: 30 }, headers: cors(route) })
      }
      return route.fulfill({ status: 405, json: { error: 'method_not_allowed' }, headers: cors(route) })
    }
    if (kind === 'gate') {
      if (session && !state.sessions.has(session)) return route.fulfill({ status: 401, json: { error: 'session_invalid' }, headers: cors(route) })
      const role = roleOf(session)
      if (!role && path !== '/server/info') return route.fulfill({ status: 401, json: { error: 'session_required' }, headers: cors(route) })
      if (path === '/printer/print/pause' && method === 'POST') {
        if (role === 'viewer') return route.fulfill({ status: 403, contentType: 'text/plain', body: PAUSE_REFUSED, headers: cors(route) })
        state.paused.http += 1
        return route.fulfill({ json: { result: 'ok' }, headers: cors(route) })
      }
    }
    return route.fallback()
  })

  await page.routeWebSocket(new RegExp(`:${MOCK_PORT}/websocket`), ws => {
    const url = new URL(ws.url())
    state.upgrades.push(ws.url())
    const ticket = url.searchParams.get('muon_ticket')
    let role = ticket ? state.tickets.get(ticket) ?? null : null
    if (kind === 'gate' && ticket) state.tickets.delete(ticket) // single use
    if (kind === 'gate' && !role) role = open ? 'operator' : null
    if (kind === 'gate' && !role && !open) { ws.close({ code: 1008, reason: 'session_required' }).catch(() => {}); return }
    open_.push(ws)
    const server = ws.connectToServer()
    server.onMessage(message => ws.send(message))
    ws.onMessage(message => {
      if (kind === 'gate' && typeof message === 'string') {
        let rpc: { id?: number, method?: string } = {}
        try { rpc = JSON.parse(message) } catch { /* forwarded as is */ }
        if (rpc.method === 'printer.print.pause') {
          if (role === 'viewer') {
            state.refusedWs += 1
            ws.send(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, error: { code: 403, message: PAUSE_REFUSED } }))
          } else {
            state.paused.ws += 1
            ws.send(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: 'ok' }))
          }
          return
        }
      }
      server.send(message)
    })
  })
  return state
}
