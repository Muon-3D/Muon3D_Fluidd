/**
 * KAN-12597: the bare address `/` opens the account for a signed-in person and sign-in for everyone else. Signing out
 * can land there too (the console's default after `/logout`), so it must neither loop nor sign the person back in.
 */
import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'

const account = { email: 'tester@example.test', name: 'Test Person', password: 'fixture-password', twoStep: false, passkeys: [], verified: true }

async function install (page: Page, signedIn: boolean) {
  const state = new AccountsFake()
  state.accounts.push({ ...account })
  state.consoleAuth = true
  if (signedIn) {
    state.signedIn = { ...account }
    state.cookieSession = true
  }
  await serveAccounts(page, state)
  return state
}

const lockup = (page: Page) => page.locator('[data-tid="account-band-name"]', { hasText: account.name })
const storedToken = (page: Page) => page.evaluate(() => localStorage.getItem('muon.accounts.token'))

test.describe('KAN-12597 the bare address', () => {
  test('a signed-in person lands on their account', async ({ page }) => {
    await install(page, true)
    await page.goto('/')
    await expect(page).toHaveURL(/\/account$/)
    await expect(lockup(page)).toBeVisible()
  })

  test('a signed-out person lands on sign-in', async ({ page }) => {
    const state = await install(page, false)
    await page.goto('/')
    await expect(page).toHaveURL(/\/signin$/)
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible()
    expect(state.tokenGrants).toEqual([])
  })

  test('after signing out, landing on / stays on sign-in: no loop, not signed in again', async ({ page }) => {
    await install(page, true)
    // The fake, like the console, sends the browser to `/` after POST /logout.
    await page.goto('/')
    await expect(lockup(page)).toBeVisible()
    const visited: string[] = []
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname) })
    await page.locator('[data-tid="account-avatar-menu"]').click()
    await page.locator('[data-tid="account-sign-out"]').click()
    await expect(page).toHaveURL(/\/signin$/)
    await page.waitForTimeout(3000)
    await expect(page).toHaveURL(/\/signin$/)
    expect(visited).not.toContain('/account')
    expect(await storedToken(page)).toBeNull()
  })

  test('a session check that does not answer falls back to sign-in', async ({ page }) => {
    await install(page, true)
    await page.route('/v1/me', () => {})
    await page.goto('/')
    await expect(page).toHaveURL(/\/signin$/, { timeout: 5000 })
  })

  test('a failing session check falls back to sign-in', async ({ page }) => {
    await install(page, true)
    await page.route('/v1/me', route => route.fulfill({ status: 500, body: '' }))
    await page.goto('/')
    await expect(page).toHaveURL(/\/signin$/)
  })

  // The console's `/handoff` redirects to `next`; what it is asked for is what this site decides.
  for (const [returnTo, next] of [['/account/security', '/account/security'], ['https://evil.example/steal', '/account']]) {
    test(`an old /signin?client=accounts&return=${returnTo} link still opens sign-in and hands off to ${next}`, async ({ page }) => {
      const state = await install(page, false)
      state.consoleAuth = false
      await page.goto(`/signin?client=accounts&return=${encodeURIComponent(returnTo)}`)
      await page.getByLabel('Email', { exact: true }).fill(account.email)
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
      await page.getByLabel('Password', { exact: true }).fill(account.password)
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      await expect.poll(() => state.handoffs.length).toBe(1)
      expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe(next)
    })
  }

  // Where the server's GET /logout leads: a sign-out from a site that cannot end the Muon3D session itself.
  test('/sign-out asks first; the button ends the session, the link keeps it', async ({ page }) => {
    const state = await install(page, true)
    await page.goto('/sign-out')
    await expect(page.getByRole('heading', { name: 'Sign out of Muon3D in this browser?' })).toBeVisible()
    expect(state.loggedOut).toBe(0)
    await page.getByRole('link', { name: 'Stay signed in' }).click()
    await expect(lockup(page)).toBeVisible()
    await page.goto('/sign-out')
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/signin/)
    expect(state.loggedOut).toBe(1)
  })
})
