import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { answerCrashPrompt, crashEvent, crashPrompt, reportAuto, resetAuto } from '../auto'
import { faultFromCrash } from '../prefault'
import { AUTO_REPORTS_KEY } from '../privacy'

vi.mock('@/services/flags', () => ({ cloudFeatureEnabled: () => true }))
vi.mock('../prefault', () => ({ faultFromCrash: vi.fn() }))
vi.mock('@/services/account/client', () => ({ accountRequest: vi.fn(() => Promise.resolve({})) }))

const boom = (n: number) => Object.assign(new Error(`thing ${'a'.repeat(n)} broke`), { stack: 'Error\n    at f (http://localhost/src/a.ts:1:1)' })

describe('automatic reports', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    resetAuto()
    localStorage.clear()
    localStorage.setItem('muon.cloud.url', 'https://console.test')
    vi.stubEnv('VITE_CONTROL_CHANNEL', '')
    fetchMock = vi.fn<unknown[], unknown>(() => Promise.resolve(new Response(null, { status: 202 })))
    vi.stubGlobal('fetch', fetchMock)
    const beacon = vi.fn(() => true)
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('sends exactly the crash fields when on', () => {
    localStorage.setItem(AUTO_REPORTS_KEY, 'on')
    expect(reportAuto('App', boom(1))).toBe(true)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://console.test/v1/reports')
    expect(navigator.sendBeacon).not.toHaveBeenCalled()
    const body = JSON.parse(String(init.body))
    expect(Object.keys(body).sort()).toEqual(['channel', 'kind', 'platform', 'signature', 'surface', 'version'])
    expect(body).toMatchObject({ kind: 'crash', surface: 'control', channel: 'stable' })
  })

  it('sends once per signature and at most five per page load', () => {
    localStorage.setItem(AUTO_REPORTS_KEY, 'on')
    expect(reportAuto('App', boom(1))).toBe(true)
    expect(reportAuto('App', boom(1))).toBe(false)
    for (let i = 0; i < 10; i++) reportAuto(`Area${i}`, boom(1))
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it('off: sends nothing and asks once per signature', () => {
    expect(reportAuto('App', boom(1))).toBe(false)
    expect(reportAuto('App', boom(1))).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(crashPrompt.queue).toHaveLength(1)
  })

  it('prompt: Not now sends nothing, Send posts that one event', () => {
    reportAuto('A', boom(1))
    reportAuto('B', boom(1))
    answerCrashPrompt(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(crashPrompt.queue).toHaveLength(1)
    answerCrashPrompt(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(crashPrompt.queue).toHaveLength(0)
  })

  it('posts with fetch, keepalive and no credentials, never sendBeacon', () => {
    localStorage.setItem(AUTO_REPORTS_KEY, 'on')
    reportAuto('App', boom(1))
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.credentials).toBe('omit')
    expect(init.keepalive).toBe(true)
    expect(navigator.sendBeacon).not.toHaveBeenCalled()
  })

  it('freezes the pre-fault buffer only for a new signature under the cap', () => {
    const freeze = vi.mocked(faultFromCrash)
    freeze.mockClear()
    reportAuto('App', boom(1))
    reportAuto('App', boom(1))
    expect(freeze).toHaveBeenCalledTimes(1)
    for (let i = 0; i < 10; i++) reportAuto(`Area${i}`, boom(1))
    expect(freeze).toHaveBeenCalledTimes(5)
  })

  it('crashEvent keeps to the console limits', () => {
    const e = crashEvent('App', boom(1))
    expect(e.platform.length).toBeLessThanOrEqual(64)
    expect(e.signature.length).toBeLessThanOrEqual(256)
  })
})
