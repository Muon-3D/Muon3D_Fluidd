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
    passkeys: options.hasPasskey === false ? [] : [{ id: 'fixture-passkey', name: 'Test passkey', created_at: 0 }]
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

test('signed-out confirmation keeps the OAuth request through passkey sign-in', async ({ page }) => {
  const { account, state } = await install(page)
  const authenticator = await addVirtualAuthenticator(page)
  try {
    await page.goto(confirmUrl)
    await expect(page).toHaveURL(url => url.pathname === '/signin' &&
      url.searchParams.get('client') === 'admin' && url.searchParams.get('return') === target)
    account.passkeys[0].id = await makePasskey(page)
    const authorize = requestedAuthorize(page)
    await page.getByRole('button', { name: 'Sign in with a passkey' }).click()
    await authorize
    await expect(page).toHaveURL(url => url.pathname + url.search === target)
    expect(state.cookieSession).toBe(true)
    expect(state.signedInWith).toBe('passkey')
    expect(state.seen).toContain('GET /v1/auth/clients/admin')
  } finally {
    await authenticator.remove()
  }
})

test('a fresh passkey session continues to the original authorize URL', async ({ page }) => {
  await install(page, { signedIn: true, fresh: true })
  await page.goto(confirmUrl)
  await expect(heading(page, 'Continue to Admin')).toBeVisible()
  await expect(page.getByText('Test Person (tester@example.test)')).toBeVisible()
  const authorize = requestedAuthorize(page)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await authorize
  await expect(page).toHaveURL(url => url.pathname + url.search === target)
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
    await expect(heading(page, 'Confirm with your passkey')).toBeVisible()
    const button = page.getByRole('button', { name: 'Confirm with your passkey' })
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
  await expect(page.getByRole('button', { name: 'Confirm with your passkey' })).toHaveCount(0)
})

test('a non-staff account is greeted on the staff-only page', async ({ page }) => {
  await install(page, { signedIn: true, staff: false })
  await page.goto(confirmUrl)
  await expect(page).toHaveURL(/\/staff-only\?from=admin$/)
  await expect(heading(page, 'This area is for Muon3D staff')).toBeVisible()
  await expect(page.getByText(/Hi Test Person/)).toBeVisible()
})

test('a stale-passkey callback asks for a new passkey sign-in', async ({ page }) => {
  await install(page, { signedIn: true })
  await page.goto('/confirm?client=admin&error=stale_passkey')
  await expect(heading(page, 'Your passkey sign-in is too old')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm with your passkey' })).toBeEnabled()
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
    for (const path of [confirmUrl, '/staff-only?from=admin']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const still = page.locator(`.auth-art img[src*="miniature/gate-show-${theme}"]`)
      if (page.viewportSize()!.width >= 768) {
        await expect.poll(() => still.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      } else {
        await expect(page.locator('.auth-art')).toHaveCount(0)
        expect(loaded).toEqual([])
      }
      await info.attach(`${path.slice(1, 8)}-${theme}`, { body: await page.screenshot({ scale: 'css' }), contentType: 'image/png' })
    }
  })
}
