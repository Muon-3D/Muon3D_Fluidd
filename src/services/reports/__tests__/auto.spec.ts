import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { answerCrashPrompt, crashEvent, crashPrompt, reportAuto, resetAuto } from '../auto'
import { AUTO_REPORTS_KEY } from '../privacy'

vi.mock('@/services/flags', () => ({ cloudFeatureEnabled: () => true }))
vi.mock('../prefault', () => ({ faultFromCrash: vi.fn() }))
vi.mock('@/services/account/client', () => ({ accountRequest: vi.fn(() => Promise.resolve({})) }))

const boom = (n: number) => Object.assign(new Error(`thing ${'a'.repeat(n)} broke`), { stack: 'Error\n    at f (http://localhost/src/a.ts:1:1)' })

describe('automatic reports', () => {
  let beacon: ReturnType<typeof vi.fn>

  beforeEach(() => {
    resetAuto()
    localStorage.clear()
    localStorage.setItem('muon.cloud.url', 'https://console.test')
    vi.stubEnv('VITE_CONTROL_CHANNEL', '')
    beacon = vi.fn<unknown[], unknown>(() => true)
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
  })
  afterEach(() => { vi.unstubAllEnvs() })

  it('sends exactly the crash fields when on', async () => {
    localStorage.setItem(AUTO_REPORTS_KEY, 'on')
    expect(reportAuto('App', boom(1))).toBe(true)
    const [url, blob] = beacon.mock.calls[0] as [string, Blob]
    expect(url).toBe('https://console.test/v1/reports')
    const body = JSON.parse(await new Promise<string>(resolve => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(blob) }))
    expect(Object.keys(body).sort()).toEqual(['channel', 'kind', 'platform', 'signature', 'surface', 'version'])
    expect(body).toMatchObject({ kind: 'crash', surface: 'control', channel: 'stable' })
  })

  it('sends once per signature and at most five per page load', () => {
    localStorage.setItem(AUTO_REPORTS_KEY, 'on')
    expect(reportAuto('App', boom(1))).toBe(true)
    expect(reportAuto('App', boom(1))).toBe(false)
    for (let i = 0; i < 10; i++) reportAuto(`Area${i}`, boom(1))
    expect(beacon).toHaveBeenCalledTimes(5)
  })

  it('off: sends nothing and asks once per signature', () => {
    expect(reportAuto('App', boom(1))).toBe(false)
    expect(reportAuto('App', boom(1))).toBe(false)
    expect(beacon).not.toHaveBeenCalled()
    expect(crashPrompt.queue).toHaveLength(1)
  })

  it('prompt: Not now sends nothing, Send posts that one event', () => {
    reportAuto('A', boom(1))
    reportAuto('B', boom(1))
    answerCrashPrompt(false)
    expect(beacon).not.toHaveBeenCalled()
    expect(crashPrompt.queue).toHaveLength(1)
    answerCrashPrompt(true)
    expect(beacon).toHaveBeenCalledTimes(1)
    expect(crashPrompt.queue).toHaveLength(0)
  })

  it('crashEvent keeps to the console limits', () => {
    const e = crashEvent('App', boom(1))
    expect(e.platform.length).toBeLessThanOrEqual(64)
    expect(e.signature.length).toBeLessThanOrEqual(256)
  })
})
