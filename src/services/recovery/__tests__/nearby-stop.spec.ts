import { afterEach, describe, expect, it, vi } from 'vitest'
import { nearbyStopOffered, sendNearbyStop } from '../nearby-stop'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'

const LAN = 'http://newt.local/'

function answer (status: number, body?: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => { if (body === undefined) throw new SyntaxError('no body'); return body }
  })
}

afterEach(() => { vi.unstubAllGlobals() })

describe('KAN-12442 the nearby stop is offered only on the printer\'s own word', () => {
  it('asks the printer\'s anonymous session status, with no credentials', async () => {
    const fetchMock = answer(200, { gate: 1, nearby_estop: true })
    vi.stubGlobal('fetch', fetchMock)
    expect(await nearbyStopOffered(LAN)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://newt.local/muon/session')
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('omit')
    expect(init.headers).toBeUndefined()
  })

  it.each([
    ['says false', 200, { nearby_estop: false }],
    ['has no field (an older printer)', 200, { gate: 1 }],
    ['says the string "true"', 200, { nearby_estop: 'true' }],
    ['says 1', 200, { nearby_estop: 1 }],
    ['is not JSON', 200, undefined],
    ['is null', 200, null],
    ['is a 401', 401, { nearby_estop: true }],
    ['is a 403', 403, { nearby_estop: true }],
    ['is a 500', 500, { nearby_estop: true }]
  ])('is not offered when the answer %s', async (_name, status, body) => {
    vi.stubGlobal('fetch', answer(status, body))
    expect(await nearbyStopOffered(LAN)).toBe(false)
  })

  it('is not offered on a network error or a timeout', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect(await nearbyStopOffered(LAN)).toBe(false)

    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })))
      const pending = nearbyStopOffered(LAN)
      await vi.advanceTimersByTimeAsync(5000)
      expect(await pending).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('never asks about a cloud printer or an empty address', async () => {
    const fetchMock = answer(200, { nearby_estop: true })
    vi.stubGlobal('fetch', fetchMock)
    expect(await nearbyStopOffered(MANAGED_API_URL)).toBe(false)
    expect(await nearbyStopOffered('')).toBe(false)
    expect(await sendNearbyStop(MANAGED_API_URL)).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends exactly POST /printer/emergency_stop with no sign-in, and reports whether it was taken', async () => {
    const fetchMock = answer(200, {})
    vi.stubGlobal('fetch', fetchMock)
    expect(await sendNearbyStop(LAN)).toBe(true)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://newt.local/printer/emergency_stop')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('omit')
    expect(init.body).toBeUndefined()

    vi.stubGlobal('fetch', answer(403, {}))
    expect(await sendNearbyStop(LAN)).toBe(false)
    vi.stubGlobal('fetch', answer(429, {}))
    expect(await sendNearbyStop(LAN)).toBe(false)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect(await sendNearbyStop(LAN)).toBe(false)
  })
})
