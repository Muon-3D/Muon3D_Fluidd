import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'

/** What accounts sends with every answer, its redirects included: no page of its own may be framed. */
export const ACCOUNTS_HEADERS = { 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" }

interface KnownAccount {
  handle: string
  name: string
  email: string
  avatar_url: string | null
  initial: string
  last_method: string
  has_passkey: boolean
  has_password: boolean
  last_used: boolean
}

interface Provider {
  id: string
  enabled: boolean
  state?: 'coming_soon'
  last_used?: boolean
  flow?: 'redirect'
}

interface FakeAccount {
  email: string
  name: string
  password: string
  twoStep: boolean
  passkeys: Array<{ id: string, name: string, created_at: number, last_used_at?: number | null }>
  verified: boolean
  staff?: boolean
  created_at?: number
  deletion?: { requested_at: number, delete_after: number } | null
}

const admin = { id: 'admin', label: 'Admin', home_uri: 'https://admin.muon3d.com/' }
const staffClients = [
  admin,
  { id: 'fleet', label: 'Fleet', home_uri: 'https://fleet.muon3d.com/' },
  { id: 'observe', label: 'Observability', home_uri: 'https://observe.muon3d.com/' }
]

export class AccountsFake {
  static readonly legacyRoutes = [
    'sign-up', 'sign-in', 'mfa', 'passkey/options', 'passkey',
    'magic-link/redeem', 'password/forgot', 'social'
  ] as const

  accounts: FakeAccount[] = []
  uiPreferences: Record<string, unknown> = {}
  tokens: Record<string, unknown>[] = []
  tokenOptions?: { grantable_permissions: string[], allow_no_expiry: boolean }
  tokenNow?: number
  tokenSequence = 0
  known: KnownAccount[] = []
  // Mirrors GET /v1/auth/providers today: only Google has a console adapter
  // (Apple is draft muon-link-cloud #236; GitHub and Microsoft have none).
  providers: Provider[] = [
    { id: 'password', enabled: true },
    { id: 'passkey', enabled: true },
    { id: 'magic_link', enabled: true },
    { id: 'google', enabled: true, last_used: false, flow: 'redirect' },
    { id: 'github', enabled: false, state: 'coming_soon', last_used: false, flow: 'redirect' },
    { id: 'microsoft', enabled: false, state: 'coming_soon', last_used: false, flow: 'redirect' },
    { id: 'apple', enabled: false, state: 'coming_soon', last_used: false, flow: 'redirect' }
  ]

  links: Record<string, unknown> = {}
  /** Keyed by method and pathname, for example GET /v1/auth/providers. */
  limits: Record<string, { remaining: number, retry_after_s?: number }> = {}

  passkeyPrompt: 'show' | 'hidden' = 'hidden'
  knownDelay = 0
  suspended = false
  signedIn?: FakeAccount
  signedInWith: 'password' | 'passkey' | 'google' = 'password'
  signedInAt = new Date().toISOString()
  lastPasskeyAt: string | null = null
  awaitingCode?: FakeAccount
  confirming = false
  confirmationAt = 0
  spentCodes = new Set<string>()
  reauthPending = false
  /** The ways a refused passkey save names (KAN-14875). Unset: a server without the list. */
  possibleProofs?: string[]
  proofsLater?: Array<{ proof: string, from: string }>
  creationPending = false
  /** Opt in separately from the browser switch. Both simulated devices share this clock. */
  phoneApproval?: {
    now: () => number
    enabled?: boolean
    authenticator?: boolean
    approvers?: Array<{ id: string, name: string, app?: string, created_at?: number, last_used_at?: number | null }>
  }

  phoneSequence = 0
  approval?: {
    token: string
    deadline: number
    id: string
    number: string
    sent: number
    expires: number
    state: 'pending' | 'approved' | 'denied'
    approvedAt?: number
  }

  linkEmail = ''
  handoffs: string[] = []
  signUps: unknown[] = []
  signupAge: 'required' | 'optional' = 'optional'
  /**
   * One-time provider finish tickets the mocked provider callback hands out
   * (POST /v1/auth/oauth/finish). A ticket works once, like the console's.
   */
  finishTickets: Record<string, { account?: FakeAccount, twoStep?: boolean, used: boolean }> = {}
  finishDelay = 0
  /** What GET /v1/auth/magic-link/status answers. */
  linkState: 'pending' | 'used' | 'cancelled' | 'expired' = 'pending'
  linkRequests: unknown[] = []
  linkRequestedAt?: string
  seen: string[] = []
  clientEvents: unknown[] = []

  // Account page state (V3-SPEC §6)
  emailLinks: boolean | undefined = true
  printers: Array<Record<string, unknown>> = []
  sharesByPrinter: Record<string, { shares: Array<Record<string, unknown>>, invites: Array<Record<string, unknown>> }> = {}
  events: Array<Record<string, unknown>> = []
  identities: Array<Record<string, unknown>> = []
  sessions: Array<Record<string, unknown>> = []
  connectedApps: Array<Record<string, unknown>> = []
  preferences: Record<string, unknown> = {
    email_security: true,
    email_shared_with_you: true,
    email_access_requests: true,
    email_news: false,
    auto_reports: true
  }

  exports: Array<Record<string, unknown>> = []
  activity: Record<string, unknown> | null = null
  loggedOut = 0
  /**
   * Answer like the real console (KAN-9877): its `/v1` routes read `Authorization: Bearer` and nothing else, the
   * `__Host-muon3d_session` browser cookie is never a bearer token, and `GET /handoff` is a 303 to `next` that
   * sets that cookie. Off by default, so the other specs keep their cookie-less fixture.
   */
  consoleAuth = false
  cookieSession = false
  /**
   * The console's first-party public client `accounts` (KAN-9877): PKCE S256, no secret, redirect URI
   * `<origin>/auth/callback`, scope `account printers:read printers:write`. `GET /authorize` answers a code when the
   * browser has a session (`consoleAuth`: the cookie a handoff set; otherwise `signedIn`) and `login_required` when
   * not; `POST /token` exchanges it (or a refresh token) for a rotating pair and never an `id_token`.
   */
  codes = new Map<string, { challenge: string, scope: string }>()
  validAccess = new Set<string>()
  validRefresh = new Set<string>()
  authorizeCalls: string[] = []
  /** Which account each access token was issued to (the console binds a token to the session that minted it). */
  tokenOwner = new Map<string, FakeAccount>()
  /** The account of the bearer on the request being answered (`consoleAuth`). */
  bearerAccount?: FakeAccount
  /** `/v1/client-events` is anonymous: a bearer on it is refused and counted. */
  clientEventsBearer = 0
  tokenGrants: string[] = []
  /** Which refresh token was issued with each access token (`POST /v1/auth/sign-out` ends the pair). */
  pairOf = new Map<string, string>()
  /** The order sign-out calls reached the console: 'sign-out' (bearer) then 'logout' (cookie). */
  signOutOrder: string[] = []
  private issued = 0

  /** Whether the browser holds a console session. */
  get browserSession () {
    return this.consoleAuth ? this.cookieSession : Boolean(this.signedIn)
  }

  issueCode (challenge: string, scope: string) {
    const code = `fixture-code-${++this.issued}`
    this.codes.set(code, { challenge, scope })
    return code
  }

  issuePair () {
    const n = ++this.issued
    if (this.signedIn) this.tokenOwner.set(`access-${n}`, this.signedIn)
    this.validAccess.add(`access-${n}`)
    this.validRefresh.add(`refresh-${n}`)
    this.pairOf.set(`access-${n}`, `refresh-${n}`)
    return { access_token: `access-${n}`, refresh_token: `refresh-${n}`, token_type: 'Bearer', expires_in: 900, scope: 'account printers:read printers:write' }
  }

  /** The access token ran out (and, with `andRefresh`, the refresh token was ended too). */
  expireAccess (andRefresh = false) {
    this.validAccess.clear()
    if (andRefresh) this.validRefresh.clear()
  }
}

/** The one `iss` the console sends for every client (control.muon3d.com until the KAN-9808 switch). */
export const ISSUER = 'https://control.muon3d.com'

const AUTH = '/v1/auth/'

export async function serveAccounts (page: Page, state: AccountsFake) {
  await page.route('/v1/client-events', route => {
    const request = route.request()
    if (request.headers().authorization) {
      state.clientEventsBearer++
      return route.fulfill(errorResponse(false, 400, 'bearer_refused', 'client-events takes no token'))
    }
    return route.fulfill(accountsResponse(state, request.method(), '/v1/client-events', safeJson(request)))
  })
  if (state.phoneApproval) {
    await page.route('/__approval/**', route => {
      const request = route.request()
      return route.fulfill(accountsResponse(state, request.method(), new URL(request.url()).pathname, safeJson(request)))
    })
  }
  await page.route('/v1/auth/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const known = path.startsWith(AUTH + 'known')
    const cookie = known ? (await request.headerValue('cookie'))?.match(/(?:^|; *)fixture-known=([^;]+)/)?.[1] : undefined
    const response = accountsResponse(state, request.method(), path, safeJson(request), known
      ? {
          sameOrigin: request.headers().origin === new URL(request.url()).origin,
          cookie: cookie?.split(',').map(decodeURIComponent) ?? []
        }
      : undefined)
    if (path === AUTH + 'known' && state.knownDelay) {
      await new Promise(resolve => setTimeout(resolve, state.knownDelay))
    }
    if (path === AUTH + 'oauth/finish' && state.finishDelay) {
      await new Promise(resolve => setTimeout(resolve, state.finishDelay))
    }
    return route.fulfill(response)
  })
  await page.route(url => url.pathname === AUTH + 'confirm-context', route => {
    const request = route.request()
    if (request.headers().authorization) {
      return route.fulfill(errorResponse(false, 400, 'bearer_refused', 'confirm-context takes a browser session'))
    }
    const client = new URL(request.url()).searchParams.get('client')
    return route.fulfill(accountsResponse(state, request.method(), AUTH + 'confirm-context', { client }))
  })
  for (const path of ['/v1/me', '/v1/me/passkey-prompt', '/v1/handoff', '/v1/config']) {
    await page.route(path, route => {
      const request = route.request()
      const refused = bearerRefusal(state, request, path)
      if (refused) return route.fulfill(refused)
      return route.fulfill(accountsResponse(state, request.method(), path, safeJson(request)))
    })
  }
  // The client's own sign-out (KAN-9877): needs the access token; ends that token and the refresh token issued with it.
  await page.route(url => url.pathname === '/v1/auth/sign-out', route => {
    const request = route.request()
    if (request.method() !== 'POST') return route.fulfill(errorResponse(false, 405, 'method_not_allowed', 'POST only'))
    const bearer = /^Bearer\s+(\S+)/.exec(request.headers().authorization ?? '')?.[1]
    if (!bearer || !state.validAccess.has(bearer)) {
      state.seen.push('401 /v1/auth/sign-out')
      return route.fulfill(errorResponse(false, 401, 'missing_token', 'sign in first'))
    }
    state.signOutOrder.push('sign-out')
    state.validAccess.delete(bearer)
    const refresh = state.pairOf.get(bearer)
    if (refresh) state.validRefresh.delete(refresh)
    return route.fulfill(json(200, { ok: true }))
  })
  await page.route('/v1/me/**', route => {
    const request = route.request()
    const url = new URL(request.url())
    const refused = bearerRefusal(state, request, url.pathname)
    if (refused) return route.fulfill(refused)
    if (url.pathname === '/v1/me/activity-log') {
      state.seen.push(`GET ${url.pathname}${url.search}`)
      return route.fulfill(activityLogResponse(state, url.searchParams))
    }
    const path = url.pathname === '/v1/me/sessions' && request.method() === 'DELETE' ? url.pathname + url.search : url.pathname
    return route.fulfill(accountsResponse(state, request.method(), path, safeJson(request), undefined, request.headers().authorization))
  })
  for (const pattern of ['/v1/tokens', '/v1/tokens/**', '/v1/printers', '/v1/printers/**']) {
    await page.route(pattern, route => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      const refused = bearerRefusal(state, request, path)
      if (refused) return route.fulfill(refused)
      return route.fulfill(accountsResponse(state, request.method(), path, safeJson(request)))
    })
  }
  await page.route(url => url.pathname === '/authorize', async route => {
    await route.fulfill(authorizeAnswer(state, new URL(route.request().url())))
  })
  await page.route(url => url.pathname === '/token', async route => {
    const form = new URLSearchParams(route.request().postData() ?? '')
    state.tokenGrants.push(form.get('grant_type') ?? '')
    const refuse = (error: string) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error }) })
    if (form.get('client_id') !== 'accounts') return refuse('invalid_client')
    if (form.get('grant_type') === 'authorization_code') {
      const entry = state.codes.get(form.get('code') ?? '')
      state.codes.delete(form.get('code') ?? '')
      const verifier = form.get('code_verifier') ?? ''
      if (!entry || form.get('redirect_uri') !== `${new URL(route.request().url()).origin}/auth/callback` ||
          createHash('sha256').update(verifier).digest('base64url') !== entry.challenge) return refuse('invalid_grant')
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.issuePair()) })
    }
    if (form.get('grant_type') === 'refresh_token') {
      const token = form.get('refresh_token') ?? ''
      if (!state.validRefresh.delete(token)) return refuse('invalid_grant')
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.issuePair()) })
    }
    return refuse('unsupported_grant_type')
  })
  await page.route(url => url.pathname === '/logout', async route => {
    // The console only ends the session on POST; a GET just redirects to /sign-out.
    if (route.request().method() !== 'POST') {
      await route.fulfill({ status: 302, headers: { location: '/sign-out' } })
      return
    }
    state.loggedOut++
    state.signOutOrder.push('logout')
    state.signedIn = undefined
    state.cookieSession = false
    // Like the console: after sign-out it sends the browser to `/`.
    await route.fulfill({ status: 302, headers: { location: '/' } })
  })
  await page.route(url => url.pathname === '/handoff', async route => {
    state.handoffs.push(route.request().url())
    if (state.consoleAuth) {
      // The real console spends the code, sets its cookie and 303s to `next` (a path, else `/`).
      const next = new URL(route.request().url()).searchParams.get('next') ?? '/'
      state.cookieSession = true
      const target = next.startsWith('/') && !next.startsWith('//') ? next : '/'
      // Inline existing OAuth callback fixtures. For Admin, the spec observes
      // the browser's actual navigation to the authorize path.
      const destination = new URL(target, route.request().url())
      if (destination.pathname === '/authorize' && destination.searchParams.get('client_id') !== admin.id) {
        await route.fulfill(authorizeAnswer(state, destination))
        return
      }
      await route.fulfill({ status: 303, headers: { location: target } })
      return
    }
    // Let the test inspect the Accounts page after the handoff request.
    await route.fulfill({ status: 204 })
  })
}

/** `GET /authorize` for the first-party client `accounts`: a 303 back to the callback, with a code or an error. */
function authorizeAnswer (state: AccountsFake, url: URL) {
  const q = url.searchParams
  state.authorizeCalls.push(url.search)
  if (q.get('client_id') === admin.id) {
    const status = state.browserSession && state.signedIn?.staff && passkeyFresh(state) ? 200 : 403
    return { status, contentType: 'text/plain', body: status === 200 ? 'Admin authorization' : 'Staff passkey required' }
  }
  const redirect = `${url.origin}/auth/callback`
  if (q.get('client_id') !== 'accounts' || q.get('redirect_uri') !== redirect || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) {
    return { status: 400, contentType: 'text/plain', body: 'invalid_request' }
  }
  if (q.get('scope') !== 'account printers:read printers:write') {
    return { status: 303, headers: { location: `${redirect}?error=invalid_scope&state=${q.get('state')}&iss=${encodeURIComponent(ISSUER)}` } }
  }
  const back = new URLSearchParams({ state: q.get('state') ?? '', iss: ISSUER })
  if (state.browserSession) back.set('code', state.issueCode(q.get('code_challenge')!, q.get('scope')!))
  else back.set('error', 'login_required')
  return { status: 303, headers: { location: `${redirect}?${back}` } }
}

/**
 * `GET /v1/me/activity-log?kind=&limit=&cursor=` (E04 SPEC 9.3): newest first, `kind` a comma list,
 * `cursor` the index to continue from. Reads `state.events`, the same store as `/v1/me/events`.
 */
export function activityLogResponse (state: AccountsFake, params: URLSearchParams) {
  const kinds = params.get('kind')?.split(',').filter(Boolean)
  const limit = Math.min(50, Math.max(1, Number(params.get('limit') ?? 20) || 20))
  const from = Number(params.get('cursor') ?? 0) || 0
  const all = state.events.filter(e => !kinds || kinds.includes(String(e.kind)))
  const items = all.slice(from, from + limit)
  const next = from + limit < all.length ? String(from + limit) : null
  return json(200, { items, next_cursor: next })
}

/** `consoleAuth`: a `/v1` call with no `Authorization: Bearer` is a 401, whatever cookie the browser holds. */
function bearerRefusal (state: AccountsFake, request: { headers: () => Record<string, string> }, path: string) {
  if (!state.consoleAuth) return undefined
  const bearer = /^Bearer\s+(\S+)/.exec(request.headers().authorization ?? '')?.[1]
  // 'fixture-session' is the sign-in page's own legacy session (`signIn` below), valid for its handoff only.
  // The console refuses a client token on these two (a legacy sign-in session may start a handoff).
  if (bearer && bearer !== 'fixture-session' && state.validAccess.has(bearer) && (path === '/v1/handoff' || /^\/v1\/printers\/[^/]+\/access$/.test(path))) {
    return errorResponse(path === '/v1/handoff', 403, 'forbidden', 'a client token cannot do this')
  }
  if (bearer && (state.validAccess.has(bearer) || bearer === 'fixture-session')) {
    state.bearerAccount = state.tokenOwner.get(bearer)
    return undefined
  }
  state.seen.push(`401 ${path}`)
  return errorResponse(path === '/v1/me' || path === '/v1/handoff', 401, 'missing_token', 'sign in first')
}

function safeJson (request: { postDataJSON: () => unknown }): unknown {
  try {
    return request.postDataJSON()
  } catch {
    return undefined
  }
}

function json (status: number, body: unknown, headers: Record<string, string> = {}, contentType = 'application/json') {
  return { status, body: JSON.stringify(body), headers, contentType }
}

const choices = ['12', '47', '83']
const approvalDevice = 'iPhone'
const approvalBrowser = 'Chrome on Windows'
const approvalPlace = 'Local area'

function sendApproval (state: AccountsFake, previous?: AccountsFake['approval']) {
  const sent = Math.floor(state.phoneApproval!.now() / 1000)
  const deadline = previous?.deadline ?? sent + 300
  const sequence = ++state.phoneSequence
  const number = previous?.number === '47' ? '12' : '47'
  const expires = Math.min(sent + 120, deadline)
  state.approval = {
    token: previous?.token ?? 'attempt-' + sequence,
    id: 'request-' + sequence,
    number,
    sent,
    deadline,
    expires,
    state: 'pending'
  }
  return {
    number,
    sent_at: sent,
    expires_at: expires,
    device: approvalDevice,
    browser: approvalBrowser,
    passkey: !!state.awaitingCode?.passkeys.length
  }
}

function approvalResponse (state: AccountsFake, call: string, data: Record<string, unknown>) {
  const request = state.approval
  const account = state.awaitingCode
  const unavailable = () => errorResponse(false, 404, 'not_found', 'No request')
  if (!request || !state.phoneApproval || !account) return unavailable()
  const now = Math.floor(state.phoneApproval.now() / 1000)
  if (call.startsWith('POST /v1/')) {
    if (data.mfa_token !== request.token) return unavailable()
    if (call.endsWith('/resend')) {
      if (now >= request.deadline || request.state !== 'pending') return unavailable()
      return json(200, { app_approval: sendApproval(state, request) })
    }
    if (request.state === 'denied') return json(200, { state: 'denied' })
    if (now >= request.expires) return json(200, { state: 'expired' })
    if (request.state === 'pending') return json(200, { state: 'pending' })
    const session = JSON.parse(signIn(state, account).body)
    state.sessions = [{
      id: 'approved-browser-' + state.phoneSequence,
      current: true,
      kind: 'browser',
      device_label: approvalBrowser,
      place: approvalPlace,
      created_at: request.approvedAt,
      last_used_at: now
    }, ...state.sessions.map(row => ({ ...row, current: false }))]
    return json(200, { state: 'approved', approved_at: request.approvedAt, session })
  }
  if (request.state !== 'pending' || now >= request.expires) return unavailable()
  if (call === 'GET /__approval/request') {
    return json(200, {
      id: request.id,
      choices,
      email: account.email,
      client: 'Muon Control',
      browser: approvalBrowser,
      place: approvalPlace,
      sent_at: request.sent,
      expires_at: request.expires
    })
  }
  if (data.id !== request.id) return unavailable()
  const matches = data.number === request.number
  if (call === 'POST /__approval/match') return json(200, { matches })
  if (data.decision === 'approve' && matches) {
    request.state = 'approved'
    request.approvedAt = now
  } else if (data.decision === 'deny') request.state = 'denied'
  else return errorResponse(false, 400, 'choose_number', 'Check the number')
  return json(200, { ok: true })
}

function tokenEvent (state: AccountsFake, kind: string, row: Record<string, unknown>) {
  state.events.unshift({
    id: 'change-' + state.events.length,
    kind,
    at: state.tokenNow ?? Math.floor(Date.now() / 1000),
    detail: { name: row.name }
  })
}

function spendCode (state: AccountsFake, value: unknown) {
  if (value !== '123456' && value !== 'ABCD-1234') return false
  const key = value === '123456' ? String(Math.floor(Date.now() / 30000)) : value
  if (state.spentCodes.has(key)) return false
  state.spentCodes.add(key)
  return true
}

// signin.rs checks staff proof, then auth.rs checks the session or password
// and code together. Options do neither. Refusal precedes spending the ceremony.
function confirmChange (state: AccountsFake, call: string, body: Record<string, unknown>, authorization?: string) {
  const me = state.bearerAccount ?? state.signedIn
  if (!me) return errorResponse(false, 401, 'unauthorized', 'Sign in required')
  const refuse = (error: string) => json(403, { error, reauth_required: true })
  const temporary = authorization === 'Bearer fixture-confirmation'
  const fresh = Date.now() - (temporary ? state.confirmationAt : Date.parse(state.signedInAt)) < 600000
  const staff = me.staff && !call.startsWith('PATCH') && call !== 'DELETE /v1/me'
  let checked = false
  if (call === 'POST /v1/me/passkeys' && state.possibleProofs) {
    const byPasskey = !temporary && state.lastPasskeyAt && Date.now() - Date.parse(state.lastPasskeyAt) < 600000
    // A listed password takes an authenticator code here, never a recovery code.
    if (byPasskey || (state.possibleProofs.includes('password_app_code') && me.password === body.password &&
      body.code === '123456' && spendCode(state, body.code))) return
    return json(403, { error: 'confirm it is you', reauth_required: true, possible_proofs: state.possibleProofs, proofs_later: state.proofsLater })
  }
  if (staff && (temporary || !state.lastPasskeyAt || Date.now() - Date.parse(state.lastPasskeyAt) >= 600000)) {
    if (me.passkeys.length) return refuse('confirm with a passkey it had before you signed in')
    if (!me.twoStep) return json(403, { error: 'ask a custodian' })
    checked = spendCode(state, body.code)
    if (!checked) return refuse('enter a current code from your authenticator app')
  }
  if (body.password === undefined && (call !== 'PUT /v1/me/password' || !me.password) && fresh) return
  if (!me.password) return refuse('sign in again to confirm it is you')
  if (me.password !== body.password) return refuse('enter your password to confirm it is you')
  if (me.twoStep && !checked && !spendCode(state, body.code)) return refuse('enter a current code from your authenticator app')
}

function confirmationSession (state: AccountsFake, account: FakeAccount) {
  state.confirming = false
  state.awaitingCode = undefined
  state.confirmationAt = Date.now()
  state.validAccess.add('fixture-confirmation')
  state.tokenOwner.set('fixture-confirmation', account)
  return json(200, { token: 'fixture-confirmation', account: accountProfile(account) })
}

/** The response used by the route handler, including the same wire format in unit tests. */
export function accountsResponse (state: AccountsFake, method: string, path: string, body?: unknown, browser?: { sameOrigin: boolean, cookie: string[] }, authorization?: string) {
  const call = `${method} ${path}`
  state.seen.push(call)
  const legacy = path === '/v1/me' || path === '/v1/handoff' ||
    AccountsFake.legacyRoutes.some(route => path === AUTH + route)
  const limit = state.limits[call]

  if (limit) {
    if (limit.remaining <= 0) {
      return errorResponse(legacy, 429, 'rate_limited', 'Too many requests', limit.retry_after_s)
    }
    limit.remaining--
  }

  const data = (body ?? {}) as Record<string, unknown>
  if (authorization === 'Bearer fixture-confirmation' && path.startsWith('/v1/me/passkeys') &&
    Date.now() - state.confirmationAt >= 600000) {
    return errorResponse(false, 401, 'unauthorized', 'Confirmation expired')
  }
  // Before any proof is looked at: nothing is spent for a page that shows another account.
  const writer = state.bearerAccount ?? state.signedIn
  if (call === 'POST /v1/me/passkeys' && data.account_id !== undefined && writer && data.account_id !== accountProfile(writer).id) {
    return errorResponse(false, 409, 'account_changed', 'Another account is signed in')
  }
  if (['POST /v1/me/passkeys', 'PUT /v1/me/password', 'PUT /v1/me/email', 'DELETE /v1/me'].includes(call) ||
    /^(PATCH|DELETE) \/v1\/me\/passkeys\//.test(call)) {
    const refusal = confirmChange(state, call, data, authorization)
    if (refusal) return refusal
  }
  switch (call) {
    case 'PUT /v1/me/password':
      return json(200, { ok: true, signed_out: true })
    case 'PUT /v1/me/email':
      return json(200, { ok: true })
    case 'GET /v1/auth/confirm-context': {
      // As the console: the session first, then the client.
      const account = state.browserSession && state.signedIn
      if (!account) return errorResponse(false, 401, 'no_session', 'Sign in first')
      const client = staffClients.find(one => one.id === data.client)
      if (!client) return errorResponse(false, 400, 'unknown_client', 'Unknown staff client')
      return json(200, {
        client,
        account: { display_name: account.name, email: account.email, initial: account.name.charAt(0) },
        signed_in: { method: state.signedInWith, at: state.signedInAt },
        last_passkey_at: state.lastPasskeyAt,
        passkey_fresh: passkeyFresh(state),
        has_passkey: account.passkeys.length > 0,
        staff: account.staff === true
      }, { 'Cache-Control': 'no-store' })
    }
    case 'POST /v1/auth/passkey/options': {
      return json(200, {
        ceremony_id: 'fixture-passkey-ceremony',
        options: { publicKey: { challenge: 'YWNjb3VudHM', userVerification: 'required', allowCredentials: [] } }
      })
    }
    case 'POST /v1/auth/passkey': {
      const credential = data.credential as { id?: string, response?: { signature?: string } } | undefined
      const account = state.accounts.find(candidate => candidate.passkeys.some(key => key.id === credential?.id))
      if (data.ceremony_id !== 'fixture-passkey-ceremony' || !credential?.response?.signature || !account) {
        return errorResponse(true, 401, 'invalid_credentials', 'Passkey sign-in failed')
      }
      return signIn(state, account, 'passkey')
    }
    case 'POST /v1/auth/sign-in': {
      const account = state.accounts.find(account => account.email === data.email && account.password === data.password)
      if (!account) return errorResponse(true, 401, 'invalid_credentials', 'wrong email or password')
      state.confirming = data.device === 'Muon3D sign-in'
      if (account.twoStep) {
        state.awaitingCode = account
        const phones = state.phoneApproval
        const approval = phones && phones.enabled !== false && phones.approvers?.length !== 0 ? sendApproval(state) : undefined
        return json(403, {
          error: 'two-step verification required',
          mfa_required: true,
          mfa_token: state.approval?.token ?? 'fixture-mfa',
          app_approval: approval
        })
      }
      return state.confirming ? confirmationSession(state, account) : signIn(state, account)
    }
    case 'POST /v1/auth/sign-up': {
      if (typeof data.email !== 'string' || typeof data.password !== 'string' || typeof data.name !== 'string') {
        return errorResponse(true, 400, 'bad_request', 'email, password and name are required')
      }
      if (state.accounts.some(account => account.email === data.email)) return errorResponse(true, 409, 'taken', 'an account with this email already exists')
      const account: FakeAccount = {
        email: String(data.email), name: String(data.name), password: String(data.password), twoStep: false, passkeys: [], verified: false
      }
      state.accounts.push(account)
      state.signUps.push(data)
      return signIn(state, account)
    }
    case 'GET /v1/config':
      return json(200, { signup_age: state.signupAge })
    case 'POST /v1/me/email/verify-code':
      if (data.code !== '123456') return errorResponse(false, 401, 'code_invalid', 'That code did not work')
      if (state.signedIn) state.signedIn.verified = true
      return json(200, { ok: true, email: state.signedIn?.email, email_verified: true })
    case 'POST /v1/me/email/verify-resend':
      return json(202, { ok: true, resend_after_s: 60 })
    case 'POST /v1/me/email/replace-unverified':
      if (state.accounts.some(account => account.email === data.email)) return errorResponse(false, 409, 'email_taken', 'Taken')
      if (state.signedIn) state.signedIn.email = String(data.email)
      return json(200, { ok: true, email: data.email })
    case 'POST /v1/auth/oauth/finish': {
      const ticket = state.finishTickets[String(data.ticket)]
      if (!ticket || ticket.used || !ticket.account) return errorResponse(false, 401, 'ticket_invalid', 'That sign-in has expired')
      ticket.used = true
      if (ticket.twoStep) {
        state.approval = undefined
        state.awaitingCode = ticket.account
        return json(403, { mfa_required: true, mfa_token: 'fixture-mfa', masked_email: 't•••@example.test' })
      }
      return signIn(state, ticket.account)
    }
    case 'POST /v1/auth/magic-link':
      state.linkRequests.push(data)
      state.linkEmail = String(data.email)
      return json(202, { ok: true, request_id: 'req-' + state.linkRequests.length, poll_proof: 'proof-' + state.linkRequests.length })
    case 'POST /v1/auth/magic-link/code': {
      const account = state.accounts.find(candidate => candidate.email === state.linkEmail)
      if (data.code === '999999') return errorResponse(false, 401, 'magic_code_burned', 'Burned')
      if (data.code !== '123456' || !account) return errorResponse(false, 401, 'code_invalid', 'Wrong')
      return signIn(state, account)
    }
    case 'GET /v1/auth/magic-link/status':
      return json(200, { state: state.linkState })
    case 'POST /v1/auth/magic-link/info':
      if (data.token === 'good') {
        return json(200, {
          masked_email: 't•••@example.test',
          client_id: 'fluidd',
          client_name: 'Muon3D Control',
          requested_at: state.linkRequestedAt ?? new Date(Date.now() - 120_000).toISOString(),
          requested_from: { label: 'Chrome on Windows', place: 'London' }
        })
      }
      return linkProblem(data.token === 'expired' ? 'link_expired' : data.token === 'used' ? 'link_used' : 'link_unknown', data.token === 'unknown' ? null : 't•••@example.test')
    case 'POST /v1/auth/magic-link/redeem': {
      const account = state.accounts[0]
      return data.token === 'good' && account ? signIn(state, account) : errorResponse(true, 401, 'bad_link', 'bad link')
    }
    case 'POST /v1/auth/magic-link/cancel':
      return data.token === 'good' ? json(200, { ok: true, reset_ticket: 'ticket-1' }) : linkProblem('link_used', 't•••@example.test')
    case 'POST /v1/auth/magic-link/resend':
      return json(202, { ok: true })
    case 'POST /v1/auth/password/forgot-ticket':
      return data.reset_ticket === 'ticket-1' ? json(202, { ok: true }) : errorResponse(false, 401, 'ticket_invalid', 'Invalid')
    case 'GET /__approval/request':
    case 'POST /__approval/match':
    case 'POST /__approval/decision':
    case 'POST /v1/auth/mfa/approval':
    case 'POST /v1/auth/mfa/approval/resend':
      return approvalResponse(state, call, data)
    case 'POST /v1/auth/mfa':
      if (!state.awaitingCode || data.mfa_token !== (state.approval?.token ?? 'fixture-mfa') ||
        (state.approval && (state.approval.state !== 'pending' || state.phoneApproval!.now() >= state.approval.deadline * 1000)) ||
        !spendCode(state, data.code)) {
        return errorResponse(true, 401, 'invalid_code', 'wrong code')
      }
      return state.confirming ? confirmationSession(state, state.awaitingCode) : signIn(state, state.awaitingCode)
    case 'POST /v1/auth/password/forgot':
      if (typeof data.email !== 'string') return errorResponse(true, 400, 'bad_request', 'email required')
      return json(200, { ok: true })
    case 'GET /v1/me/ui-preferences': return json(200, state.uiPreferences)
    case 'PATCH /v1/me/ui-preferences':
      for (const [key, value] of Object.entries(data)) {
        if (value === null) delete state.uiPreferences[key]
        else state.uiPreferences[key] = value
      }
      return json(200, state.uiPreferences)
    case 'GET /v1/tokens': return json(200, { tokens: state.tokens, limit: 20, ...state.tokenOptions })
    case 'POST /v1/tokens': {
      const created = state.tokenNow ?? Math.floor(Date.now() / 1000)
      const days = data.expires_in_days === undefined ? 30 : data.expires_in_days
      const allowed = state.tokenOptions?.grantable_permissions ?? ['files:read', 'files:write', 'account:read']
      if (!Array.isArray(data.permissions) || !data.permissions.length || data.permissions.some(id => !allowed.includes(id))) {
        return errorResponse(false, 400, 'invalid_permission', 'Choose permissions')
      }
      if (days !== null && (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365)) {
        return errorResponse(false, 400, 'invalid_expiry', 'Choose an expiry')
      }
      const row = {
        name: data.name,
        apps: data.apps,
        permissions: data.permissions,
        printer_ids: data.printer_ids,
        id: 'fixture-' + ++state.tokenSequence,
        prefix: 'demo',
        last4: 'once',
        status: 'active',
        created_at: created,
        expires_at: typeof days === 'number' ? created + days * 86400 : null,
        last_used_at: null
      }
      state.tokens.push(row)
      tokenEvent(state, 'token_created', row)
      return json(200, { ...row, token: 'fixture-shown-once' })
    }
    case 'GET /v1/me': {
      if (state.suspended) return json(403, { error: 'account suspended', staff_suspended: true })
      const me = state.consoleAuth && state.bearerAccount ? state.bearerAccount : state.signedIn
      return json(200, {
        account: me && accountProfile(me),
        email_verified: me?.verified ?? true,
        ...(me
          ? {
              staff_roles: me.staff ? ['admin'] : [],
              sign_in: {
                password: Boolean(me.password),
                passkeys: me.passkeys.length,
                identities: state.identities.map(i => String(i.provider ?? '')),
                two_step: me.twoStep,
                recovery_left: me.twoStep ? 8 : 0,
                email_links: state.emailLinks,
                approvers: state.phoneApproval?.approvers,
                authenticator: state.phoneApproval?.authenticator,
                app_approval: state.phoneApproval?.enabled
              },
              passkey_prompt: state.passkeyPrompt
            }
          : {})
      })
    }
    case 'PUT /v1/me/approvers': {
      const phones = state.phoneApproval
      if (!phones?.approvers || !state.signedIn) return errorResponse(false, 404, 'unavailable', 'Unavailable')
      if (typeof data.enabled !== 'boolean' || (data.enabled && !phones.approvers.length)) {
        return errorResponse(false, 400, 'bad_request', 'Check the phone list')
      }
      if (!data.enabled && !phones.authenticator) return errorResponse(false, 409, 'last_step', 'Keep a second step')
      phones.enabled = data.enabled
      if (!phones.enabled) state.approval = undefined
      return json(200, { ok: true })
    }
    case 'PUT /v1/me/sign-in-options': {
      const me = state.signedIn
      if (!me) return errorResponse(false, 401, 'unauthorized', 'Sign in required')
      if (state.emailLinks === undefined) return errorResponse(false, 404, 'not_found', 'Unavailable')
      if (typeof data.email_links !== 'boolean') return errorResponse(false, 400, 'bad_request', 'Choose on or off')
      if (!data.email_links && !me.password && !me.passkeys.length && !state.identities.length) {
        return errorResponse(false, 409, 'last_sign_in_method', 'Add another way to sign in')
      }
      state.emailLinks = data.email_links
      return json(200, { ok: true, email_links: state.emailLinks })
    }
    case 'PATCH /v1/me':
      if (!state.signedIn) return errorResponse(false, 401, 'unauthorized', 'Sign in required')
      if (typeof data.name === 'string' && data.name.trim()) {
        state.signedIn.name = data.name.trim()
      }
      return json(200, { account: accountProfile(state.signedIn) })
    case 'GET /v1/me/passkey-prompt':
      return json(200, state.passkeyPrompt === 'show' ? { show: true, round: 1 } : { show: false, round: null })
    case 'POST /v1/me/passkey-prompt':
      if (data.action !== 'not_now') return errorResponse(false, 400, 'bad_request', 'Choose an action')
      state.passkeyPrompt = 'hidden'
      return json(200, { ok: true })
    case 'POST /v1/me/passkeys/options':
      state.creationPending = true
      return json(200, {
        // Only a session that still needs a proof is told the ways.
        ...(state.possibleProofs && !(state.lastPasskeyAt && Date.now() - Date.parse(state.lastPasskeyAt) < 600000)
          ? { possible_proofs: state.possibleProofs, proofs_later: state.proofsLater }
          : {}),
        ceremony_id: 'create',
        options: {
          publicKey: {
            challenge: 'Zm9v',
            rp: { name: 'MUON3D' },
            user: { id: 'YmFy', name: 'Account', displayName: 'Account' },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }]
          }
        }
      })
    case 'POST /v1/me/passkeys': {
      const credential = data.credential as { id?: string, response?: { attestationObject?: string } } | undefined
      if (!state.signedIn || !state.creationPending || data.ceremony_id !== 'create' || !credential?.id || !credential.response?.attestationObject) {
        return errorResponse(false, 400, 'bad_request', 'No passkey')
      }
      state.creationPending = false
      const key = { id: credential.id, name: String(data.name), created_at: Math.floor(Date.now() / 1000) }
      state.signedIn.passkeys.push(key)
      state.passkeyPrompt = 'hidden'
      return json(200, key)
    }
    case 'GET /v1/me/passkeys':
      return json(200, { passkeys: state.signedIn?.passkeys ?? [] })
    case 'POST /v1/me/reauth/passkey/options':
      if (!state.signedIn?.passkeys.length) return json(409, { error: 'No passkeys' })
      state.reauthPending = true
      return json(200, {
        ceremony_id: 'fixture-reauth',
        options: {
          publicKey: {
            challenge: 'Zm9v',
            userVerification: 'required',
            allowCredentials: state.signedIn.passkeys.map(({ id }) => ({ id, type: 'public-key' }))
          }
        },
        expires_at: Math.floor(Date.now() / 1000) + 300
      })
    case 'POST /v1/me/reauth/passkey': {
      const pending = state.reauthPending
      state.reauthPending = false
      const credential = data.credential as { id?: string, response?: { signature?: string } } | undefined
      if (!pending || data.ceremony_id !== 'fixture-reauth' || !credential?.response?.signature ||
        !state.signedIn?.passkeys.some(key => key.id === credential.id)) {
        return json(403, { error: 'Passkey confirmation expired', reauth_required: true })
      }
      state.signedInAt = state.lastPasskeyAt = new Date().toISOString()
      return json(200, { ok: true })
    }
    case 'GET /v1/me/identities':
      return json(200, { identities: state.identities })
    case 'GET /v1/me/events':
      return json(200, { events: state.events })
    case 'GET /v1/me/activity':
      return state.activity ? json(200, state.activity) : errorResponse(false, 404, 'not_found', 'Not found')
    case 'GET /v1/me/sessions':
      return json(200, { sessions: state.sessions })
    case 'DELETE /v1/me/sessions?scope=others': {
      const before = state.sessions.length
      state.sessions = state.sessions.filter(s => Boolean(s.current))
      return json(200, { ok: true, ended: before - state.sessions.length })
    }
    case 'GET /v1/me/connected-apps':
      return json(200, { apps: state.connectedApps })
    case 'GET /v1/me/preferences':
      return json(200, { preferences: state.preferences })
    case 'PUT /v1/me/preferences':
      state.preferences = { ...state.preferences, ...data }
      return json(200, { preferences: state.preferences })
    case 'GET /v1/me/exports':
      return json(200, { exports: state.exports })
    case 'POST /v1/me/exports': {
      const item = { id: `exp-${state.exports.length + 1}`, status: 'pending', created_at: Math.floor(Date.now() / 1000) }
      state.exports.unshift(item)
      return json(202, { export: item })
    }
    case 'DELETE /v1/me': {
      const account = state.consoleAuth ? state.bearerAccount : state.signedIn
      if (!account) return errorResponse(false, 401, 'unauthorized', 'Sign in required')
      const now = Math.floor(Date.now() / 1000)
      account.deletion ??= { requested_at: now, delete_after: now + 14 * 86_400 }
      return json(200, { ok: true, ...account.deletion })
    }
    case 'POST /v1/me/deletion/cancel': {
      const account = state.consoleAuth ? state.bearerAccount : state.signedIn
      if (!account) return errorResponse(false, 401, 'unauthorized', 'Sign in required')
      account.deletion = null
      return json(200, { ok: true })
    }
    case 'GET /v1/printers':
      return json(200, { printers: state.printers })
    case 'POST /v1/auth/sign-out':
      state.validAccess.delete(authorization === 'Bearer fixture-confirmation' ? 'fixture-confirmation' : 'fixture-session')
      return json(200, { ok: true })
    case 'POST /v1/handoff':
      return json(200, { code: 'fixture-handoff', url: '/handoff?code=fixture-handoff', expires_at: Math.floor(Date.now() / 1000) + 60 })
    case 'POST /v1/client-events':
      state.clientEvents.push(body)
      return { status: 204 }
    case 'GET /v1/auth/clients/fluidd':
      return json(200, { id: 'fluidd', name: 'Muon3D Control', first_party: true }, { 'Cache-Control': 'public, max-age=300' })
    case 'GET /v1/auth/clients/accounts':
      return json(200, { id: 'accounts', name: 'your MUON3D account', first_party: true }, { 'Cache-Control': 'public, max-age=300' })
    case 'GET /v1/auth/providers':
      return json(200, { providers: state.providers })
    case 'GET /v1/auth/known':
      return json(200, { accounts: browser ? state.known.filter(row => browser.cookie.includes(row.handle)) : state.known })
    default:
      break
  }

  const knownMatch = /^\/v1\/auth\/known\/([^/]+)$/.exec(path)
  if (method === 'DELETE' && knownMatch) {
    if (!browser?.sameOrigin) return errorResponse(false, 403, 'origin_refused', 'Request refused')
    const handle = decodeURIComponent(knownMatch[1])
    if (!browser.cookie.includes(handle)) return { status: 204 }
    state.known = state.known.filter(row => row.handle !== handle)
    return { status: 204 }
  }

  // Dynamic paths for account actions
  const tokenMatch = /^\/v1\/tokens\/([^/]+)(\/rotate)?$/.exec(path)
  if (tokenMatch) {
    const record = state.tokens.find(t => t.id === decodeURIComponent(tokenMatch[1]))
    if (!record) return errorResponse(false, 404, 'not_found', 'Token not found')
    if (method === 'POST' && tokenMatch[2] && record.status === 'active') {
      const hours = data.grace_hours
      if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 0 || hours > 168) {
        return errorResponse(false, 400, 'invalid_grace', 'Choose a grace period')
      }
      const now = state.tokenNow ?? Math.floor(Date.now() / 1000)
      record.last4 = String(++state.tokenSequence).padStart(4, '•').slice(-4)
      record.grace_until = hours ? now + hours * 3600 : null
      tokenEvent(state, 'token_rotated', record)
      return json(200, { ...record, token: '•'.repeat(24) + record.last4 })
    }
    if (method === 'DELETE' && !tokenMatch[2]) {
      state.tokens = state.tokens.filter(row => row !== record)
      tokenEvent(state, 'token_revoked', record)
      return json(200, { id: record.id, revoked: true })
    }
  }

  const passkeyMatch = /^\/v1\/me\/passkeys\/([^/]+)$/.exec(path)
  if (passkeyMatch && state.signedIn) {
    const id = decodeURIComponent(passkeyMatch[1])
    if (method === 'PATCH') {
      const pk = state.signedIn.passkeys.find(p => p.id === id)
      if (pk && typeof data.name === 'string') pk.name = data.name
      return json(200, { ok: true })
    }
    if (method === 'DELETE') {
      state.signedIn.passkeys = state.signedIn.passkeys.filter(p => p.id !== id)
      return json(200, { ok: true })
    }
  }

  const identityMatch = /^\/v1\/me\/identities\/([^/]+)$/.exec(path)
  if (identityMatch && method === 'DELETE') {
    const provider = decodeURIComponent(identityMatch[1])
    state.identities = state.identities.filter(i => i.provider !== provider)
    return json(200, { ok: true })
  }

  const sessionMatch = /^\/v1\/me\/(?:sessions|devices)\/([^/]+)$/.exec(path)
  if (sessionMatch && method === 'DELETE') {
    const id = decodeURIComponent(sessionMatch[1])
    state.sessions = state.sessions.filter(s => s.id !== id && s.parent_id !== id)
    return json(200, { ok: true })
  }

  const appMatch = /^\/v1\/me\/connected-apps\/([^/]+)$/.exec(path)
  if (appMatch && method === 'DELETE') {
    const id = decodeURIComponent(appMatch[1])
    state.connectedApps = state.connectedApps.filter(a => a.client_id !== id)
    return json(200, { ok: true })
  }

  const sharesMatch = /^\/v1\/printers\/([^/]+)\/shares$/.exec(path)
  if (sharesMatch) {
    const pid = decodeURIComponent(sharesMatch[1])
    const bucket = state.sharesByPrinter[pid] ?? { shares: [], invites: [] }
    if (method === 'GET') return json(200, bucket)
    if (method === 'POST') {
      const invite = { id: `inv-${bucket.invites.length + 1}`, email: String(data.email ?? ''), role: String(data.role ?? 'operator') }
      bucket.invites.push(invite)
      state.sharesByPrinter[pid] = bucket
      return json(201, { invite })
    }
  }

  const approver = /^\/v1\/me\/approvers\/([^/]+)$/.exec(path)
  if (approver && state.signedIn && state.phoneApproval?.approvers) {
    const { approvers } = state.phoneApproval
    const device = approvers.find(phone => phone.id === decodeURIComponent(approver[1]))
    if (!device) return errorResponse(false, 404, 'not_found', 'Phone not found')
    if (method === 'DELETE') {
      if (approvers.length === 1 && !state.phoneApproval.authenticator) return errorResponse(false, 409, 'last_step', 'Keep a second step')
      state.phoneApproval.approvers = approvers.filter(phone => phone !== device)
      if (!state.phoneApproval.approvers.length) state.phoneApproval.enabled = false
      state.approval = undefined
      return json(200, { ok: true })
    }
    if (method === 'PATCH' && typeof data.name === 'string' && data.name.trim()) {
      device.name = data.name.trim()
      return json(200, { ok: true })
    }
  }

  const printerMatch = /^\/v1\/printers\/([^/]+)$/.exec(path)
  if (printerMatch && method === 'DELETE') {
    const pid = decodeURIComponent(printerMatch[1])
    state.printers = state.printers.filter(p => p.id !== pid)
    return json(200, { ok: true })
  }

  return errorResponse(legacy, 404, 'not_found', 'Not found')
}

function errorResponse (legacy: boolean, status: number, code: string, title: string, retryAfter?: number) {
  const headers: Record<string, string> = {}
  if (retryAfter !== undefined) headers['Retry-After'] = String(retryAfter)
  if (legacy) return json(status, { error: title }, headers)
  return json(status, {
    type: `https://muon3d.com/errors/${code}`,
    title,
    status,
    code,
    detail: title,
    request_id: 'accounts-e2e',
    ...(retryAfter === undefined ? {} : { retry_after_s: retryAfter })
  }, headers, 'application/problem+json')
}

function linkProblem (code: string, masked: string | null) {
  return json(410, {
    type: `https://muon3d.com/errors/${code}`, title: code, status: 410, code, detail: code, request_id: 'accounts-e2e', masked_email: masked
  }, {}, 'application/problem+json')
}

const defaultCreatedAt = Math.floor(Date.now() / 1000) - 365 * 86_400
const accountIds = new WeakMap<FakeAccount, string>()
let nextAccountId = 0

function accountProfile (account: FakeAccount) {
  if (!accountIds.has(account)) accountIds.set(account, 'fixture-account-' + ++nextAccountId)
  return {
    id: accountIds.get(account)!,
    name: account.name,
    email: account.email,
    has_password: Boolean(account.password),
    two_step: account.twoStep,
    created_at: account.created_at ?? defaultCreatedAt,
    ...(account.deletion ? { deletion: account.deletion } : {})
  }
}

function passkeyFresh (state: AccountsFake) {
  return state.signedInWith === 'passkey' && state.lastPasskeyAt !== null &&
    Date.now() - Date.parse(state.lastPasskeyAt) <= 300_000
}

function signIn (state: AccountsFake, account: FakeAccount, method: AccountsFake['signedInWith'] = 'password') {
  state.signedIn = account
  state.signedInWith = method
  if (method === 'passkey') state.validAccess.add('fixture-session')
  state.signedInAt = new Date().toISOString()
  state.lastPasskeyAt = method === 'passkey' ? state.signedInAt : null
  state.awaitingCode = undefined
  state.approval = undefined
  return json(200, { token: 'fixture-session', account: accountProfile(account) })
}
