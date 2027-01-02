/**
 * V3-SPEC §6 "Your MUON3D account" (frames 6.1–6.7, 12.2′) served on accounts.muon3d.com.
 *
 * Runs on both host-desktop (1440×900) and host-phone (390×844) in dark and light themes
 * via `forEachTheme` (which verifies theme tokens and axe accessibility on every test),
 * capturing full-page screenshots for visual review.
 */
import { readFile } from 'node:fs/promises'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { addVirtualAuthenticator } from './webauthn'
import { forEachTheme } from './themes'

const NOW = Math.floor(Date.now() / 1000)

function seedAccount (state: AccountsFake, overrides: { passkeys?: boolean, passkeyPrompt?: 'show' | 'hidden', apps?: boolean } = {}) {
  const withPasskeys = overrides.passkeys !== false
  const withApps = overrides.apps !== false

  const user = {
    email: 'jack@muon3d.com',
    name: 'Jack Wilson',
    password: 'fixture-password',
    twoStep: true,
    verified: true,
    created_at: NOW - 365 * 86_400,
    passkeys: withPasskeys
      ? [
          { id: 'pk-1', name: 'MacBook Pro', created_at: NOW - 86_400 * 30, last_used_at: NOW - 3600 },
          { id: 'pk-2', name: 'iPhone 16 Pro', created_at: NOW - 86_400 * 14, last_used_at: NOW - 86_400 * 2 }
        ]
      : []
  }
  state.accounts = [user]
  state.signedIn = user
  state.passkeyPrompt = overrides.passkeyPrompt ?? 'hidden'

  state.printers = [
    { id: 'prn-1', name: 'Boxwood', model: 'M1', online: true, shared: false, last_route: 'lan', last_used_at: NOW - 1800, linked_at: NOW - 86_400 * 120, share_count: 1 },
    { id: 'prn-2', name: 'Walnut', model: 'M1', online: true, shared: true, shared_by: 'Harry C.', role: 'operator', share_id: 'sh-2', last_used_at: NOW - 7200 },
    { id: 'prn-3', name: 'Cedar', model: 'M1', online: false, shared: false, last_seen: NOW - 86_400 * 2, last_used_at: NOW - 86_400 * 2, linked_at: NOW - 86_400 * 60 },
    { id: 'prn-4', name: 'Hazel', model: 'M1', online: false, shared: true, shared_by: 'Sam', role: 'viewer', share_id: 'sh-4', last_seen: NOW - 86_400 * 5, last_used_at: NOW - 86_400 * 5 },
    { id: 'prn-5', name: 'Birch', model: 'M1', online: true, shared: false, last_used_at: NOW - 86_400 * 7, linked_at: NOW - 86_400 * 40 },
    { id: 'prn-6', name: 'Maple', model: 'M1', online: true, shared: false, last_used_at: NOW - 86_400 * 9, linked_at: NOW - 86_400 * 20 }
  ]

  state.sharesByPrinter['prn-1'] = {
    shares: [{ id: 's-1', name: 'Harry C.', email: 'harry@muon3d.com', role: 'operator' }],
    invites: [{ id: 'i-1', email: 'alex@example.test', role: 'viewer' }]
  }

  state.events = [
    { id: 'ev-1', kind: 'sign_in', device: 'Chrome on macOS', place: 'London, UK', detail: { client: 'control', method: 'passkey' }, at: NOW - 600 },
    { id: 'ev-2', kind: 'sign_in', device: 'Muon3D app on iPhone', place: 'London, UK', detail: { client: 'app', method: 'passkey' }, at: NOW - 86_400 }
  ]

  state.identities = [
    { provider: 'google', email: 'jack@muon3d.com', created_at: NOW - 86_400 * 90 }
  ]

  state.sessions = [
    { id: 'ses-1', device_label: 'Chrome on macOS', kind: 'browser', place: 'London, UK', created_at: NOW - 86_400 * 10, last_used_at: NOW - 30, current: true },
    { id: 'ses-2', device_label: 'Safari on iPhone', kind: 'browser', place: 'London, UK', created_at: NOW - 86_400 * 4, last_used_at: NOW - 7200, current: false },
    { id: 'ses-3', device: 'iPad Pro', kind: 'app', place: 'Bristol, UK', created_at: NOW - 86_400 * 20, last_used_at: NOW - 86_400 * 2, current: false }
  ]

  state.connectedApps = [
    { client_id: 'fluidd', name: 'Muon3D Fluidd', scopes: ['printers:read'], first_party: true, approved_at: NOW - 86_400 * 100 },
    { client_id: 'slicer', name: 'Muon3D Slicer', scopes: ['printers:read'], approved_at: NOW - 86_400 * 100 },
    ...(withApps
      ? [
          { client_id: 'home-assistant', name: 'Home Assistant', scopes: ['printers:read', 'printers:camera'], approved_at: NOW - 86_400 * 14, last_used_at: NOW - 1800 }
        ]
      : [])
  ]

  state.activity = {
    days: [
      { day: new Date(NOW * 1000).toISOString().slice(0, 10), print_seconds: 14_400, prints: 3, by_printer: [{ printer_id: 'prn-1', print_seconds: 14_400, prints: 3 }] },
      { day: new Date((NOW - 86_400) * 1000).toISOString().slice(0, 10), print_seconds: 7_200, prints: 1, by_printer: [{ printer_id: 'prn-1', print_seconds: 7_200, prints: 1 }] }
    ],
    printers: [{ id: 'prn-1', name: 'Boxwood' }],
    totals: { busiest: { printer_id: 'prn-1', print_seconds: 21_600 } }
  }
}

async function openAccount (page: Page, path: string, setup?: (state: AccountsFake) => void) {
  const state = new AccountsFake()
  seedAccount(state)
  setup?.(state)
  await serveAccounts(page, state)
  await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  await page.goto(path)
  await expect(page.locator('[data-tid="account-band"]')).toBeVisible({ timeout: 12_000 })
  // On a busy machine the browser can drop a press made before the page has painted.
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  return state
}

async function attachShot (page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const path = info.outputPath(`${name}.png`)
  await page.screenshot({ path, animations: 'disabled', fullPage: true, scale: 'css' })
  await info.attach(name, { path, contentType: 'image/png' })
}

forEachTheme(theme => {
  test(`6.1 Overview renders full-width shell, band avatar centred (R-093), 5 printers max, check-up and spool (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account')

    // Zero horizontal overflow on both desktop (1440) and phone (390)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)

    // Band avatar letter is geometrically centred within 1 px (R-093)
    const avatarBox = await page.locator('[data-tid="account-band-avatar"]').boundingBox()
    const letterBox = await page.locator('[data-tid="account-band-letter"]').boundingBox()
    expect(avatarBox).not.toBeNull()
    expect(letterBox).not.toBeNull()
    const ax = avatarBox!.x + avatarBox!.width / 2
    const ay = avatarBox!.y + avatarBox!.height / 2
    const lx = letterBox!.x + letterBox!.width / 2
    const ly = letterBox!.y + letterBox!.height / 2
    expect(Math.abs(ax - lx)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(ay - ly)).toBeLessThanOrEqual(1.5)

    // Overview caps printers at 5 and shows "Show all 6 printers" footer
    await expect(page.locator('[data-tid="overview-printer-row"]')).toHaveCount(5)
    await expect(page.locator('[data-tid="overview-printers-more"]')).toContainText('View all 6 printers')
    // Jack: never a false state. The rows say "Status in Control" and link to the printer there.
    const printersCard = page.locator('[data-tid="overview-printers"]')
    await expect(printersCard.locator('[data-tid="overview-printer-status"]')).toHaveCount(5)
    await expect(printersCard.getByText('Ready')).toHaveCount(0)
    await expect(printersCard.getByText(/Printing|Paused|Idle|Offline|Not answering/)).toHaveCount(0)
    await expect(printersCard.locator('[data-tid="overview-printer-open"]').first())
      .toHaveAttribute('href', /^https:\/\/control\.muon3d\.com\/[a-z0-9-]+$/)
    await expect(page.locator('[data-tid="overview-checkup"]')).toBeVisible()
    await expect(page.locator('[data-tid="overview-spool"]')).toBeVisible()
    await expect(page.locator('[data-tid="overview-signins"]')).toBeVisible()
    // V3-SPEC v9: no "Your Muon3D apps" card
    await expect(page.getByText('Your Muon3D apps')).toHaveCount(0)

    await attachShot(page, info, `account-overview-${theme}`)
  })

  test(`12.2′ Overview shows muted passkey-prompt note when passkey_prompt is hidden and user has no passkeys (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account', state => {
      seedAccount(state, { passkeys: false, passkeyPrompt: 'hidden' })
    })
    await expect(page.locator('[data-tid="overview-checkup"]')).toContainText('You can add a passkey here even when there’s no prompt at sign-in.')
    await attachShot(page, info, `account-overview-12-2-${theme}`)
  })

  test(`6.1 Overview: Recent activity expands in place, the spool shows its day, and the phone order holds (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account', state => {
      state.events = Array.from({ length: 26 }, (_, i) => ({
        id: `ev-${i}`,
        kind: i % 2 ? 'password_changed' : 'sign_in',
        device: 'Chrome on macOS',
        place: null,
        detail: { client: 'control', method: 'passkey' },
        at: NOW - 600 - i * 3600
      }))
    })
    const rows = page.locator('[data-tid="activity-row"]')
    await expect(rows).toHaveCount(5)
    await expect(page.locator('[data-tid="overview-signins"]')).toContainText('Chrome on macOS')
    await page.locator('[data-tid="activity-toggle"]').click()
    await expect(rows).toHaveCount(25)
    await page.locator('[data-tid="activity-more"]').click()
    await expect(rows).toHaveCount(26)
    await page.locator('[data-tid="activity-toggle"]').click()
    await expect(rows).toHaveCount(5)

    // The spool names the day it shows and keeps the arrow keys.
    await expect(page.locator('[data-tid="spool-announce"]')).toContainText('3 prints')
    await page.getByRole('group', { name: /Days on the spool/ }).focus()
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('[data-tid="spool-announce"]')).not.toBeEmpty()
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-tid="spool-announce"]')).toContainText('3 prints')

    // Phone: Printers, Security check-up, Printing activity, Recent sign-ins, Recent activity (E04 3.1).
    if ((page.viewportSize()?.width ?? 1440) < 900) {
      const order = await page.evaluate(() => ['overview-printers', 'overview-checkup', 'overview-spool', 'overview-signins', 'overview-activity']
        .map(id => document.querySelector(`[data-tid="${id}"]`)!.getBoundingClientRect().top))
      expect([...order].sort((a, b) => a - b)).toEqual(order)
    }
    await attachShot(page, info, `account-overview-activity-${theme}`)
  })

  test(`6.1 Overview: an account with no printing activity says what to expect (${theme})`, async ({ page }) => {
    await openAccount(page, '/account', state => { state.activity = null })
    await expect(page.locator('[data-tid="overview-spool"]')).toContainText('Activity appears as your printers report it')
    await expect(page.locator('[data-tid="overview-spool"]')).toContainText("Muon3D Print sends each day's printing time")
  })

  test(`6.1″ & 6.5 Printers switches between list and cards view and opens Sharing sheet (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account/printers?view=list')
    await expect(page.locator('.prs-crumb')).toHaveCount(0)
    await expect(page.locator('[data-tid="missing-printer"]')).toHaveAttribute('href', 'https://control.muon3d.com/?findPrinter=1')
    await expect(page.locator('[data-tid="printers-list-view"]')).toBeVisible()
    await attachShot(page, info, `account-printers-list-${theme}`)

    // Switch to Cards view
    await page.getByRole('radio', { name: 'Cards' }).click()
    await expect(page.locator('[data-tid="printer-card"]').first()).toBeVisible()
    await attachShot(page, info, `account-printers-cards-${theme}`)

    // Open the Sharing sheet for an owned printer
    await page.locator('[data-tid="printer-manage-sharing"]').first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('dialog')).toContainText('Share ')
    await page.keyboard.press('Escape')
  })

  test(`6.2 Sign-in & security lists passkeys, methods and Signed in with (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account/security', state => { state.emailLinks = undefined })
    await expect(page.locator('[data-tid="security-methods"]')).not.toContainText('Unavailable')
    await expect(page.locator('[data-tid="passkey-card"]')).toHaveCount(2)
    await expect(page.locator('[data-tid="security-methods"]')).toContainText('Two-step verification')
    await expect(page.locator('[data-tid="email-links-switch"]')).toHaveCount(0)
    await attachShot(page, info, `account-security-${theme}`)
  })

  test(`6.2 Emailed links on an account that offers the setting (${theme})`, async ({ page }) => {
    const state = await openAccount(page, '/account/security')
    const toggle = page.getByRole('switch', { name: 'Emailed sign-in links' })
    await expect(toggle).toBeChecked()
    await expect(toggle).toBeEnabled()
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    expect(state.emailLinks).toBe(false)
    await page.reload()
    await expect(toggle).not.toBeChecked()
    await toggle.click()
    await expect(toggle).toBeChecked()
    expect(state.emailLinks).toBe(true)
  })

  test(`6.3 Devices & sessions lists This device and other devices (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account/sessions')
    await expect(page.locator('[data-tid="sessions-card"]')).toContainText('This device')
    await expect(page.locator('[data-tid="sessions-card"]')).toContainText('iPhone')
    await attachShot(page, info, `account-sessions-${theme}`)
  })

  test(`6.4a & 6.4b Connected apps hides first-party Muon3D apps and shows empty state after disconnect (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account/apps')
    await expect(page.getByText('Muon3D Fluidd')).toHaveCount(0)
    await expect(page.getByText('Muon3D Slicer')).toHaveCount(0)
    await expect(page.getByText('Home Assistant')).toBeVisible()
    await attachShot(page, info, `account-apps-${theme}`)

    // Disconnect and verify 6.4b empty state
    await page.locator('[data-tid="app-disconnect-btn"]').first().click()
    await page.locator('[data-tid="confirm-disconnect-app"]').click()
    await expect(page.locator('[data-tid="apps-coming-soon"]')).toBeVisible()
    await attachShot(page, info, `account-apps-empty-${theme}`)
  })

  test(`6.6 Privacy & data shows switches, download and red danger zone (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account/privacy')
    await expect(page.locator('[data-tid="privacy-download-card"]')).toBeVisible()
    await expect(page.locator('[data-tid="privacy-delete-card"]')).toBeVisible()
    await attachShot(page, info, `account-privacy-${theme}`)
  })

  test(`Profile, Notifications and Sign out via /logout (${theme})`, async ({ page }, info) => {
    const state = await openAccount(page, '/account/profile')
    await expect(page.getByText('Jack Wilson').first()).toBeVisible()
    await attachShot(page, info, `account-profile-${theme}`)

    await page.goto('/account/notifications')
    await expect(page.getByText('Sign-in alerts')).toBeVisible()
    await attachShot(page, info, `account-notifications-${theme}`)

    await page.locator('[data-tid="account"]:visible').first().click()
    await page.locator('[data-tid="account-sign-out"]:visible').first().click()
    await expect(page).toHaveURL(/\/signin/)
    expect(state.loggedOut).toBe(1)
  })
})

forEachTheme(() => {
  test('6.2 confirms before the device prompt on a stale session', async ({ page }) => {
    const authenticator = await addVirtualAuthenticator(page)
    try {
      const state = await openAccount(page, '/account/security', state => {
        state.signedInAt = new Date(Date.now() - 601000).toISOString()
      })
      await page.locator('[data-tid="passkey-add"]').click()
      const passwordStep = page.getByRole('dialog', { name: 'Verify your identity', exact: true })
      const prompt = page.getByRole('dialog', { name: 'Enter your authenticator code', exact: true })
      await passwordStep.locator('[data-tid="reauth-password"]').click()
      await passwordStep.getByLabel('Password', { exact: true }).fill(state.signedIn!.password)
      await expect(passwordStep.locator('.code-boxes')).toHaveCount(0)
      await passwordStep.getByRole('button', { name: 'Continue' }).click()
      await expect(prompt.getByText('Authenticator code', { exact: true })).toBeVisible()
      await prompt.getByLabel('Digit 1 of 6').pressSequentially('123456')
      expect(state.seen).not.toContain('POST /v1/me/passkeys')
      await prompt.getByRole('button', { name: 'Continue' }).click()
      await expect(page.locator('[data-tid="passkey-added"]')).toBeVisible()
      expect(state.signedIn!.passkeys).toHaveLength(3)
      expect(state.seen.filter(call => call === 'POST /v1/me/passkeys')).toHaveLength(1)
      expect(state.seen.indexOf('POST /v1/auth/mfa')).toBeGreaterThan(-1)
      expect(state.seen.filter(call => call === 'POST /v1/me/passkeys/options')).toHaveLength(1)
      await expect(page.getByText(/HTTP 403/)).toHaveCount(0)
    } finally {
      await authenticator.remove()
    }
  })

  test('6.2 checks a requested staff code before creating a device credential', async ({ page }) => {
    const authenticator = await addVirtualAuthenticator(page)
    try {
      const state = await openAccount(page, '/account/security', state => {
        Object.assign(state.signedIn!, { staff: true, passkeys: [] })
      })
      const requests: unknown[] = []
      await page.route('/v1/me/passkeys/options', route => {
        const body = route.request().postData()
        requests.push(body && JSON.parse(body))
        if (!body) return route.fulfill({ json: { needs: ['code'] } })
        return route.fulfill({ status: 403, json: { reauth_required: true, error: 'enter a current code from your authenticator app' } })
      })
      await page.locator('[data-tid="passkey-add"]').click()
      const passwordStep = page.getByRole('dialog', { name: 'Verify your identity', exact: true })
      const prompt = page.getByRole('dialog', { name: 'Enter your authenticator code', exact: true })
      const next = prompt.getByRole('button', { name: 'Continue' })
      const first = prompt.getByLabel('Digit 1 of 6')
      await passwordStep.getByLabel('Password', { exact: true }).fill(state.signedIn!.password)
      await passwordStep.getByRole('button', { name: 'Continue' }).click()
      await first.pressSequentially('123456')
      await next.click()
      await expect(prompt.getByText(/save your first staff passkey/i)).toBeVisible()
      await first.pressSequentially('000000')
      await next.click()
      await expect(page.getByText('Use a new authenticator code or an unused recovery code and try again.', { exact: true })).toBeVisible()
      // First on the page session, before the dialog; then on the confirmation session.
      expect(requests).toEqual([null, null, { code: '000000' }])
      expect(state.seen).not.toContain('POST /v1/me/passkeys')
      expect((await authenticator.cdp.send('WebAuthn.getCredentials', { authenticatorId: authenticator.authenticatorId })).credentials).toHaveLength(0)
    } finally {
      await authenticator.remove()
    }
  })

  test('6.2 expired first staff passkey confirmation stays on Security', async ({ page }) => {
    const authenticator = await addVirtualAuthenticator(page)
    try {
      const state = await openAccount(page, '/account/security', state => {
        Object.assign(state.signedIn!, { staff: true, passkeys: [] })
      })
      await page.locator('[data-tid="passkey-add"]').click()
      const passwordStep = page.getByRole('dialog', { name: 'Verify your identity', exact: true })
      const prompt = page.getByRole('dialog', { name: 'Enter your authenticator code', exact: true })
      const password = passwordStep.getByLabel('Password', { exact: true })
      const next = prompt.getByRole('button', { name: 'Continue' })
      const first = prompt.getByLabel('Digit 1 of 6')
      await password.fill(state.signedIn!.password)
      await passwordStep.getByRole('button', { name: 'Continue' }).click()
      await expect(first).toHaveAttribute('maxlength', '6')
      await expect(prompt.getByLabel('Digit 2 of 6')).toHaveAttribute('maxlength', '1')
      await first.pressSequentially('123456')
      await next.click()
      await expect(prompt.getByText(/save your first staff passkey/i)).toBeVisible()
      expect(state.seen).not.toContain('POST /v1/me/passkeys')
      expect((await authenticator.cdp.send('WebAuthn.getCredentials', { authenticatorId: authenticator.authenticatorId })).credentials).toHaveLength(0)
      state.confirmationAt = Date.now() - 601000
      await first.pressSequentially('123456')
      await next.click()
      await expect(passwordStep.getByText(/Confirmation expired/)).toBeVisible()
      await expect(password).toHaveValue('')
      await passwordStep.getByRole('button', { name: 'Cancel' }).click()
      await expect(page).toHaveURL(/\/account\/security$/)
      await expect(page.locator('[data-tid="passkey-add"]')).toBeEnabled()
      expect(state.signedIn!.passkeys).toHaveLength(0)
    } finally {
      await authenticator.remove()
    }
  })

  test('6.3 ending other sessions asks first and leaves this device signed in', async ({ page }) => {
    const state = await openAccount(page, '/account/sessions')
    await page.locator('[data-tid="sign-out-everywhere-btn"]').click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    expect(state.sessions).toHaveLength(3)
    await page.locator('[data-tid="sign-out-everywhere-btn"]').click()
    await page.locator('[data-tid="confirm-sign-out-everywhere"]').click()
    await expect(page.locator('[data-tid="session-row"]')).toHaveCount(1)
    expect(state.sessions.map(s => s.id)).toEqual(['ses-1'])
  })

  for (const [query, expected] of [['?export=linked', 'linked'], ['', 'newest']]) {
    test(`6.6 downloads the ${expected} ready ZIP after confirmation`, async ({ page }) => {
      const state = await openAccount(page, '/account/privacy' + query, state => {
        state.exports = [
          { id: 'building', status: 'building' },
          { id: 'newest', status: 'ready' },
          { id: 'linked', status: 'ready' }
        ]
      })
      const zip = Buffer.from([80, 75, 3, 4, 0, 255, 128])
      const requests: unknown[] = []
      await page.route(`**/v1/me/exports/${expected}/download`, route => {
        const request = route.request()
        expect(request.method()).toBe('POST')
        expect(state.validAccess.has(request.headers().authorization?.replace(/^Bearer /, ''))).toBe(true)
        requests.push(request.postDataJSON())
        if (requests.length === 1) {
          return route.fulfill({ status: 403, contentType: 'application/problem+json', json: { reauth_required: true } })
        }
        return route.fulfill({ contentType: 'application/zip', body: zip })
      })
      await expect(page.locator('[data-tid="privacy-request-download"]')).toBeDisabled()
      await page.getByRole('button', { name: 'Download ZIP' }).click()
      await page.locator('[data-tid="reauth-password"]').click()
      await page.locator('#acct-reauth-password').fill('fixture-password')
      await page.getByRole('button', { name: 'Continue' }).click()
      await expect(page.getByRole('group', { name: /Authenticator code/ }).locator('input')).toHaveCount(6)
      await page.getByLabel('Digit 1 of 6').pressSequentially('123456')
      const saved = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Continue' }).click()
      const file = await saved
      expect(file.suggestedFilename()).toBe('muon3d-export.zip')
      expect(await readFile(await file.path())).toEqual(zip)
      expect(requests).toEqual([{}, { password: 'fixture-password', code: '123456' }])
    })
  }

  test('6.6 a copy exhausted after page load can be replaced', async ({ page }) => {
    await openAccount(page, '/account/privacy', state => {
      state.exports = [{ id: 'used', status: 'ready' }]
    })
    await page.route('**/v1/me/exports/used/download', route => route.fulfill({
      status: 410, contentType: 'application/problem+json', json: { title: 'Download limit reached' }
    }))
    await page.getByRole('button', { name: 'Download ZIP' }).click()
    await expect(page.locator('[data-tid="privacy-export-status"]')).toContainText('no longer available')
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Request download' })).toBeEnabled()
  })

  test('6.6 an expired email never downloads a different ready copy', async ({ page }) => {
    await openAccount(page, '/account/privacy?export=old', state => {
      state.exports = [{ id: 'new', status: 'ready' }, { id: 'old', status: 'expired' }]
    })
    await expect(page.locator('[data-tid="privacy-export-status"]')).toContainText('expired')
    await expect(page.getByRole('button', { name: 'Download ZIP' })).toHaveCount(0)
  })

  test('6.6 export reports progress and deletion requires confirmation', async ({ page }) => {
    const state = await openAccount(page, '/account/privacy')
    await page.locator('[data-tid="privacy-request-download"]').click()
    await expect(page.locator('[data-tid="privacy-export-status"]')).toContainText('Preparing your download')
    expect(state.exports).toHaveLength(1)
    await page.locator('[data-tid="privacy-delete-btn"]').click()
    const submit = page.locator('[data-tid="delete-confirm-submit"]')
    await expect(submit).toBeDisabled()
    await page.locator('[data-tid="delete-confirm-checkbox"]').check()
    await expect(submit).toBeEnabled()
    await page.getByRole('button', { name: 'Cancel' }).click()
    expect(state.signedIn?.deletion).toBeFalsy()
    await page.locator('[data-tid="privacy-delete-btn"]').click()
    await page.locator('[data-tid="delete-confirm-checkbox"]').check()
    await submit.click()
    await expect.poll(() => state.seen).toContain('DELETE /v1/me')
    expect(state.signedIn?.deletion?.delete_after).toBeGreaterThan(0)
  })

  test('Notifications saves sharing alerts for the signed-in account', async ({ page }) => {
    const state = await openAccount(page, '/account/notifications')
    const shared = page.getByRole('switch', { name: 'Shared printers email' })
    await expect(shared).toHaveAttribute('aria-checked', 'true')
    await shared.click()
    await expect.poll(() => state.preferences.email_shared_with_you).toBe(false)
    await page.reload()
    await expect(shared).toHaveAttribute('aria-checked', 'false')
  })

  test('6.7 token sheet frame and layout probe', async ({ page }, info) => {
    await openAccount(page, '/account/tokens')
    const make = page.locator('[data-tid="tokens-make"]')
    await expect(make).toBeEnabled()
    await make.focus()
    const probe = await make.evaluate(async button => {
      const start = performance.now()
      if (!(button instanceof HTMLButtonElement)) throw new Error('Expected a button')
      button.click()
      const frame = () => new Promise<number>(resolve => requestAnimationFrame(() => resolve(performance.now() - start)))
      const firstFrameMs = await frame()
      const secondFrameMs = await frame()
      return { firstFrameMs, secondFrameMs, viewport: window.innerWidth }
    })
    await info.attach('token-sheet-frames', { body: JSON.stringify(probe), contentType: 'application/json' })
    const sheet = page.getByRole('dialog', { name: 'Create a token' })
    await expect(sheet.getByPlaceholder('For example, Print queue bot')).toBeFocused()
    const bounds = await sheet.boundingBox()
    expect(bounds).not.toBeNull()
    expect(Math.abs(bounds!.x + bounds!.width - probe.viewport)).toBeLessThanOrEqual(1)
    await expect(sheet.locator('.a-sheet__footer')).toBeInViewport({ ratio: 1 })
    await attachShot(page, info, 'token-sheet')
    const body = sheet.locator('.a-sheet__body')
    expect(await body.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await body.evaluate(el => { el.scrollTop = el.scrollHeight })
    await expect(sheet.locator('[data-tid="tokens-summary"]')).toBeInViewport()
    await expect(sheet.locator('.a-sheet__footer')).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
    await expect(make).toBeFocused()
  })

  test('the suite selector supports the keyboard and the banner opens presets', async ({ page }, info) => {
    await openAccount(page, '/account/profile')
    const selector = page.locator('[data-tid="suite-selector"]')
    await selector.press('ArrowDown')
    const menu = page.locator('[data-tid="suite-menu"]')
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    await expect(menu.getByRole('menuitem')).toHaveCount(6)
    await expect(menu.locator('.suite-menu__name')).toHaveText(['Print', 'Discover', 'Design', 'Slicer', 'Phone app', 'Store'])
    await page.keyboard.press('Escape')
    await expect(selector).toBeFocused()
    const banner = page.getByRole('button', { name: 'Change profile banner' })
    await expect(banner).toBeEnabled()
    await banner.hover({ position: { x: 24, y: 24 } })
    await expect(banner.locator('svg')).toHaveCSS('opacity', '1')
    await banner.click({ position: { x: 24, y: 24 } })
    const dialog = page.getByRole('dialog', { name: 'Change profile banner' })
    const presets = dialog.locator('[data-tid="image-preset"]')
    await expect(presets.first()).toBeFocused()
    await expect.poll(() => presets.locator('img').evaluateAll(list => list.filter(img => (img as HTMLImageElement).naturalWidth > 0).length)).toBe(6)
    await attachShot(page, info, 'banner-presets')
    await presets.first().click()
    await expect(dialog.getByRole('img', { name: 'Cropped preview' })).toHaveAttribute('width', '1200')
    await page.keyboard.press('Escape')
    await expect(banner).toBeFocused()
  })

  test('6.7 creates a token and dismisses the only secret view', async ({ page }) => {
    await openAccount(page, '/account/tokens')
    await page.locator('[data-tid="tokens-make"]').click()
    await page.locator('[data-tid="tokens-name"]').fill('Workshop dashboard')
    await page.locator('[data-tid="tokens-create"]').click()
    await expect(page.locator('[data-tid="tokens-secret"]')).toHaveText('fixture-shown-once')
    await page.locator('[data-tid="tokens-done"]').click()
    await expect(page.locator('[data-tid="token-row"]')).toContainText('Workshop dashboard')
    await expect(page.locator('body')).not.toContainText('fixture-shown-once')
  })

  test('2.9b/c previews and saves a private picture and banner', async ({ page }) => {
    const state = await openAccount(page, '/account/profile')
    const buffer = await page.locator('[data-tid="account-band-avatar"]').screenshot()
    for (const kind of ['picture', 'banner']) {
      const edit = page.getByRole('button', { name: 'Change profile ' + kind })
      await expect(edit).toBeEnabled()
      await page.keyboard.press('Tab')
      await edit.focus()
      await expect(edit.locator('svg')).toHaveCSS('opacity', '1')
      await edit.press('Enter')
      await expect(page.getByText(/JPEG, PNG or WebP up to 8 MB/)).toBeVisible()
      await expect(page.locator('[data-tid="image-preset"]')).toHaveCount(6)
      await page.getByLabel('Choose Profile ' + kind).setInputFiles({ name: 'image.png', mimeType: 'image/png', buffer })
      const dialog = page.getByRole('dialog')
      await expect(dialog.getByRole('img')).toBeVisible()
      await dialog.getByRole('slider', { name: 'Zoom' }).press('ArrowRight')
      await expect(dialog.getByRole('slider', { name: 'Zoom' })).toHaveValue('1.01')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(dialog).toHaveCount(0)
      expect(state.uiPreferences[kind]).toMatch(/^data:image\/jpeg;base64,/)
    }
    await page.reload()
    await expect(page.locator('[data-tid="account-band"] img[src^="data:image/jpeg"]')).toHaveCount(2)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  })
})
