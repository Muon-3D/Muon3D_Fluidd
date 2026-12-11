/**
 * KAN-10061: a signed-out visit stays on Control. The one silent `prompt=none` check answers `login_required` (accounts has
 * no browser session), and nothing then sends the visitor to accounts' sign-in page: only the Sign in button does.
 * Runs with the accounts sign-in flag on (playwright.accounts.config.ts); the accounts issuer is a fake.
 */
import type { Page, Request } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'

const PORT = Number(process.env.E2E_ACCOUNTS_PORT || 8092)
const ORIGIN = `http://localhost:${PORT}`
const ISS = `${ORIGIN}/accounts`
const STAY_MS = Number(process.env.E2E_STAY_MS || 60000)

/** A fake accounts with no browser session: every /authorize says login_required, and it counts what it was asked. */
async function noSession (page: Page): Promise<URLSearchParams[]> {
  const asked: URLSearchParams[] = []
  await page.route(`${ISS}/authorize**`, route => {
    const q = new URL(route.request().url()).searchParams
    asked.push(q)
    const back = new URLSearchParams(q.get('prompt') === 'none'
      ? { error: 'login_required', state: q.get('state')!, iss: ISS }
      : { code: 'code-1', state: q.get('state')!, iss: ISS })
    route.fulfill({ status: 303, headers: { location: `${ORIGIN}/?${back.toString()}` } })
  })
  await page.route(`${ISS}/token`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ access_token: 'issued-access', refresh_token: 'issued-refresh', token_type: 'Bearer', expires_in: 900 })
  }))
  return asked
}

/** Every top-level navigation the page makes, as a path (or host plus path off this origin). */
function watchNavigations (page: Page): string[] {
  const navs: string[] = []
  page.on('request', (request: Request) => {
    if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return
    const url = new URL(request.url())
    navs.push(url.origin === ORIGIN ? `${url.pathname}${url.searchParams.get('prompt') === 'none' ? '?prompt=none' : ''}` : `${url.origin}${url.pathname}`)
  })
  return navs
}

test.beforeEach(async ({ page, account }) => {
  await serveConsoleHere(page, account, ORIGIN)
})

test('a fresh signed-out visit stays on Control for 60 s, with one silent check and no sign-in page', async ({ page }) => {
  test.setTimeout(STAY_MS + 120_000)
  const asked = await noSession(page)
  const navs = watchNavigations(page)
  const pages = ['/', '/library', '/settings', '/help']
  for (const path of pages) {
    await page.goto(path)
    await ready(page)
    expect(page.url().startsWith(ORIGIN)).toBe(true)
  }
  await page.goto('/')
  await ready(page)
  await page.waitForTimeout(STAY_MS)

  expect(page.url().startsWith(ORIGIN)).toBe(true)
  expect(new URL(page.url()).pathname).not.toMatch(/sign-?in/)
  // Every /authorize the page asked for was the silent one; none was an interactive sign-in start.
  expect(asked.length).toBeGreaterThan(0)
  for (const q of asked) expect(q.get('prompt')).toBe('none')
  // The only trip off the page was the silent check; never a sign-in page.
  for (const nav of navs) expect(nav).not.toMatch(/signin|sign-in/)
  expect(navs.filter(nav => nav.startsWith(ISS) && !nav.endsWith('prompt=none') && nav.includes('/authorize'))).toEqual([])
  expect((await page.evaluate(() => localStorage.getItem('muon.cloud.token')))).toBeNull()
})

test('Sign in still works when clicked', async ({ page }) => {
  const asked = await noSession(page)
  await page.goto('/')
  await ready(page)
  await expect.poll(() => asked.length).toBe(1)
  const signIn = page.getByTestId('topbar-sign-in')
  await expect(signIn).toBeVisible()
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/v1/me' && response.ok()),
    signIn.click()
  ])
  expect(asked).toHaveLength(2)
  expect(asked[1].has('prompt')).toBe(false)
  await expect(page.getByTestId('account')).toBeVisible()
})
