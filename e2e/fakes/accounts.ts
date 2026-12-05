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
  limits: Record<string, { remaining: number, retry_after_s: number }> = {}

  passkeyPrompt: 'show' | 'hidden' = 'show'
  seen: string[] = []
  clientEvents: unknown[] = []
}

const AUTH = '/v1/auth/'

export async function serveAccounts (page: Page, state: AccountsFake) {
  await page.route('/v1/client-events', route => {
    const request = route.request()
    return route.fulfill(accountsResponse(state, request.method(), '/v1/client-events', request.postDataJSON()))
  })
  await page.route('/v1/auth/**', route => {
    const request = route.request()
    return route.fulfill(accountsResponse(state, request.method(), new URL(request.url()).pathname))
  })
}

function json (status: number, body: unknown, headers: Record<string, string> = {}, contentType = 'application/json') {
  return { status, body: JSON.stringify(body), headers, contentType }
}

/** The response used by the route handler, including the same wire format in unit tests. */
export function accountsResponse (state: AccountsFake, method: string, path: string, body?: unknown) {
  const call = `${method} ${path}`
  state.seen.push(call)
  const legacy = AccountsFake.legacyRoutes.some(route => path === AUTH + route)
  const limit = state.limits[call]

  if (limit) {
    if (limit.remaining <= 0) {
      return errorResponse(legacy, 429, 'rate_limited', 'Too many requests', limit.retry_after_s)
    }
    limit.remaining--
  }

  switch (call) {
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
