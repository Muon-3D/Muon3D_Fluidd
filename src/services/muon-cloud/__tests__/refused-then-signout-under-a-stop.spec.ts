/**
 * @vitest-environment-options { "url": "https://abcdefghijklmnopqrst.muonlan.net/" }
 *
 * KAN-13825: a session refused while an emergency stop runs, then signed out by hand: once the stop ends nothing signs
 * in again, and the page is loaded once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

const stop = vi.hoisted(() => ({ running: true }))
vi.mock('@/services/control/stop-running', async original => ({
  ...await original<object>(),
  stopRunning: () => stop.running
}))
vi.mock('../iroh', () => ({ browserEndpoint: vi.fn(), forgetBrowserKey: vi.fn(), IrohPrinter: class {} }))
const signInAgain = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../centralLogin', async (actual) => ({ ...(await actual() as object), signInAgainOnPrinterOrigin: signInAgain }))

beforeEach(() => {
  vi.useFakeTimers()
  stop.running = true
  localStorage.clear()
  sessionStorage.clear()
  signInAgain.mockClear()
  vi.stubEnv('VUE_MUON_CLOUD_URL', 'https://control.muon3d.com')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('a refused session, then a sign-out by hand, under a stop', () => {
  it('signs in nowhere and loads the signed-out page once', async () => {
    vi.resetModules()
    const api = await import('../api')
    const state = await import('../state')
    const { signOutNow } = await import('@/services/account/sign-out')
    api.storeToken('a-token')
    state.cloudState.account = { id: 'a1', email: 'a@example.test', name: 'A' } as never
    state.setActiveCloudPrinter('p1')
    const assign = vi.fn()
    const here = window.location
    vi.stubGlobal('location', Object.assign(new URL(here.href), { assign }))

    // Refused with no reason given: ended by the one refused-session path.
    api.sessionRefused('a-token')
    await vi.advanceTimersByTimeAsync(0)
    expect(state.cloudState.account).toBeNull()

    const router = { push: vi.fn(async () => {}) }
    await signOutNow('browser', { router: router as never })
    expect(router.push).toHaveBeenCalledWith('/signed-out')
    expect(assign).not.toHaveBeenCalled()

    stop.running = false
    await vi.advanceTimersByTimeAsync(250)
    expect(signInAgain).not.toHaveBeenCalled()
    expect(assign.mock.calls).toEqual([['/signed-out']])
  })
})

describe('a refused session while the answer of a stop is on the page', () => {
  it('signs in again, which loads another page, only once that is gone', async () => {
    vi.resetModules()
    const api = await import('../api')
    const state = await import('../state')
    const { setStopAnswerSource } = await import('@/services/control/stop-running')
    let shown = true
    setStopAnswerSource(() => shown)
    stop.running = false
    api.storeToken('a-token')
    state.cloudState.account = { id: 'a1', email: 'a@example.test', name: 'A' } as never

    api.sessionRefused('a-token')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(state.cloudState.account).toBeNull()
    expect(signInAgain).not.toHaveBeenCalled()

    shown = false
    await vi.advanceTimersByTimeAsync(250)
    expect(signInAgain).toHaveBeenCalledOnce()
  })
})
