import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { accountsApi } from '../account-api'
import { startVitals } from '../vitals'

let stored = false
let sent: string[]

beforeEach(() => {
  localStorage.setItem('muon.accounts.token', 'account-token')
  vi.stubEnv('VITE_RELEASE', '1.0.0')
  vi.stubGlobal('navigator', { sendBeacon: undefined })
  sent = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    sent.push(url)
    if (init?.method === 'PUT') stored = JSON.parse(String(init.body)).auto_reports
    return new Response(JSON.stringify({ auto_reports: stored }))
  }))
})

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function leavePage () {
  startVitals(() => '/account')
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
const reports = () => sent.filter(url => url === '/v1/client-events').length

it('the Privacy switch stops and restarts the page\'s own reports', async () => {
  await accountsApi.setPreferences({ auto_reports: false })
  leavePage()
  expect(reports()).toBe(0)
  await accountsApi.setPreferences({ auto_reports: true })
  leavePage()
  expect(reports()).toBe(1)
})

it('a choice made on another device counts here once the account has loaded', async () => {
  stored = false
  await accountsApi.preferences()
  leavePage()
  expect(reports()).toBe(0)
})
