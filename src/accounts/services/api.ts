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
  body?: unknown
  bearer?: string
  signal?: AbortSignal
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
    Accept: 'application/json, application/problem+json'
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.headers) {
    // Extra headers add to the request; they never change the body's type or what the page accepts.
    for (const [name, value] of Object.entries(options.headers)) {
      if (!['content-type', 'accept'].includes(name.toLowerCase())) headers[name] = value
    }
  }
  if (options.bearer) {
    headers.Authorization = `Bearer ${options.bearer}`
  }

  let response: Response
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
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
