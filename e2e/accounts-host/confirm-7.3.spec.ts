import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { addVirtualAuthenticator } from './webauthn'

const target = '/authorize?client_id=admin&state=fixture-state'
const confirmUrl = '/confirm?' + new URLSearchParams({ client: 'admin', return: target })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

async function install (page: Page, options: { signedIn?: boolean, fresh?: boolean, hasPasskey?: boolean, staff?: boolean } = {}) {
  const state = new AccountsFake()
  const account = {
    email: 'tester@example.test',
    name: 'Test Person',
    password: 'fixture-password',
    verified: true,
    twoStep: false,
    staff: options.staff ?? true,
    passkeys: options.hasPasskey === false ? [] : [{ id: 'fixture-passkey', name: 'Test passkey', created_at: Math.floor(Date.now() / 1000) - 86_400 }]
  }
  state.accounts.push(account)
  state.consoleAuth = true
  if (options.signedIn) {
    state.signedIn = account
    state.cookieSession = true
    if (options.fresh) {
      state.signedInWith = 'passkey'
      state.lastPasskeyAt = state.signedInAt
    }
  }
  await serveAccounts(page, state)
  return { account, state }
}

function requestedAuthorize (page: Page) {
  return page.waitForRequest(request => {
    const url = new URL(request.url())
    return request.isNavigationRequest() && url.pathname + url.search === target
  })
}

async function makePasskey (page: Page) {
  return page.evaluate(async () => {
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: new Uint8Array(32),
        rp: { name: 'Muon3D' },
        user: { id: new Uint8Array([1]), name: 'tester@example.test', displayName: 'Test Person' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
      }
    })
    if (!credential) throw new Error('Virtual passkey was not created')
    return credential.id
  })
}

test.beforeEach(async ({ page }) => {
  await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
})

test('signed out, from either address: one page names the site, and one press on it signs in and goes back', async ({ page }) => {
  const { account, state } = await install(page)
  const authenticator = await addVirtualAuthenticator(page)
  try {
    for (const from of [confirmUrl, confirmUrl.replace('/confirm?', '/signin?')]) {
      await page.goto(from)
      await expect(page).toHaveURL(url => url.pathname === '/confirm' &&
        url.searchParams.get('client') === 'admin' && url.searchParams.get('return') === target)
      await expect(heading(page, "Confirm it's you to open Admin")).toBeVisible()
      await expect(page.locator('li[aria-current=step]')).toHaveText(/Signed in with MUON3D.*needed now/)
      await expect(page.locator('li')).toHaveCount(3)
      await expect(page.locator('.account-chip')).toHaveCount(0)
    }
    // Nothing opened by itself: a link could have brought anybody here.
    expect(state.seen).not.toContain('POST /v1/auth/passkey/options')
    account.passkeys[0].id = await makePasskey(page)
    const authorize = requestedAuthorize(page)
    await page.getByRole('button', { name: 'Use your passkey' }).click()
    await authorize
    await expect(page).toHaveURL(url => url.pathname + url.search === target)
    expect(state.cookieSession).toBe(true)
    expect(state.signedInWith).toBe('passkey')
  } finally {
    await authenticator.remove()
  }
})

test('other ways to sign in: the ordinary choices for this site, and the way back to the passkey', async ({ page }) => {
  await install(page)
  await page.goto(confirmUrl)
  await page.getByRole('link', { name: 'Other ways to sign in' }).click()
  await expect(heading(page, 'Sign in to Admin')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible()
  await expect(page.getByText(/Create (?:an )?account/)).toHaveCount(0)
  await page.getByRole('link', { name: 'Back to your passkey' }).click()
  await expect(page.getByRole('button', { name: 'Use your passkey' })).toBeVisible()
  await expect(page).toHaveURL(url => url.pathname === '/confirm' && url.searchParams.get('return') === target)
})

test('a staff session that ended: one press, and the site opens', async ({ page }) => {
  const { account } = await install(page, { signedIn: true })
  const site = 'https://fleet.muon3d.com/'
  await page.route(site, route => route.fulfill({ contentType: 'text/html', body: '<h1>Fleet</h1>' }))
  const authenticator = await addVirtualAuthenticator(page)
  try {
    await page.goto('/confirm?client=fleet&ended=idle')
    await expect(heading(page, 'Your staff session ended')).toBeVisible()
    await expect(page.getByText('You were away for 15 minutes.')).toBeVisible()
    await expect(page.getByText('Signed in as ' + account.name)).toBeVisible()
    await expect(page.locator('.account-chip__email')).toHaveText(account.email)
    await expect(page.getByText('still signed in')).toBeVisible()
    account.passkeys[0].id = await makePasskey(page)
    await page.getByRole('button', { name: 'Confirm with passkey' }).click()
    await expect(page).toHaveURL(site)
  } finally {
    await authenticator.remove()
  }
})

test('signing out after a staff session ends uses the regular browser sign-out', async ({ page }) => {
  const { state } = await install(page, { signedIn: true })
  await page.goto('/confirm?client=observe&ended=limit')
  await expect(heading(page, 'Your staff session ended')).toBeVisible()
  expect(state.loggedOut).toBe(0)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page).toHaveURL(url => url.pathname === '/signin')
  expect(state.loggedOut).toBe(1)
  expect(state.cookieSession).toBe(false)
})

test('a fresh passkey: a waiting sign-in still asks for a new one, and without one the page leads to the site', async ({ page }) => {
  const { state } = await install(page, { signedIn: true, fresh: true })
  await page.goto(confirmUrl)
  await expect(heading(page, "Confirm it's you to open Admin")).toBeVisible()
  await expect(page.getByText('Signed in as ' + state.signedIn!.name)).toBeVisible()
  await expect(page.locator('.account-chip__email')).toHaveText(state.signedIn!.email)
  await expect(page.locator('li[aria-current=step]')).toHaveText(/Passkey in the last 5 minutes.*needed now/)
  await expect(page.getByRole('button', { name: 'Use your passkey' })).toBeEnabled()
  expect(state.seen).not.toContain('POST /v1/auth/passkey/options')
  await page.goto('/confirm?client=admin')
  await expect(heading(page, 'Continue to Admin')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', 'https://admin.muon3d.com/')
})

test('sent here to confirm: the passkey sheet opens by itself and the app gets its answer, with no press (KAN-13150)', async ({ page }) => {
  const { account, state } = await install(page, { signedIn: true })
  const authenticator = await addVirtualAuthenticator(page)
  try {
    await page.goto('/staff-only?from=admin')
    account.passkeys[0].id = await makePasskey(page)
    const authorize = requestedAuthorize(page)
    await page.goto(confirmUrl).catch(() => undefined) // the page may already be on its way back to the app
    await authorize
    expect(state.signedInWith).toBe('passkey')
  } finally {
    await authenticator.remove()
  }
})

test('a closed passkey sheet leaves the button, and one press on it goes on', async ({ page }) => {
  const { account, state } = await install(page, { signedIn: true })
  const authenticator = await addVirtualAuthenticator(page)
  try {
    await page.goto('/staff-only?from=admin')
    account.passkeys[0].id = await makePasskey(page)
    await authenticator.setUserVerified(false)
    await page.goto(confirmUrl)
    await expect(heading(page, "Confirm it's you to open Admin")).toBeVisible()
    const button = page.getByRole('button', { name: 'Use your passkey' })
    await expect(button).toBeEnabled()
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(state.signedInWith).not.toBe('passkey')
    await authenticator.setUserVerified(true)
    const authorize = requestedAuthorize(page)
    await button.click()
    await authorize
    expect(state.signedInWith).toBe('passkey')
  } finally {
    await authenticator.remove()
  }
})

test('an account without a passkey is directed to Security', async ({ page }) => {
  await install(page, { signedIn: true, hasPasskey: false })
  await page.goto(confirmUrl)
  await expect(page.getByText('Add a passkey to your account first.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open Security' })).toHaveAttribute('href', '/account/security')
  await expect(page.getByRole('button', { name: 'Use your passkey' })).toHaveCount(0)
})

test('a non-staff account is greeted on the staff-only page', async ({ page }) => {
  const { account } = await install(page, { signedIn: true, staff: false })
  await page.goto(confirmUrl)
  await expect(page).toHaveURL(/\/staff-only\?from=admin$/)
  await expect(heading(page, 'This area is for Muon3D staff')).toBeVisible()
  await expect(page.getByText('Signed in as ' + account.name, { exact: true })).toBeVisible()
  await expect(page.locator('.account-chip__email')).toHaveText(account.email)
  await expect(page.getByRole('link', { name: 'Go to Muon3D Print' })).toBeVisible()
  await page.getByRole('link', { name: 'Switch account' }).click()
  await expect(page).toHaveURL(url => url.pathname === '/signin' && url.searchParams.get('client') === 'admin' &&
    url.searchParams.get('switch') === '1' && url.searchParams.get('return') === target)
})

test('a stale-passkey callback asks for a new passkey sign-in', async ({ page }) => {
  await install(page, { signedIn: true })
  await page.goto('/confirm?client=admin&error=stale_passkey')
  await expect(heading(page, "Confirm it's you to open Admin")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use your passkey' })).toBeEnabled()
})

test('a login-state mismatch links back to Admin', async ({ page }) => {
  await install(page)
  await page.goto('/confirm?client=admin&error=login_state_mismatch')
  await expect(heading(page, "Sign-in didn't finish")).toBeVisible()
  await expect(page.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', 'https://admin.muon3d.com/')
})

for (const theme of ['dark', 'light'] as const) {
  test(`the staff pages show the workshop on the left, and only the form on a phone (${theme})`, async ({ page }, info) => {
    await install(page, { signedIn: true, hasPasskey: false })
    await page.addInitScript(mode => localStorage.setItem('muon3d.theme', mode), theme)
    const loaded: string[] = []
    page.on('request', request => { if (request.url().includes('/muon3d-scenes/')) loaded.push(request.url()) })
    for (const path of [confirmUrl, '/confirm?client=fleet&ended=limit', '/staff-only?from=admin']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const still = page.locator(`.auth-art img[src*="miniature/gate-show-${theme}"]`)
      if (page.viewportSize()!.width >= 768) {
        await expect.poll(() => still.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      } else {
        await expect(page.locator('.auth-art')).toHaveCount(0)
        expect(loaded).toEqual([])
      }
      await info.attach(`${path.slice(1).split('&')[0].replace(/\W+/g, '-')}-${theme}`, { body: await page.screenshot({ scale: 'css' }), contentType: 'image/png' })
    }
  })
}
