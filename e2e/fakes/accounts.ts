import type { Page } from '@playwright/test'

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
  passkeys: unknown[]
  verified: boolean
}

export class AccountsFake {
  static readonly legacyRoutes = [
    'sign-up', 'sign-in', 'mfa', 'passkey/options', 'passkey',
    'magic-link/redeem', 'password/forgot', 'social'
  ] as const

  accounts: FakeAccount[] = []
  known: KnownAccount[] = []
  providers: Provider[] = [
    { id: 'password', enabled: true },
    { id: 'passkey', enabled: true },
    { id: 'magic_link', enabled: true },
    { id: 'google', enabled: true, last_used: false, flow: 'redirect' },
    { id: 'github', enabled: false, state: 'coming_soon', last_used: false, flow: 'redirect' },
    { id: 'microsoft', enabled: false, state: 'coming_soon', last_used: false, flow: 'redirect' },
    { id: 'apple', enabled: true, last_used: false, flow: 'redirect' }
  ]

  links: Record<string, unknown> = {}
  /** Keyed by method and pathname, for example GET /v1/auth/providers. */
  limits: Record<string, { remaining: number, retry_after_s?: number }> = {}

  passkeyPrompt: 'show' | 'hidden' = 'hidden'
  knownDelay = 0
  suspended = false
  signedIn?: FakeAccount
  awaitingCode?: FakeAccount
  handoffs: string[] = []
  seen: string[] = []
  clientEvents: unknown[] = []
}

const AUTH = '/v1/auth/'

export async function serveAccounts (page: Page, state: AccountsFake) {
  await page.route('/v1/client-events', route => {
    const request = route.request()
    return route.fulfill(accountsResponse(state, request.method(), '/v1/client-events', request.postDataJSON()))
  })
  await page.route('/v1/auth/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const response = accountsResponse(state, request.method(), path, request.postDataJSON())
    if (path === AUTH + 'known' && state.knownDelay) {
      await new Promise(resolve => setTimeout(resolve, state.knownDelay))
    }
    return route.fulfill(response)
  })
  for (const path of ['/v1/me', '/v1/me/passkey-prompt', '/v1/handoff']) {
    await page.route(path, route => route.fulfill(accountsResponse(state, route.request().method(), path)))
  }
  await page.route(url => url.pathname === '/handoff', async route => {
    state.handoffs.push(route.request().url())
    // Let the test inspect the Accounts page after the handoff request.
    await route.fulfill({ status: 204 })
  })
}

function json (status: number, body: unknown, headers: Record<string, string> = {}, contentType = 'application/json') {
  return { status, body: JSON.stringify(body), headers, contentType }
}

/** The response used by the route handler, including the same wire format in unit tests. */
export function accountsResponse (state: AccountsFake, method: string, path: string, body?: unknown) {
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
  switch (call) {
    case 'POST /v1/auth/sign-in': {
      const account = state.accounts.find(account => account.email === data.email && account.password === data.password)
      if (!account) return errorResponse(true, 401, 'invalid_credentials', 'wrong email or password')
      if (account.twoStep) {
        state.awaitingCode = account
        return json(403, { error: 'two-step verification required', mfa_required: true, mfa_token: 'fixture-mfa' })
      }
      return signIn(state, account)
    }
    case 'POST /v1/auth/mfa':
      if (!state.awaitingCode || data.mfa_token !== 'fixture-mfa' || !['123456', 'ABCD-1234'].includes(String(data.code))) {
        return errorResponse(true, 401, 'invalid_code', 'wrong code')
      }
      return signIn(state, state.awaitingCode)
    case 'POST /v1/auth/password/forgot':
      if (typeof data.email !== 'string') return errorResponse(true, 400, 'bad_request', 'email required')
      return json(202, { ok: true })
    case 'GET /v1/me':
      if (state.suspended) return json(403, { error: 'account suspended', staff_suspended: true })
      return json(200, { account: state.signedIn && accountProfile(state.signedIn), email_verified: state.signedIn?.verified ?? true })
    case 'GET /v1/me/passkey-prompt':
      return json(200, state.passkeyPrompt === 'show' ? { show: true, round: 1 } : { show: false, round: null })
    case 'POST /v1/handoff':
      return json(200, { code: 'fixture-handoff', url: '/handoff?code=fixture-handoff', expires_at: 1893456060 })
    case 'POST /v1/client-events':
      state.clientEvents.push(body)
      return { status: 204 }
    case 'GET /v1/auth/clients/fluidd':
      return json(200, { id: 'fluidd', name: 'Muon3D Control', first_party: true }, { 'Cache-Control': 'public, max-age=300' })
    case 'GET /v1/auth/providers':
      return json(200, { providers: state.providers })
    case 'GET /v1/auth/known':
      return json(200, { accounts: state.known })
    default:
      return errorResponse(legacy, 404, 'not_found', 'Not found')
  }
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


function accountProfile (account: FakeAccount) {
  return { name: account.name, email: account.email }
}

function signIn (state: AccountsFake, account: FakeAccount) {
  state.signedIn = account
  state.awaitingCode = undefined
  return json(200, { token: 'fixture-session', account: accountProfile(account) })
}
