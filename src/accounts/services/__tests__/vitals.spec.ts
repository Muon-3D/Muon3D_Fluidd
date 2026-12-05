import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startVitals } from '../vitals'

const release = '1.31.0-rc.7-1e58ab8'
const payload = {
  surface: 'accounts',
  version: release,
  route_template: '/legal/:doc',
  lcp_ms: null,
  inp_ms: null,
  cls: null,
  errors: 0
}

const sendBeacon = vi.fn<[string, Blob], boolean>(() => true)
const fetchMock = vi.fn()

function changeVisibility (state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

function readBeacon (blob: Blob): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(JSON.parse(String(reader.result)))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

describe('accounts vitals', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_RELEASE', release)
    vi.stubGlobal('fetch', fetchMock.mockResolvedValue(undefined))
    vi.stubGlobal('PerformanceObserver', undefined)
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: sendBeacon })
  })

  afterEach(() => {
    delete (navigator as Partial<Navigator>).sendBeacon
    vi.restoreAllMocks()
    localStorage.clear()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('one beacon per load with only allowed keys', async () => {
    startVitals(() => '/legal/:doc')
    changeVisibility('visible')
    expect(sendBeacon).not.toHaveBeenCalled()

    changeVisibility('hidden')
    changeVisibility('visible')
    changeVisibility('hidden')

    expect(sendBeacon).toHaveBeenCalledTimes(1)
    expect(sendBeacon).toHaveBeenCalledWith('/v1/client-events', expect.any(Blob))
    const blob = sendBeacon.mock.calls[0][1]
    expect(blob.type).toBe('application/json')
    expect(await readBeacon(blob)).toEqual(payload)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('falls back to fetch keepalive', () => {
    delete (navigator as Partial<Navigator>).sendBeacon
    localStorage.setItem('muon3d.reports', 'on')
    startVitals(() => '/legal/:doc')
    changeVisibility('hidden')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/v1/client-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    })
  })

  it('sends nothing when reports are off', () => {
    startVitals(() => '/legal/:doc')
    localStorage.setItem('muon3d.reports', 'off')
    changeVisibility('hidden')

    expect(sendBeacon).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('storage that throws still sends', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Storage is unavailable', 'SecurityError')
    })
    startVitals(() => '/legal/:doc')
    changeVisibility('hidden')

    expect(sendBeacon).toHaveBeenCalledTimes(1)
  })

  it.each(['', 'a'.repeat(41), '1.0.0 suffix', '1.0.0\n'])('skips invalid release %j', version => {
    vi.stubEnv('VITE_RELEASE', version)
    startVitals(() => '/legal/:doc')
    changeVisibility('hidden')

    expect(sendBeacon).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('falls back when the browser cannot queue the beacon', () => {
    sendBeacon.mockReturnValueOnce(false)
    startVitals(() => '/legal/:doc')
    changeVisibility('hidden')

    expect(sendBeacon).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reads buffered vitals and counts errors without including their content', async () => {
    const entries: Record<string, object[]> = {
      'largest-contentful-paint': [{ startTime: 100 }, { startTime: 820.4 }],
      'layout-shift': [
        { startTime: 100, value: 0.125, hadRecentInput: false },
        { startTime: 200, value: 0.125, hadRecentInput: false },
        { startTime: 500, value: 0.5, hadRecentInput: true },
        { startTime: 1200, value: 0.125, hadRecentInput: false }
      ],
      event: [
        { duration: 400, interactionId: 0 },
        { duration: 24, interactionId: 2 },
        { duration: 40, interactionId: 3 }
      ]
    }
    class Observer {
      static supportedEntryTypes = Object.keys(entries)
      private records: object[] = []

      observe ({ type }: { type: string }) {
        this.records = entries[type]
      }

      takeRecords () {
        return this.records
      }

      disconnect = vi.fn()
    }
    vi.stubGlobal('PerformanceObserver', Observer)
    startVitals(() => '/legal/:doc')
    window.dispatchEvent(new ErrorEvent('error', { message: 'private error message' }))
    window.dispatchEvent(new Event('unhandledrejection'))
    changeVisibility('hidden')

    expect(sendBeacon).toHaveBeenCalledTimes(1)
    expect(await readBeacon(sendBeacon.mock.calls[0][1])).toEqual({
      ...payload,
      lcp_ms: 820,
      inp_ms: 40,
      cls: 0.25,
      errors: 2
    })
  })
})
