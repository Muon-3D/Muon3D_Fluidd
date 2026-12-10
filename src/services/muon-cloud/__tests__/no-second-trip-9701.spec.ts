/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9701: a return with ?error=login_required shows signed out and never starts a second automatic trip.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { prepareAuthorize, startCentralSignIn } from '../centralLogin'
import { cloudState, initCloud } from '../state'

vi.mock('../iroh', () => ({ browserEndpoint: vi.fn(), forgetBrowserKey: vi.fn(), IrohPrinter: class {} }))
vi.mock('../centralLogin', async (original) => ({ ...(await original<typeof import('../centralLogin')>()), startCentralSignIn: vi.fn(async () => {}) }))

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubEnv('VITE_CONTROL_ACCOUNTS_SIGNIN', 'true')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

it('login_required after the silent trip: signed out, no second trip, ready', async () => {
  const state = new URL(await prepareAuthorize({ silent: true })).searchParams.get('state')!
  window.history.replaceState(null, '', `/?error=login_required&state=${state}&iss=${encodeURIComponent('https://accounts.muon3d.com')}`)
  await initCloud()
  expect(startCentralSignIn).not.toHaveBeenCalled()
  expect(cloudState.ready).toBe(true)
  expect(cloudState.account).toBeNull()
  expect(window.location.search).toBe('')
})
