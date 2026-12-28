export interface ApiProblemInit {
  status: number
  code: string
  title: string
  detail: string
  request_id: string | null
  ext: Record<string, unknown>
  retryAfterS: number | null
}

export class ApiProblem extends Error {
  readonly status: number
  readonly code: string
  readonly title: string
  readonly detail: string
  readonly request_id: string | null
  readonly ext: Record<string, unknown>
  readonly retryAfterS: number | null

  constructor (init: ApiProblemInit) {
    super(init.detail || init.title || init.code)
    this.name = 'ApiProblem'
    this.status = init.status
    this.code = init.code
    this.title = init.title
    this.detail = init.detail
    this.request_id = init.request_id
    this.ext = init.ext
    this.retryAfterS = init.retryAfterS
    Object.setPrototypeOf(this, ApiProblem.prototype)
  }
}

export class ApiOffline extends Error {
  constructor (message = 'You are offline.') {
    super(message)
    this.name = 'ApiOffline'
    Object.setPrototypeOf(this, ApiOffline.prototype)
  }
}

export interface ApiFetchOptions {
  method?: string
  cache?: RequestCache
  body?: unknown
  bearer?: string
  signal?: AbortSignal
  responseType?: 'zip'
  /** Extra request headers, for example Muon-Poll-Proof. Never Authorization or Content-Type. */
  headers?: Record<string, string>
}

const PROBLEM_CORE_KEYS = new Set(['type', 'title', 'status', 'code', 'detail', 'request_id'])
const LEGACY_CORE_KEYS = new Set(['error', 'request_id'])

function isPlainRecord (value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseFiniteNumber (value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function extractExt (
  record: Record<string, unknown>,
  excludedKeys: Set<string>
): Record<string, unknown> {
  const ext: Record<string, unknown> = {}
  for (const key of Object.keys(record)) {
    if (!excludedKeys.has(key)) {
      ext[key] = record[key]
    }
  }
  return ext
}

export async function apiFetch<T = unknown> (
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiOffline()
  }

  const headers: Record<string, string> = {
    Accept: options.responseType === 'zip' ? 'application/zip, application/problem+json' : 'application/json, application/problem+json'
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.headers) Object.assign(headers, options.headers)
  if (options.bearer) {
    headers.Authorization = `Bearer ${options.bearer}`
  }

  let response: Response
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      cache: options.cache,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal
    })
  } catch (err) {
    if (err instanceof TypeError) {
      throw new ApiOffline(err.message)
    }
    throw err
  }

  if (response.ok && options.responseType === 'zip') {
    if (response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/zip') {
      throw new Error('Expected a ZIP export')
    }
    return await response.blob() as T
  }

  const text = await response.text()

  if (response.ok) {
    if (response.status === 204 || text === '') {
      return undefined as T
    }
    return JSON.parse(text) as T
  }

  let parsed: Record<string, unknown> | null = null
  if (text !== '') {
    try {
      const candidate: unknown = JSON.parse(text)
      if (isPlainRecord(candidate)) {
        parsed = candidate
      }
    } catch {
      parsed = null
    }
  }

  const contentType = (response.headers.get('Content-Type') ?? '').toLowerCase()
  const headerRequestId = response.headers.get('X-Request-Id')
  const retryAfterHeader = response.headers.get('Retry-After')

  if (contentType.includes('application/problem+json') && parsed) {
    const code = typeof parsed.code === 'string' ? parsed.code : `http_${response.status}`
    const title = typeof parsed.title === 'string' ? parsed.title : response.statusText
    const detail = typeof parsed.detail === 'string' ? parsed.detail : ''
    const requestId = typeof parsed.request_id === 'string' ? parsed.request_id : headerRequestId
    const ext = extractExt(parsed, PROBLEM_CORE_KEYS)
    const retryAfterS = parseFiniteNumber(ext.retry_after_s) ?? parseFiniteNumber(retryAfterHeader)

    throw new ApiProblem({
      status: response.status,
      code,
      title,
      detail,
      request_id: requestId,
      ext,
      retryAfterS
    })
  }

  const code = `http_${response.status}`
  const title = response.statusText || code
  const detail = parsed && typeof parsed.error === 'string' ? parsed.error : ''
  const requestId = parsed && typeof parsed.request_id === 'string' ? parsed.request_id : headerRequestId
  const ext = parsed ? extractExt(parsed, LEGACY_CORE_KEYS) : {}
  const retryAfterS = parseFiniteNumber(ext.retry_after_s) ?? parseFiniteNumber(retryAfterHeader)

  throw new ApiProblem({
    status: response.status,
    code,
    title,
    detail,
    request_id: requestId,
    ext,
    retryAfterS
  })
}

// KAN-9877: what the lazy OAuth code and its callers share. Kept here, in the module the account and sign-in routes already
// share, so it does not become a chunk of its own: a new shared chunk adds a preload entry to every route in the first-paint bundle.
export const CALLBACK_PATH = '/auth/callback'

/** The callback page is up: no referrer for anything it sends, until it is done. */
export function holdCallbackReferrer () {
  if (!document.getElementById('cbref')) document.head.insertAdjacentHTML('beforeend', '<meta name=referrer content=no-referrer id=cbref>')
}

/** The callback page is done: referrers go back to normal for the rest of the site. */
export function dropCallbackReferrer () {
  document.getElementById('cbref')?.remove()
}

/** What the lazy OAuth code and its callers share; kept out of `oauth-lite.ts`, which loads with the first paint. */
export const ACCOUNTS_CLIENT_ID = 'accounts'
export const TRIP_KEY = 'muon.accounts.signin-trip'

export function session (): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Whether to go to the sign-in page now. Not twice within a minute in one tab: a console that signs a person in and
 * still refuses their token is an error to show, not a loop to run.
 */
export function mayTripToSignIn (now: number = Date.now()): boolean {
  const store = session()
  const last = Number(store?.getItem(TRIP_KEY) ?? 0)
  if (last && now - last < 60000) return false
  store?.setItem(TRIP_KEY, String(now))
  return true
}

/** Where the tokens are kept on an origin that does not persist them (plain http off loopback): this page load only. */
export const memory = new Map<string, string>()
export const TOKEN_KEY = 'muon.accounts.token'
export const REFRESH_KEY = 'muon.accounts.refresh'
const CLEARED_KEY = 'muon.accounts.cleared'
let generation = 0
/**
 * Changes with every clear, in this tab (a counter) and in any other (a mark in storage), so a refresh or a silent
 * sign-in that began before one knows it must not store its answer.
 */
export function clearGeneration (): string {
  try {
    return `${generation}:${window.localStorage.getItem(CLEARED_KEY) ?? ''}`
  } catch {
    return String(generation)
  }
}

/**
 * Drops both account tokens now, synchronously, with no dynamic import: a sign-in start must not depend on the lazy OAuth
 * chunk loading (a tab left open across a deploy has a stale chunk name). Used by the sign-in and sign-up pages and by
 * `startProvider`, so a second person never inherits the first person's token.
 */
export function clearTokensNow () {
  generation++
  memory.delete(TOKEN_KEY)
  memory.delete(REFRESH_KEY)
  try {
    window.localStorage.removeItem(TOKEN_KEY)
    window.localStorage.removeItem(REFRESH_KEY)
    window.localStorage.setItem(CLEARED_KEY, `${Date.now()}.${Math.random()}`)
  } catch { /* no storage */ }
}
