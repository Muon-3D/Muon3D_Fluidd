/**
 * KAN-9666: on a console origin that has the BFF turned on, Control signs in with a cookie and keeps no token.
 * Runs against the accounts-flag vite of playwright.accounts.config.ts, whose own origin counts as a console origin;
 * the console and accounts issuer are fakes served by the test. The console's contract is muon-link-cloud
 * docs/control-bff.md.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'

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
  const meAfterSignIn: Array<{ status: number, authorization: string | undefined }> = []

  await page.route(`${ORIGIN}/bff/capabilities`, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cookie_session: true, version: 1 }) }))
  await page.route(`${ORIGIN}/bff/session`, route => {
    sessions.push({ body: route.request().postDataJSON(), csrf: route.request().headers()['x-muon-csrf'] })
    signedIn = true
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'set-cookie': '__Host-muon3d_control=session-value; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000' },
      body: JSON.stringify({ account: account.account, expires_at: 2_000_000_000, idle_expires_at: 1_900_000_000 })
    })
  })
  // No cookie session until /bff/session made it: the console answers 401 to a bare /v1/me, as the real one does.
  await page.route(`${ORIGIN}/v1/me`, route => (signedIn
    ? route.fallback()
    : route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'sign in' }) })))
  await page.route(`${ISS}/token`, route => { tokenCalls.push(route.request().url()); route.fulfill({ status: 500, body: '{}' }) })
  await page.route(`${ISS}/authorize**`, route => {
    const q = new URL(route.request().url()).searchParams
    const back = new URLSearchParams({ code: 'code-bff', state: q.get('state')!, iss: ISS })
    route.fulfill({ status: 303, headers: { location: `${ORIGIN}/?${back.toString()}` } })
  })
  page.on('request', request => {
    if (request.url().startsWith(`${ORIGIN}/v1/`)) consoleHeaders.push(request.headers())
  })
  page.on('response', response => {
    // After /bff/session made the session: an authenticated GET /v1/me, as the page sends it.
    if (signedIn && response.url() === `${ORIGIN}/v1/me`) meAfterSignIn.push({ status: response.status(), authorization: response.request().headers().authorization })
  })
  const sessionResponse = page.waitForResponse(response => response.url() === `${ORIGIN}/bff/session`)

  await open('/')
  // The cookie the console sets is HttpOnly (and Secure, SameSite=Strict): the header reached the browser, and script cannot read it.
  const setCookie = (await (await sessionResponse).allHeaders())['set-cookie']
  expect(setCookie).toContain('HttpOnly')
  expect(setCookie).toContain('Secure')
  expect(setCookie).toContain('SameSite=Strict')
  await expect.poll(() => sessions.length).toBe(1)
  expect(sessions[0].body.code).toBe('code-bff')
  expect(sessions[0].body.redirect_uri).toBe(`${ORIGIN}/`)
  expect(Object.keys(sessions[0].body).sort()).toEqual(['code', 'code_verifier', 'redirect_uri'])
  expect(sessions[0].csrf).toBe('1')
  // The account loads through the cookie: calls to the console after sign-in carry no bearer.
  await expect.poll(() => consoleHeaders.filter(headers => headers['x-muon-csrf'] === '1').length).toBeGreaterThan(0)
  for (const headers of consoleHeaders) expect(headers.authorization).toBeUndefined()

  await expect.poll(() => meAfterSignIn.length).toBeGreaterThan(0)
  expect(meAfterSignIn[0].status).toBe(200)
  for (const me of meAfterSignIn) expect(me.authorization).toBeUndefined()
  expect(await page.evaluate(() => document.cookie)).not.toContain('muon')

  const kept = await storage(page)
  expect(kept.access).toBeNull()
  expect(kept.refresh).toBeNull()
  expect(kept.everything).not.toContain('code-bff')
  expect(tokenCalls).toHaveLength(0)

  // The session works for a change, not only a read: a save from the signed-in UI carries the CSRF mark, no bearer.
  const changes: Array<Record<string, string>> = []
  page.on('request', request => {
    if (request.method() === 'PATCH' && request.url() === `${ORIGIN}/v1/me/preferences`) changes.push(request.headers())
  })
  await open('/account/notifications')
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible()
  const alert = page.getByTestId('notify-email_shared_with_you')
  await expect(alert).toHaveAttribute('aria-checked', 'true')
  await alert.click()
  await expect(alert).toHaveAttribute('aria-checked', 'false')
  await expect.poll(() => account.preferencePatches).toEqual([{ email_shared_with_you: false }])
  expect(changes).toHaveLength(1)
  expect(changes[0]['x-muon-csrf']).toBe('1')
  expect(changes[0].authorization).toBeUndefined()
  expect((await storage(page)).access).toBeNull()
})

test('when the console says the BFF is off (404), the old flow works as today', async ({ page, open, account }) => {
  let bffSessions = 0
  const tokenBodies: string[] = []
  await page.route(`${ORIGIN}/bff/capabilities`, route => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' }))
  await page.route(`${ORIGIN}/bff/session`, route => { bffSessions++; route.fulfill({ status: 404, body: '{}' }) })
  await page.route(`${ISS}/authorize**`, route => {
    const q = new URL(route.request().url()).searchParams
    const back = new URLSearchParams({ code: 'code-legacy', state: q.get('state')!, iss: ISS })
    route.fulfill({ status: 303, headers: { location: `${ORIGIN}/?${back.toString()}` } })
  })
  await page.route(`${ISS}/token`, route => {
    tokenBodies.push(route.request().postData() ?? '')
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ access_token: 'legacy-access', refresh_token: 'legacy-refresh', token_type: 'Bearer', expires_in: 900 }) })
  })
  await open('/')
  await expect.poll(async () => (await storage(page)).access).toBe('legacy-access')
  expect((await storage(page)).refresh).toBe('legacy-refresh')
  expect(tokenBodies).toHaveLength(1)
  expect(new URLSearchParams(tokenBodies[0]).get('code')).toBe('code-legacy')
  expect(bffSessions).toBe(0)
  expect(account.account.id).toBeTruthy()
})
