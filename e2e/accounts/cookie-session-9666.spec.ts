/**
 * KAN-9666: on a console origin that has the BFF turned on, Control signs in with a cookie and keeps no token.
 * Runs against the accounts-flag vite of playwright.accounts.config.ts, whose own origin counts as a console origin;
 * the console and accounts issuer are fakes served by the test. The console's contract is muon-link-cloud
 * docs/control-bff.md.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { ACCOUNTS_HEADERS } from '../fakes/accounts'

const PORT = Number(process.env.E2E_ACCOUNTS_PORT || 8092)
const ORIGIN = `http://localhost:${PORT}`
const ISS = `${ORIGIN}/accounts`

test.beforeEach(async ({ page, account }) => {
  await serveConsoleHere(page, account, ORIGIN)
})

const storage = (page: Page) => page.evaluate(() => ({
  access: localStorage.getItem('muon.cloud.token'),
  refresh: localStorage.getItem('muon.cloud.refresh'),
  everything: JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
}))

test('with the BFF on, sign-in goes to /bff/session and no token is ever stored', async ({ page, open, account }) => {
  const sessions: Array<{ body: Record<string, string>, csrf: string | undefined }> = []
  const tokenCalls: string[] = []
  let signedIn = false
  const consoleHeaders: Array<Record<string, string>> = []

  await page.route(`${ORIGIN}/bff/capabilities`, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cookie_session: true, version: 1 }) }))
  await page.route(`${ORIGIN}/bff/session`, route => {
    sessions.push({ body: route.request().postDataJSON(), csrf: route.request().headers()['x-muon-csrf'] })
    signedIn = true
    const now = Math.floor(Date.now() / 1000)
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ account: account.account, expires_at: now + 86_400, idle_expires_at: now + 3600 }) })
  })
  // No cookie session until /bff/session made it: the console answers 401 to a bare /v1/me, as the real one does.
  await page.route(`${ORIGIN}/v1/me`, route => (signedIn
    ? route.fallback()
    : route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'sign in' }) })))
  await page.route(`${ISS}/token`, route => { tokenCalls.push(route.request().url()); route.fulfill({ status: 500, body: '{}' }) })
  await page.route(`${ISS}/authorize**`, route => {
    const q = new URL(route.request().url()).searchParams
    const back = new URLSearchParams({ code: 'code-bff', state: q.get('state')!, iss: ISS })
    route.fulfill({ status: 303, headers: { ...ACCOUNTS_HEADERS, location: `${ORIGIN}/?${back.toString()}` } })
  })
  page.on('request', request => {
    if (request.url().startsWith(`${ORIGIN}/v1/`)) consoleHeaders.push(request.headers())
  })

  await open('/')
  await expect.poll(() => sessions.length).toBe(1)
  expect(sessions[0].body.code).toBe('code-bff')
  expect(sessions[0].body.redirect_uri).toBe(`${ORIGIN}/`)
  expect(Object.keys(sessions[0].body).sort()).toEqual(['code', 'code_verifier', 'redirect_uri'])
  expect(sessions[0].csrf).toBe('1')
  // The account loads through the cookie: calls to the console after sign-in carry no bearer.
  await expect.poll(() => consoleHeaders.filter(headers => headers['x-muon-csrf'] === '1').length).toBeGreaterThan(0)
  for (const headers of consoleHeaders) expect(headers.authorization).toBeUndefined()

  const kept = await storage(page)
  expect(kept.access).toBeNull()
  expect(kept.refresh).toBeNull()
  expect(kept.everything).not.toContain('code-bff')
  expect(tokenCalls).toHaveLength(0)
})
