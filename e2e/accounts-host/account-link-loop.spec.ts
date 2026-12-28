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
    // The sign-in returns to `/authorize`, which comes back to `/auth/callback` with a code (so that page is live).
    await expect(page).toHaveURL(/\/signin\?client=accounts&return=%2Fauthorize%3F/)
    await page.getByLabel('Email', { exact: true }).fill(account.email)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByLabel('Password', { exact: true }).fill(account.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect.poll(() => state.handoffs.length).toBeGreaterThan(0)
    await expect(lockup(page)).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    // No code, state or error is left on the address after the callback.
    expect(new URL(page.url()).search).toBe('')
    expect(state.handoffs).toHaveLength(1)
    expect(state.handoffs[0]).toContain('next=%2Fauthorize%3F')
    expect(state.tokenGrants).toEqual(['authorization_code'])
    expect(state.clientEventsBearer).toBe(0)
  })

  async function signInAs (page: Page, who: { email: string, password: string }) {
    await page.getByLabel('Email', { exact: true }).fill(who.email)
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByLabel('Password', { exact: true }).fill(who.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  }

  const second = { email: 'second@example.test', name: 'Second Person', password: 'fixture-password-2', twoStep: false, passkeys: [], verified: true }
  const bandName = (page: Page, name: string) => page.locator('[data-tid="account-band-name"]', { hasText: name })
  const storedToken = (page: Page) => page.evaluate(() => localStorage.getItem('muon.accounts.token'))

  test('A signed in, signs out, B signs in: /account shows B and A\'s token is gone', async ({ page }) => {
    const state = await install(page, s => { signedIn(s); s.accounts.push({ ...second }) })
    await page.goto('/account')
    await expect(lockup(page)).toBeVisible()
    const tokenA = await storedToken(page)
    expect(tokenA).toBeTruthy()
    await page.locator('[data-tid="account-avatar-menu"]').click()
    await page.locator('[data-tid="account-sign-out"]').click()
    await expect(page).toHaveURL(/\/signin/)
    // The client's own session ended too, not just the browser's.
    expect(state.validAccess.has(tokenA!)).toBe(false)
    await signInAs(page, second)
    await expect(bandName(page, second.name)).toBeVisible()
    const tokenB = await storedToken(page)
    expect(tokenB).not.toBe(tokenA)
    expect(state.tokenOwner.get(tokenB!)?.email).toBe(second.email)
  })

  test('sign-out ends the client session, then the browser session, then clears the tokens; the old refresh token is dead', async ({ page }) => {
    const state = await install(page, signedIn)
    await page.goto('/account')
    await expect(lockup(page)).toBeVisible()
    const access = await storedToken(page)
    const refresh = await page.evaluate(() => localStorage.getItem('muon.accounts.refresh'))
    expect(access).toBeTruthy()
    expect(refresh).toBeTruthy()
    await page.locator('[data-tid="account-avatar-menu"]').click()
    await page.locator('[data-tid="account-sign-out"]').click()
    await expect(page).toHaveURL(/\/signin/)
    expect(state.signOutOrder).toEqual(['sign-out', 'logout'])
    expect(await storedToken(page)).toBeNull()
    expect(await page.evaluate(() => localStorage.getItem('muon.accounts.refresh'))).toBeNull()
    // The refresh token is dead at the console as well, whoever still holds a copy.
    const answer = await page.evaluate(async token => {
      const res = await fetch('/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token!, client_id: 'accounts' })
      })
      return res.status
    }, refresh)
    expect(answer).toBe(400)
  })

  test('sign-out with an expired access token renews once first; with nothing left it still logs out and clears', async ({ page }) => {
    const state = await install(page, signedIn)
    await page.goto('/account')
    await expect(lockup(page)).toBeVisible()
    state.expireAccess(true)
    await page.locator('[data-tid="account-avatar-menu"]').click()
    await page.locator('[data-tid="account-sign-out"]').click()
    await expect(page).toHaveURL(/\/signin/)
    // The refresh was refused, so step 1 was skipped; the logout and the local clear still happened.
    expect(state.signOutOrder).toEqual(['logout'])
    expect(await storedToken(page)).toBeNull()
  })

  test('A signed in, then B signs in on the same browser: /account shows B, not A', async ({ page }) => {
    const state = await install(page, s => { signedIn(s); s.accounts.push({ ...second }) })
    await page.goto('/account')
    await expect(lockup(page)).toBeVisible()
    const tokenA = await storedToken(page)
    // Opens the sign-in page again without signing out, as a second person at the same browser would.
    await page.goto('/signin')
    await expect.poll(() => storedToken(page)).toBeNull()
    await signInAs(page, second)
    await expect(bandName(page, second.name)).toBeVisible()
    const tokenB = await storedToken(page)
    expect(tokenB).not.toBe(tokenA)
    expect(state.tokenOwner.get(tokenB!)?.email).toBe(second.email)
  })

  for (const provider of ['google', 'apple']) {
    test(provider + ' checks the second tab’s browser session before starting a link', async ({ page, context }) => {
      const state = await install(page, s => {
        signedIn(s)
        s.accounts.push({ ...second })
        s.providers.find(p => p.id === provider)!.enabled = true
      })
      const starts: string[] = []
      await page.route('**/oauth/*/start?*', route => {
        starts.push(route.request().url())
        return route.fulfill({ status: 204 })
      })
      await page.goto('/account/security')
      await expect(lockup(page)).toBeVisible()
      const link = page.locator('[data-tid="provider-row-' + provider + '"]').getByRole('button', { name: 'Link', exact: true })
      await expect(link).toBeVisible()
      const original = await storedToken(page)
      const tab = await context.newPage()
      try {
        await serveAccounts(tab, state)
        // Complete a browser handoff without replacing this site's stored client tokens.
        await tab.goto('/v1/auth/providers')
        const handoff = await tab.evaluate(async credentials => {
          const signIn = await fetch('/v1/auth/sign-in', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials)
          })
          const { token } = await signIn.json()
          const response = await fetch('/v1/handoff', { method: 'POST', headers: { Authorization: 'Bearer ' + token } })
          return (await response.json()).url
        }, { email: second.email, password: second.password })
        // A redirect is not caught by the fake service: a plain file, never the page server's own app and its error overlay.
        await tab.goto(handoff + '&next=/robots.txt')
        expect(state.signedIn?.email).toBe(second.email)
        expect(await storedToken(page)).toBe(original)
        await link.click()
        await expect(bandName(page, second.name)).toBeVisible()
        await expect(page.getByText('You’re now viewing ' + second.email + '.', { exact: true })).toBeVisible()
        expect(starts).toEqual([])
        expect(await page.evaluate(() => sessionStorage.getItem('muon3d.account.link.pending'))).toBeNull()
      } finally {
        await tab.close()
      }
    })
  }

  test('the open profile follows a sign-in in another tab and replaces the old draft', async ({ page, context }) => {
    const state = await install(page, s => {
      signedIn(s)
      s.accounts.push({ ...second })
    })
    await page.goto('/account/profile')
    await expect(lockup(page)).toBeVisible()
    await page.locator('[data-tid="profile-edit-name"]').click()
    await page.locator('#acct-profile-name').fill('Draft')
    const tab = await context.newPage()
    try {
      await serveAccounts(tab, state)
      await tab.goto('/signin')
      await signInAs(tab, second)
      await expect(bandName(tab, second.name)).toBeVisible()
      await expect(bandName(page, second.name)).toBeVisible()
      await expect(page.getByText('You’re now viewing ' + second.email + '.', { exact: true })).toBeVisible()
      await expect(page.locator('#acct-profile-name')).toHaveCount(0)
      expect(state.seen).not.toContain('PATCH /v1/me')
    } finally {
      await tab.close()
    }
  })

  test('the same profile can save after renewal with the account shown in the header', async ({ page }) => {
    const state = await install(page, signedIn)
    await page.goto('/account/profile')
    await expect(lockup(page)).toBeVisible()
    const profile = await page.evaluate(async token => {
      const response = await fetch('/v1/me', { headers: { Authorization: 'Bearer ' + token } })
      return (await response.json()).account.id
    }, await storedToken(page))
    await page.locator('[data-tid="profile-edit-name"]').click()
    await page.locator('#acct-profile-name').fill('Updated')
    state.expireAccess()
    const patch = page.waitForRequest(r => r.method() === 'PATCH' && new URL(r.url()).pathname === '/v1/me')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const change = await patch
    expect(new URL(change.url()).origin).toBe(new URL(page.url()).origin)
    expect(change.headers()['x-muon-account']).toBe(profile)
    await expect(bandName(page, 'Updated')).toBeVisible()
    await expect(page.getByText(/You’re now viewing/)).toHaveCount(0)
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
    // It stays on the account page, which says so and leaves the next step to the person, instead of going round again.
    await expect(page.getByText('You are signed out.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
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
