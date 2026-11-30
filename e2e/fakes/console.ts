/**
 * A fake console (the Muon3D account service) for e2e tests: one signed-in
 * account, its linked printers, and the assertion the model service takes.
 * Control finds the console at the address saved under `muon.cloud.url`, so a
 * test points it here before the app starts (useConsole below, every test).
 */
import type { Page, Route } from '@playwright/test'

export const CONSOLE = 'https://console.e2e.test'

export interface ConsolePrinter {
  id: string;
  name: string;
  model: string;
  state: string;
  /** A share to this account rather than a printer it linked, with its role and share. */
  shared?: boolean;
  role?: 'operator' | 'viewer';
  share_id?: string;
  ends_at?: number | null;
  sharer?: { account_id: string, display_name: string };
  [key: string]: unknown;
}

export interface AgentEvent { id: number, event: string, data: unknown }

export interface AgentsFake {
  /** `GET /v1/agents` → `connections`. */
  connections: Array<Record<string, unknown>>;
  /** The stream: each connection gets those after its `Last-Event-ID`, then a ping, then ends. */
  events: AgentEvent[];
  /** Ids it holds no longer: a `Last-Event-ID` below this gets `event: reset`. */
  oldest: number;
  /** The `Last-Event-ID` each stream connection sent ('' for none). */
  lastEventIds: string[];
  /** `POST /v1/agents/{id}/revoke`, in order. */
  revoked: string[];
  /** The newest id the last answer covered: a reconnect with no id carries on from it, as if held open. */
  cursor?: number;
}

export function agentsFake (over: Partial<AgentsFake> = {}): AgentsFake {
  return { connections: [], events: [], oldest: 0, lastEventIds: [], revoked: [], ...over }
}

/** Add an event to the stream, numbered after the last. */
export function pushAgentEvent (agents: AgentsFake, event: string, data: unknown): number {
  const id = (agents.events[agents.events.length - 1]?.id ?? agents.oldest) + 1
  agents.events.push({ id, event, data })
  return id
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key, last-event-id' }

/**
 * One stream connection: `route.fulfill` can't hold a body open, so each
 * answer ends after what's due and Control reconnects with its last id, as
 * it does when the console drops it.
 */
function agentStream (route: Route, agents: AgentsFake) {
  const header = route.request().headers()['last-event-id'] ?? ''
  agents.lastEventIds.push(header)
  const last = header === '' ? null : Number(header)
  const newest = agents.events[agents.events.length - 1]?.id ?? agents.oldest
  let body = ''
  let from = last ?? agents.cursor ?? newest
  agents.cursor = newest
  if (last !== null && last < agents.oldest) {
    body += `id: ${newest}\nevent: reset\ndata: {"v":1}\n\n`
    from = newest
  }
  for (const e of agents.events) {
    if (e.id > from) body += `id: ${e.id}\nevent: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`
  }
  body += ': ping\n\n'
  return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream', 'cache-control': 'no-store' }, body })
}

export interface ConsoleState {
  account: { id: string, email: string, name: string, created_at?: number, deletion?: { requested_at: number, delete_after: number } | null };
  /** `GET /v1/me`'s `staff_role` field (KAN-5207), when a test needs it: absent for everyone else, as on a console from before KAN-6108. */
  staffRole?: unknown;
  /** `/v1/me/exports`, when a test needs it: the data requests. A POST files a queued one. */
  exports?: Array<Record<string, unknown> & { id: string }>;
  /** Agents on the account's printers; undefined means the API is not available. */
  agents?: AgentsFake;
  printers: ConsolePrinter[];
  /** `/v1/me/preferences`, kept across reloads; null answers 404, as a console from before it. */
  preferences: Record<string, boolean> | null;
  /** Bodies PUT to `/v1/me/preferences`, in order. */
  preferencePatches: Array<Record<string, boolean>>;
  seen: string[];
  /** Per printer: its people (shares), pending email invites and invite links, for its owner. */
  shares: Record<string, unknown[]>;
  invites: Record<string, unknown[]>;
  links: Record<string, unknown[]>;
  /** Join requests waiting for this account. */
  approvals: unknown[];
  /** The community identity (`/v1/me/community-identity`), when a test needs it; otherwise the fake answers {}. */
  identity?: { declared_age: number | null, declared_at: number | null, can_community: boolean, can_public: boolean, identity_public: boolean, revision: number, projection_pending: boolean };
  /** The account's sessions (`/v1/me/sessions`), when a test needs them: the console's own shape. */
  sessions?: Array<Record<string, unknown> & { id: string, current: boolean }>;
  /** Answer matching requests with a status ("PATCH /v1/me"): the console failing. */
  failOn?: (request: string) => number | null;
  /** Every request that changes something (not a GET), with its body: `DELETE /v1/printers/p1/shares/s1`. */
  changes: Array<{ call: string, body: unknown }>;
}

export function consoleState (over: Partial<ConsoleState> = {}): ConsoleState {
  return {
    account: { id: 'acct-e2e', email: 'jack@example.test', name: 'Jack' },
    printers: [],
    preferences: { email_access_requests: true, email_shared_with_you: true, email_community: false, email_news: false },
    preferencePatches: [],
    seen: [],
    shares: {},
    invites: {},
    links: {},
    approvals: [],
    changes: [],
    ...over
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' }, body: JSON.stringify(body) })

export async function serveConsole (page: Page, state: ConsoleState) {
  await page.route(`${CONSOLE}/**`, route => answerConsole(route, state))
}

const PRINTER_LIST = /^\/v1\/printers\/([^/]+)\/(shares|invites|links)$/

/** The console's answer to one request: also used where a test serves the console at another address. */
export async function answerConsole (route: Route, state: ConsoleState) {
  const request = route.request()
  const url = new URL(request.url())
  state.seen.push(`${request.method()} ${url.pathname}`)
  if (request.method() !== 'GET' && request.method() !== 'OPTIONS') {
    let body: unknown = null
    try { body = request.postDataJSON() } catch { body = request.postData() }
    state.changes.push({ call: `${request.method()} ${url.pathname}`, body })
  }
  const failure = state.failOn?.(`${request.method()} ${url.pathname}`)
  if (failure) return json(route, { error: { code: 'unavailable', message: 'The console is down for a moment.' } }, failure)
  if (request.method() === 'PATCH' && url.pathname === '/v1/me') {
    const body = request.postDataJSON() as { name?: string }
    if (typeof body.name === 'string') state.account.name = body.name
    return json(route, { account: { ...state.account, display_name: state.account.name } })
  }
  if (state.exports && url.pathname === '/v1/me/exports') {
    if (request.method() === 'GET') return json(route, { exports: state.exports })
    if (request.method() === 'POST') {
      const made = { id: `exp-${state.exports.length + 1}`, status: 'queued', requested_at: Math.floor(Date.now() / 1000) }
      state.exports = [made, ...state.exports]
      return json(route, made, 202)
    }
  }
  if (request.method() === 'DELETE' && url.pathname === '/v1/me' && state.account.deletion !== undefined) {
    const now = Math.floor(Date.now() / 1000)
    state.account.deletion = { requested_at: now, delete_after: now + 14 * 86_400 }
    return json(route, { ok: true, delete_after: state.account.deletion.delete_after })
  }
  const owned = url.pathname.match(/^\/v1\/printers\/([^/]+)$/)
  if (owned && request.method() === 'DELETE') {
    state.printers = state.printers.filter(p => p.id !== decodeURIComponent(owned[1]))
    return json(route, { ok: true })
  }
  const agents = state.agents
  const revoke = url.pathname.match(/^\/v1\/agents\/([^/]+)\/revoke$/)
  if (url.pathname.startsWith('/v1/agents')) {
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-methods': '*' } })
    if (!agents) return json(route, {}, 404)
    if (url.pathname === '/v1/agents/events') return agentStream(route, agents)
    if (url.pathname === '/v1/agents') return json(route, { connections: agents.connections })
    if (revoke && request.method() === 'POST') {
      const id = decodeURIComponent(revoke[1])
      agents.revoked.push(id)
      const row = agents.connections.find(c => (c.agent as { id?: string } | null)?.id === id)
      if (!row) return json(route, { error: 'no such agent' }, 404)
      row.status = 'revoked'
      pushAgentEvent(agents, 'agent.revoked', { v: 1, at: new Date().toISOString(), agent: row.agent, printers: row.printers })
      return route.fulfill({ status: 204, headers: CORS })
    }
    return json(route, { error: 'not found' }, 404)
  }
  if (state.identity && url.pathname === '/v1/me/community-identity') {
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON() as { declared_age?: number, identity_public?: boolean }
      if (body.declared_age !== undefined) {
        const age = body.declared_age
        state.identity = { ...state.identity, declared_age: age, declared_at: 1_790_000_000, can_community: true, can_public: age >= 18 }
      }
      if (body.identity_public !== undefined) state.identity = { ...state.identity, identity_public: body.identity_public, revision: state.identity.revision + 1, projection_pending: true }
    }
    return json(route, state.identity)
  }
  // Invite links: made and ended like the console does, so the page's list follows.
  const linkRoute = url.pathname.match(/^\/v1\/printers\/([^/]+)\/links(?:\/([^/]+))?$/)
  if (linkRoute && request.method() === 'POST' && !linkRoute[2]) {
    const id = decodeURIComponent(linkRoute[1])
    const body = request.postDataJSON() as { lifetime: string, max_uses: number | null, role: string, approve_each: boolean }
    const secs: Record<string, number> = { '1h': 3600, '1d': 86_400, '7d': 604_800 }
    const made = {
      id: `link-${(state.links[id]?.length ?? 0) + 1}`,
      printer_id: id,
      role: body.role,
      approve_each: !!body.approve_each,
      max_uses: body.max_uses ?? null,
      uses: 0,
      expires_at: secs[body.lifetime] ? 1_790_000_000 + secs[body.lifetime] : null,
      created_at: 1_790_000_000,
      url: `https://muon3d.com/j/E2E-${body.lifetime}-${body.role}`
    }
    state.links[id] = [...(state.links[id] ?? []), made]
    return json(route, { link: made }, 201)
  }
  if (linkRoute && linkRoute[2] && request.method() === 'DELETE') {
    const id = decodeURIComponent(linkRoute[1])
    state.links[id] = (state.links[id] as Array<{ id: string }> | undefined)?.filter(l => l.id !== linkRoute[2]) ?? []
    return json(route, { ok: true })
  }
  const shareRoute = url.pathname.match(/^\/v1\/printers\/([^/]+)\/shares$/)
  if (shareRoute && request.method() === 'POST') {
    const id = decodeURIComponent(shareRoute[1])
    const body = request.postDataJSON() as { email: string, role: string, ends_at: number | null }
    const made = { id: `share-${body.email}`, printer_id: id, email: body.email, role: body.role, ends_at: body.ends_at ?? null, created_at: 1 }
    state.shares[id] = [...((state.shares[id] as Array<{ email: string }> | undefined) ?? []).filter(x => x.email !== body.email), made]
    return json(route, { share: made })
  }
  const shareGone = url.pathname.match(/^\/v1\/printers\/([^/]+)\/shares\/([^/]+)$/)
  if (shareGone && request.method() === 'DELETE') {
    const id = decodeURIComponent(shareGone[1])
    state.shares[id] = (state.shares[id] as Array<{ id: string }> | undefined)?.filter(x => x.id !== shareGone[2]) ?? []
    return json(route, { ok: true })
  }
  const list = url.pathname.match(PRINTER_LIST)
  if (list && request.method() === 'GET') {
    const [, id, kind] = list
    return json(route, { [kind]: state[kind as 'shares' | 'invites' | 'links'][decodeURIComponent(id)] ?? [] })
  }
  if (state.sessions && url.pathname === '/v1/me/sessions') {
    if (request.method() === 'GET') return json(route, { sessions: state.sessions })
    if (request.method() === 'DELETE' && url.searchParams.get('scope') === 'others') {
      const ended = state.sessions.filter(s => !s.current).length
      state.sessions = state.sessions.filter(s => s.current)
      return json(route, { ok: true, ended })
    }
  }
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': '*' } })
  switch (url.pathname) {
    case '/v1/me': return json(route, { account: { ...state.account, display_name: state.account.name }, endpoint_id: null, ...(state.staffRole === undefined ? {} : { staff_role: state.staffRole }) })
    case '/v1/me/assertion': return json(route, { assertion: 'e2e-assertion', expires_at: Math.floor(Date.now() / 1000) + 3600 })
    case '/v1/printers': return json(route, { printers: state.printers })
    case '/v1/me/notices': return json(route, { notices: [], unread: 0, next: null })
    case '/v1/approvals': return json(route, { approvals: state.approvals })
    case '/v1/me/preferences': {
      if (!state.preferences) return route.fulfill({ status: 404, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: 'Not Found' })
      if (request.method() === 'PUT') {
        const patch = request.postDataJSON() as Record<string, boolean>
        state.preferencePatches.push(patch)
        for (const [key, value] of Object.entries(patch)) if (key in state.preferences) state.preferences[key] = value
      }
      return json(route, { preferences: state.preferences })
    }
    default: return json(route, {})
  }
}

/**
 * Point the page at the fake console, signed in or not. With no saved URL a
 * page on localhost counts as served by the console, so its sign-in dialog
 * leaves for a real /authorize on the dev server mid-test.
 */
export async function useConsole (page: Page) {
  await page.addInitScript(([url]) => {
    localStorage.setItem('muon.cloud.url', url)
  }, [CONSOLE])
}

/** Signed in before the app starts: the stored session Control restores on load. */
export async function signIn (page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('muon.cloud.token', 'e2e-session')
  })
}

/**
 * The console serving this page itself, as on control.muon3d.com: Account's
 * settings only draw where the console serves Control (KAN-532 §2.1). Its API
 * is answered on the page's origin, and its silent `/authorize` says no.
 */
export async function serveConsoleHere (page: Page, state: ConsoleState, origin: string) {
  await page.route(`${origin}/v1/**`, route => answerConsole(route, state))
  await page.route(`${origin}/authorize**`, route => route.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"login_required"}' }))
  await page.addInitScript(([url]) => {
    localStorage.setItem('muon.cloud.url', url)
  }, [origin])
}
