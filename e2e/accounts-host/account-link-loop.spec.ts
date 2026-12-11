/**
 * KAN-9877: "Manage my MUON3D account" from a signed-in Control must open the account page, and signing in from
 * that link must land on it, not on the sign-in page again.
 *
 * `consoleAuth` makes the fake answer like the real console: its `/v1` routes read `Authorization: Bearer` only,
 * and the browser session cookie that `GET /handoff` sets is never a bearer token. The account pages therefore
 * sign in to the console as the public client `accounts` (PKCE; `GET /authorize`, `POST /token`) and send that token.
 */
import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'

const account = { email: 'tester@example.test', name: 'Test Person', password: 'fixture-password', twoStep: false, passkeys: [], verified: true }

async function install (page: Page, setup?: (state: AccountsFake) => void) {
  const state = new AccountsFake()
  state.accounts.push({ ...account })
  state.consoleAuth = true
  setup?.(state)
  await serveAccounts(page, state)
  return state
}

const signedIn = (s: AccountsFake) => { s.signedIn = { ...account }; s.cookieSession = true }
// The shell draws before the first answer: the account's name proves `/v1/me` was answered with the token.
const lockup = (page: Page) => page.locator('[data-tid="account-band-name"]', { hasText: account.name })

test.describe('KAN-9877 Manage account from Control', () => {
  test('signed in → Manage account opens the account page, not sign-in', async ({ page }) => {
    // The browser holds the console's session cookie (set by an earlier handoff), as it does after Control's sign-in.
    const state = await install(page, signedIn)
    await page.goto('/account')
    await expect(lockup(page)).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    expect(state.seen.filter(call => call.startsWith('401'))).toEqual([])
    expect(state.authorizeCalls).toHaveLength(1)
    expect(new URLSearchParams(state.authorizeCalls[0]).get('prompt')).toBe('none')
    expect(state.tokenGrants).toEqual(['authorization_code'])
  })

  test('after signing in from the account link you land on the account page, not sign-in again', async ({ page }) => {
    const state = await install(page)
    await page.goto('/account')
    await expect(page).toHaveURL(/\/signin\?client=accounts&return=%2Faccount/)
    await page.getByLabel('Email', { exact: true }).fill(account.email)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByLabel('Password', { exact: true }).fill(account.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect.poll(() => state.handoffs.length).toBeGreaterThan(0)
    await expect(lockup(page)).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    expect(state.handoffs).toHaveLength(1)
  })

  test('expired token on the account page refreshes, no sign-in page', async ({ page }) => {
    const state = await install(page, signedIn)
    await page.goto('/account')
    await expect(lockup(page)).toBeVisible()
    state.expireAccess()
    await page.reload()
    await expect(lockup(page)).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    await expect.poll(() => state.tokenGrants).toEqual(['authorization_code', 'refresh_token'])
    expect(state.handoffs).toHaveLength(0)
  })

  test('expired token and refresh token on the account page silently re-authorises, no sign-in page', async ({ page }) => {
    const state = await install(page, signedIn)
    await page.goto('/account')
    await expect(lockup(page)).toBeVisible()
    state.expireAccess(true)
    await page.reload()
    await expect(lockup(page)).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    await expect.poll(() => state.tokenGrants).toEqual(['authorization_code', 'refresh_token', 'authorization_code'])
  })

  test('a console that keeps refusing the token sends to sign-in once, then stops, not a loop', async ({ page }) => {
    const state = await install(page, signedIn)
    // The session exists, but every token it issues is refused by the account routes.
    await page.route('/v1/me', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'no' }) }))
    const signIns = new Set<string>()
    page.on('framenavigated', frame => { if (frame === page.mainFrame() && frame.url().includes('/signin')) signIns.add(frame.url()) })
    await page.goto('/account')
    await expect(page).toHaveURL(/\/signin\?client=accounts/)
    // Back to the account page by hand, as a finished sign-in would: the second trip within a minute is refused.
    await page.goto('/account')
    // It stays on the account page, which says it could not load, instead of going round again.
    await expect(page.getByText(/Something went wrong|couldn.t load/i).first()).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    await page.waitForTimeout(1000)
    expect(signIns.size).toBe(1)
    expect(state.handoffs).toHaveLength(0)
  })

  test('the top-level return at /auth/callback stores the token and goes to the saved page', async ({ page }) => {
    const state = await install(page, signedIn)
    await page.goto('/signin')
    const url = await page.evaluate(async () => {
      const { beginAuthorize } = await import('/src/accounts/services/oauth' + '.ts')
      return beginAuthorize('/account/security', true)
    })
    expect(new URL(url).searchParams.get('scope')).toBe('account printers:read printers:write')
    // The return is held at the callback, to look at the page the code arrives on.
    await page.route(u => u.pathname === '/token', async route => { await new Promise(resolve => setTimeout(resolve, 600)); await route.fallback() })
    await page.goto(url)
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer')
    expect(new URL(page.url()).search).toBe('')
    await expect(page).toHaveURL(/\/account\/security$/)
    await expect(page.locator('meta[name="referrer"]')).toHaveCount(0)
    await expect(lockup(page)).toBeVisible()
    expect(state.tokenGrants).toContain('authorization_code')
  })
})
