/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9701: Control never waits on silent sign-in at start-up (through accounts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkCentralSession, markAppMounted, SILENT_TRIP_GIVE_UP_MS } from '../centralLogin'
import { storedToken } from '../api'

const PENDING = 'muon.cloud.authorize'
const SILENT = 'muon.cloud.silent'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', 'true')
  window.history.replaceState(null, '', '/')
  // jsdom has no navigation: assign only logs "not implemented", which is the page not leaving.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.getElementById('muon-loader')?.remove()
})

// The mount gate is once per page load, so this test comes first and the others run after the mount.
describe('boot does not start the silent trip before the app has mounted', () => {
  it('holds the trip while the loading screen is up, then starts it after the mount', async () => {
    const loader = document.createElement('div')
    loader.id = 'muon-loader'
    document.body.append(loader)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const checking = checkCentralSession()
    await Promise.resolve()
    await new Promise(resolve => setImmediate(resolve))
    // Nothing prepared, nothing marked: the page is free to mount.
    expect(sessionStorage.getItem(PENDING)).toBeNull()
    expect(sessionStorage.getItem(SILENT)).toBeNull()
    markAppMounted()
    await vi.waitFor(() => expect(sessionStorage.getItem(PENDING)).not.toBeNull())
    expect(sessionStorage.getItem(SILENT)).toBe('1')
    await vi.advanceTimersByTimeAsync(SILENT_TRIP_GIVE_UP_MS)
    await checking
  })
})

describe('a trip the browser does not complete', () => {
  it('carries on signed out after 2 s, clears the pending trip and keeps the once-per-tab marker', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    let done = false
    const timeouts = vi.spyOn(window, 'setTimeout')
    const checking = checkCentralSession().then(() => { done = true })
    // Until the give-up timer is set. (vi.waitFor would advance the fake clock while it polls, which eats into the 2 s.)
    for (let i = 0; i < 200 && !timeouts.mock.calls.some(call => call[1] === SILENT_TRIP_GIVE_UP_MS); i++) await new Promise(resolve => setImmediate(resolve))
    expect(timeouts.mock.calls.some(call => call[1] === SILENT_TRIP_GIVE_UP_MS)).toBe(true)
    expect(sessionStorage.getItem(PENDING)).not.toBeNull()
    await vi.advanceTimersByTimeAsync(SILENT_TRIP_GIVE_UP_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await checking
    expect(done).toBe(true)
    expect(SILENT_TRIP_GIVE_UP_MS).toBe(2000)
    expect(sessionStorage.getItem(PENDING)).toBeNull()
    expect(sessionStorage.getItem(SILENT)).toBe('1')
    expect(storedToken()).toBeNull()
  })

  it('does not start a second trip in the same tab, even though the first was never completed', async () => {
    sessionStorage.setItem(SILENT, '1')
    await checkCentralSession()
    expect(sessionStorage.getItem(PENDING)).toBeNull()
  })
})
