/**
 * KAN-9877: "Manage my MUON3D account" from a signed-in Control must open the account page, and signing in from
 * that link must land on it, not on the sign-in page again.
 *
 * `consoleAuth` makes the fake answer like the real console: its `/v1` routes read `Authorization: Bearer` only,
 * and the browser session cookie that `GET /handoff` sets is never a bearer token. The account pages call `/v1/me`
 * with that cookie alone, so the console answers 401 and `redirectToSignIn` sends the person back to sign-in.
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

// Both specs FAIL today, exactly as on live (verified against the console source, see the PR). They stay `fixme`
// until the console lets the account pages authenticate (a registered `accounts` OAuth client, or the browser
// session accepted on the accounts host); then drop the `fixme` and give the fake the matching bearer.
const lockup = (page: Page) => page.locator('[data-tid="account-lockup"]')

test.describe('KAN-9877 Manage account from Control', () => {
  test.fixme('signed in: Manage account opens the account page, not sign-in', async ({ page }) => {
    // The browser holds the console's session cookie (set by an earlier handoff), as it does after Control's sign-in.
    const state = await install(page, s => { s.signedIn = { ...account }; s.cookieSession = true })
    await page.goto('/account')
    await expect(lockup(page)).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    expect(state.seen.filter(call => call.startsWith('401'))).toEqual([])
  })

  test.fixme('after signing in from the account link you land on the account page, not sign-in again', async ({ page }) => {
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
})
