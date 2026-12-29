import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { accountsApi } from '../account-api'
import { startAccountView } from '../shown-account'
import { startVitals } from '../vitals'

let stored = false
let sent: string[]

let view: ReturnType<typeof startAccountView>
beforeEach(async () => {
  view = startAccountView()
  localStorage.setItem('muon.accounts.token', 'account-token')
  vi.stubEnv('VITE_RELEASE', '1.0.0')
  vi.stubGlobal('navigator', { sendBeacon: undefined })
  sent = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/v1/me') return Response.json({ account: { id: 'test-account' } })
    sent.push(url)
    if (init?.method === 'PUT') stored = JSON.parse(String(init.body)).auto_reports
    return new Response(JSON.stringify({ auto_reports: stored }))
  }))
  await accountsApi.me()
})

afterEach(() => {
  view.close()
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

it('a slow answer from before the switch does not turn the reports on again', async () => {
  let late: (response: Response) => void = () => {}
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (url === '/v1/me') return Response.json({ account: { id: 'test-account' } })
    sent.push(url)
    return init?.method === 'PUT'
      ? Promise.resolve(new Response(JSON.stringify({ auto_reports: false })))
      : new Promise<Response>(resolve => { late = resolve })
  }))
  const slow = accountsApi.preferences()
  await new Promise(resolve => setTimeout(resolve, 20))
  await accountsApi.setPreferences({ auto_reports: false })
  late(new Response(JSON.stringify({ auto_reports: true })))
  await slow
  leavePage()
  expect(reports()).toBe(0)
})
