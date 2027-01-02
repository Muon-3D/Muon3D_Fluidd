/**
 * KAN-9549 journey: the sign-in round trip a person makes, with a MOCKED console and a MOCKED accounts site.
 *
 *   signed out on a page of Control, click Sign in, land on (a fake of) accounts.muon3d.com, choose to continue,
 *   come back to Control signed in on the SAME page, see who you are, then sign out.
 *
 * It lives under e2e/accounts/ because the redirect sign-in only exists in the flag-on build
 * (VITE_CONTROL_ACCOUNTS_SIGNIN=true), which playwright.accounts.config.ts serves; CI runs that config in the
 * "Playwright flag-on" job. Nothing leaves localhost: the console is answered by page.route and the issuer is a page
 * this test serves. No real credentials.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'

const PORT = Number(process.env.E2E_ACCOUNTS_PORT || 8092)
const ORIGIN = `http://localhost:${PORT}`
const ISS = `${ORIGIN}/accounts`

/** accounts.muon3d.com, as a person meets it: a page with a button, not a redirect they never see. */
async function fakeAccountsSite (page: Page) {
  const visits: string[] = []
  await page.route(`${ISS}/authorize**`, route => {
    const q = new URL(route.request().url()).searchParams
    visits.push(q.get('state') ?? '')
    const back = new URLSearchParams({ code: 'code-1', state: q.get('state')!, iss: ISS })
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><html><head><title>MUON3D account</title></head><body>
        <h1>Sign in to MUON3D</h1>
        <p>Control wants to know who you are.</p>
        <a id="continue" href="${ORIGIN}/?${back.toString()}">Continue as Jack</a>
      </body></html>`
    })
  })
  await page.route(`${ISS}/token`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ access_token: 'issued-access', refresh_token: 'issued-refresh', token_type: 'Bearer', expires_in: 900 })
  }))
  return visits
}

test.beforeEach(async ({ page, account }) => {
  account.account.name = 'Jack Journey'
  account.account.email = 'jack.journey@example.test'
  await serveConsoleHere(page, account, ORIGIN)
  // A tab that has already tried the silent bounce: the sign-in must come from the click.
  await page.addInitScript(() => sessionStorage.setItem('muon.cloud.silent', '1'))
})

test('Sign in goes to accounts and comes back signed in on the page you were on; then Sign out', async ({ page, open }) => {
  const visits = await fakeAccountsSite(page)

  // 1. Signed out, on a page that is not the home.
  await open('/library?view=discover')
  await expect(page).toHaveURL(/\/library\?view=discover/)
  const signIn = page.getByTestId('topbar-sign-in')
  await expect(signIn).toBeVisible()
  await expect(page.getByTestId('account')).toHaveCount(0)

  // 2. Sign in: the accounts page, which the person sees.
  await signIn.click()
  await expect(page.getByRole('heading', { name: 'Sign in to MUON3D' })).toBeVisible()
  expect(visits).toHaveLength(1)

  // 3. Continue: back in Control, signed in, on the same page. The code is gone from the address.
  await page.getByRole('link', { name: 'Continue as Jack' }).click()
  await expect(page.getByTestId('account')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('topbar-sign-in')).toHaveCount(0)
  await expect.poll(() => new URL(page.url()).pathname).toBe('/library')
  expect(new URL(page.url()).searchParams.get('view')).toBe('discover')
  expect(page.url()).not.toMatch(/[?&](code|state|iss)=/)

  // 4. The account's own details: who you are, from the console.
  await page.getByTestId('account').click()
  const menu = page.getByRole('menu', { name: 'Account', exact: true })
  await expect(menu).toContainText('Jack Journey')
  await expect(menu).toContainText('jack.journey@example.test')

  // 5. Sign out: Control is signed out again, and stays on the page.
  await menu.getByTestId('account-sign-out').click()
  await expect(page.getByTestId('topbar-sign-in')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('account')).toHaveCount(0)
  const stored = await page.evaluate(() => ({ token: localStorage.getItem('muon.cloud.token'), refresh: localStorage.getItem('muon.cloud.refresh') }))
  expect(stored.token).toBeNull()
  expect(stored.refresh).toBeNull()
})
