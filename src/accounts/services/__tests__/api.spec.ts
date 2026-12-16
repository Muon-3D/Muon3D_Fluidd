import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiOffline, ApiProblem, apiFetch } from '@/accounts/services/api'

function jsonResponse (
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers
    }
  })
}

describe('accounts apiFetch', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('keeps ZIP bytes intact and rejects a successful HTML fallback', async () => {
    const bytes = new Uint8Array([80, 75, 3, 4, 255, 0])
    fetchMock.mockResolvedValueOnce(new Response(bytes, { headers: { 'Content-Type': 'application/zip' } }))
    const options = { method: 'POST', responseType: 'zip' } as const
    const file = await apiFetch<Blob>('/v1/me/exports/id/download', options)
    const contents = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = () => reject(reader.error)
      reader.readAsArrayBuffer(file)
    })
    expect(new Uint8Array(contents)).toEqual(bytes)
    fetchMock.mockResolvedValueOnce(new Response('<html/>', { headers: { 'Content-Type': 'text/html' } }))
    await expect(apiFetch('/v1/me/exports/id/download', options)).rejects.toThrow('Expected a ZIP export')
  })

  it('problem+json becomes ApiProblem with ext and retryAfterS', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({
        type: 'https://muon3d.com/errors/rate_limited',
        title: 'Too many requests',
        status: 429,
        code: 'rate_limited',
        detail: 'Slow down.',
        request_id: 'req_123',
        retry_after_s: 42
      }), {
        status: 429,
        headers: {
          'Content-Type': 'application/problem+json'
        }
      })
    )

    let caught: unknown
    try {
      await apiFetch('/v1/auth/magic-link', { method: 'POST', body: { email: 'a@example.com' } })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(ApiProblem)
    const problem = caught as ApiProblem
    expect(problem.status).toBe(429)
    expect(problem.code).toBe('rate_limited')
    expect(problem.title).toBe('Too many requests')
    expect(problem.detail).toBe('Slow down.')
    expect(problem.request_id).toBe('req_123')
    expect(problem.ext.retry_after_s).toBe(42)
    expect(problem.retryAfterS).toBe(42)
  })

  it('legacy 429 reads the Retry-After header', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(429, { error: 'Too many attempts.' }, { 'Retry-After': '30' })
    )

    let caught: unknown
    try {
      await apiFetch('/v1/auth/sign-in', { method: 'POST', body: {} })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(ApiProblem)
    const problem = caught as ApiProblem
    expect(problem.status).toBe(429)
    expect(problem.code).toBe('http_429')
    expect(problem.detail).toBe('Too many attempts.')
    expect(problem.retryAfterS).toBe(30)
  })

  it('legacy error body becomes http_<status> with flags in ext', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(401, {
        error: 'Two-step required.',
        mfa_required: true,
        mfa_token: 'x'
      })
    )

    let caught: unknown
    try {
      await apiFetch('/v1/auth/sign-in', { method: 'POST', body: {} })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(ApiProblem)
    const problem = caught as ApiProblem
    expect(problem.status).toBe(401)
    expect(problem.code).toBe('http_401')
    expect(problem.detail).toBe('Two-step required.')
    expect(problem.ext.mfa_required).toBe(true)
    expect(problem.ext.mfa_token).toBe('x')
    expect(problem.retryAfterS).toBeNull()
  })

  it('request_id falls back to the X-Request-Id header', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({
        code: 'bad_request',
        title: 'Bad request',
        detail: 'Invalid email.'
      }), {
        status: 400,
        headers: {
          'Content-Type': 'application/problem+json',
          'X-Request-Id': 'hdr_req_42'
        }
      })
    )

    let caught: unknown
    try {
      await apiFetch('/v1/auth/sign-up', { method: 'POST', body: {} })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(ApiProblem)
    expect((caught as ApiProblem).request_id).toBe('hdr_req_42')
  })

  it('TypeError becomes ApiOffline', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(apiFetch('/v1/auth/providers')).rejects.toBeInstanceOf(ApiOffline)
  })

  it('offline before request becomes ApiOffline', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false
    })

    await expect(apiFetch('/v1/auth/providers')).rejects.toBeInstanceOf(ApiOffline)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('non-problem 500 becomes http_500', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('Internal Server Error', {
        status: 500,
        headers: {
          'Content-Type': 'text/plain',
          'X-Request-Id': 'req_500'
        }
      })
    )

    let caught: unknown
    try {
      await apiFetch('/v1/me', { bearer: 'tok' })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(ApiProblem)
    const problem = caught as ApiProblem
    expect(problem.status).toBe(500)
    expect(problem.code).toBe('http_500')
    expect(problem.request_id).toBe('req_500')
    expect(problem.retryAfterS).toBeNull()
  })
})
