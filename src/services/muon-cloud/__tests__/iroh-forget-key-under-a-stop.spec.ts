/** KAN-13825: a key forgotten while an emergency stop runs. Its endpoint serves the stop alone, then is closed. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserEndpoint, forgetBrowserKey, postOnce } from '../iroh'

const stop = vi.hoisted(() => ({ running: true }))
vi.mock('@/services/control/stop-running', async original => ({
  ...await original<object>(),
  stopRunning: () => stop.running
}))
const binding = vi.hoisted(() => ({ init: vi.fn(), create: vi.fn() }))
vi.mock('../vendor/muon-link-web/2c5e3b1/muon_link_web.js', () => ({ default: binding.init, MuonEndpoint: { create: binding.create } }))

const RELAY = 'https://relay.example.test'
const endpoint = () => {
  const answer = { status: 200, headers: [], body: new TextEncoder().encode('{}') }
  const printer = { fetch: vi.fn(async () => answer), close: vi.fn() }
  return { endpointId: () => 'browser', secretKey: () => new Uint8Array(32).fill(7), connect: vi.fn(async () => printer), close: vi.fn(async () => {}) }
}

afterEach(() => { vi.useRealTimers() })

describe('forgetting the browser key while a stop runs', () => {
  it('a stop still dials on the old endpoint; anything else gets a new one, which stays open', async () => {
    const old = endpoint()
    const fresh = endpoint()
    binding.create.mockResolvedValueOnce(old).mockResolvedValueOnce(fresh)
    await browserEndpoint(RELAY)
    vi.useFakeTimers()

    forgetBrowserKey()
    await postOnce(RELAY, 'hazel', 'cloud', '/printer/emergency_stop', new AbortController().signal)
    expect(old.connect).toHaveBeenCalledOnce()
    await expect(browserEndpoint(RELAY)).resolves.toBe(fresh)
    expect(old.close).not.toHaveBeenCalled()

    stop.running = false
    await vi.advanceTimersByTimeAsync(250)
    expect(old.close).toHaveBeenCalledOnce()
    expect(fresh.close).not.toHaveBeenCalled()
  })
})
