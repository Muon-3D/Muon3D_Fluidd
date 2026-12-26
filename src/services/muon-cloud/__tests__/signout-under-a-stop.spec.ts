/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-13825: signing out takes the session away at once, also while an emergency stop runs. Only closing the connections
 * and leaving the page wait for the stop.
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
vi.mock('../iroh', () => ({ browserEndpoint: vi.fn(), forgetBrowserKey: vi.fn(), managedEndpointFactory: vi.fn(), IrohPrinter: class {} }))
const close = vi.hoisted(() => vi.fn())
vi.mock('@/services/managed-transport', async original => ({
  ...await original<object>(),
  createPrinterTransportForSelection: vi.fn(async () => ({ fetch: vi.fn(), openWebSocket: vi.fn(), close }))
}))
const signOutCentral = vi.hoisted(() => vi.fn())
vi.mock('../centralLogin', async (actual) => ({ ...(await actual() as object), signOutCentral }))

beforeEach(() => {
  vi.useFakeTimers()
  stop.running = true
  localStorage.clear()
  sessionStorage.clear()
  signOutCentral.mockClear()
  close.mockClear()
  vi.stubEnv('VUE_MUON_CLOUD_URL', 'https://control.muon3d.com')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('signing out while an emergency stop is running', () => {
  it('clears the session at once; the connection stays and the page is left only after the stop', async () => {
    vi.resetModules()
    const api = await import('../api')
    const state = await import('../state')
    api.storeToken('a-token')
    state.cloudState.account = { id: 'a1', email: 'a@example.test', name: 'A' } as never
    state.setActiveCloudPrinter('p1')
    const shared = await state.cloudPrinterConnection('p1')
    const page = await state.borrowCloudPrinter('p1')
    const held = state.heldConnection('p1')
    expect(held).not.toBeNull()

    await expect(state.signOut()).resolves.toBe(true)

    expect(localStorage.getItem(api.TOKEN_KEY)).toBeNull()
    expect(state.cloudState.account).toBeNull()
    expect(state.cloudState.printers).toEqual([])
    // Only a stop goes over the page's connection from here on.
    await expect(page.fetch('/server/files/list')).rejects.toThrow("You're signed out.")
    await page.fetch('/printer/emergency_stop', { method: 'POST' })
    expect(shared.fetch).toHaveBeenCalledOnce()
    // What the stop holds is still there for its next try.
    expect(state.heldConnection('p1')).toBe(held)
    await vi.advanceTimersByTimeAsync(90_000)
    expect(close).not.toHaveBeenCalled()
    expect(signOutCentral).not.toHaveBeenCalled()
    expect(state.cloudState.activePrinterId).toBe('p1')

    stop.running = false
    await vi.advanceTimersByTimeAsync(250)
    expect(close).toHaveBeenCalledOnce()
    expect(signOutCentral).toHaveBeenCalledOnce()
    expect(state.heldConnection('p1')).toBeNull()
    expect(state.cloudState.activePrinterId).toBeNull()
  })

  it('shows a Muon3D printer\'s page signed out at once; the console logout load follows the stop', async () => {
    vi.resetModules()
    const api = await import('../api')
    const state = await import('../state')
    const { signOutNow } = await import('@/services/account/sign-out')
    api.storeToken('a-token')
    state.cloudState.account = { id: 'a1', email: 'a@example.test', name: 'A' } as never
    state.setActiveCloudPrinter('p1')

    const router = { push: vi.fn(async () => {}) }
    await signOutNow('browser', { router: router as never })
    expect(router.push).toHaveBeenCalledWith('/signed-out')
    expect(signOutCentral).not.toHaveBeenCalled()

    stop.running = false
    await vi.advanceTimersByTimeAsync(250)
    expect(signOutCentral).toHaveBeenCalledOnce()
  })
})
