/**
 * V3-SPEC §6 "Your MUON3D account" (frames 6.1–6.7, 12.2′) served on accounts.muon3d.com.
 *
 * Runs on both host-desktop (1440×900) and host-phone (390×844) in dark and light themes
 * via `forEachTheme` (which verifies theme tokens and axe accessibility on every test),
 * capturing full-page screenshots for visual review.
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { forEachTheme } from './themes'

const NOW = 1_796_000_000

function seedAccount (state: AccountsFake, overrides: { passkeys?: boolean, passkeyPrompt?: 'show' | 'hidden', apps?: boolean } = {}) {
  const withPasskeys = overrides.passkeys !== false
  const withApps = overrides.apps !== false

  const user = {
    email: 'jack@muon3d.com',
    name: 'Jack Wilson',
    password: 'fixture-password',
    twoStep: true,
    verified: true,
    created_at: 1_735_689_600,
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
    { client_id: 'fluidd', name: 'Muon3D Control', scopes: ['printers:read'], first_party: true, approved_at: NOW - 86_400 * 100 },
    { client_id: 'slicer', name: 'Muon3D Slicer', scopes: ['printers:read'], approved_at: NOW - 86_400 * 100 },
    ...(withApps
      ? [
          { client_id: 'home-assistant', name: 'Home Assistant', scopes: ['printers:read', 'printers:camera'], approved_at: NOW - 86_400 * 14, last_used_at: NOW - 1800 }
        ]
      : [])
  ]

  state.activity = {
    days: [
      { day: '2026-12-07', print_seconds: 14_400, prints: 3, by_printer: [{ printer_id: 'prn-1', print_seconds: 14_400, prints: 3 }] },
      { day: '2026-12-06', print_seconds: 7_200, prints: 1, by_printer: [{ printer_id: 'prn-1', print_seconds: 7_200, prints: 1 }] }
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
    await expect(page.locator('[data-tid="overview-checkup"]')).toContainText('Not now')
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
    await expect(page.locator('[data-tid="overview-spool"]')).toContainText("Control sends each day's printing time")
  })

  test(`6.1″ & 6.5 Printers switches between list and cards view and opens Sharing sheet (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account/printers?view=list')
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
    await openAccount(page, '/account/security')
    await expect(page.locator('[data-tid="passkey-card"]')).toHaveCount(2)
    await expect(page.locator('[data-tid="security-methods"]')).toContainText('Two-step verification')
    await expect(page.getByRole('switch', { name: 'Emailed sign-in links' })).toBeChecked()
    await attachShot(page, info, `account-security-${theme}`)
  })

  test(`6.3 Devices & sessions lists This device and other devices (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account/sessions')
    await expect(page.locator('[data-tid="sessions-card"]')).toContainText('This device')
    await expect(page.locator('[data-tid="sessions-card"]')).toContainText('iPhone')
    await attachShot(page, info, `account-sessions-${theme}`)
  })

  test(`6.4a & 6.4b Connected apps hides first-party Muon3D apps and shows empty state after disconnect (${theme})`, async ({ page }, info) => {
    await openAccount(page, '/account/apps')
    await expect(page.getByText('Muon3D Control')).toHaveCount(0)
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

    await page.locator('[data-tid="account-avatar-menu"]:visible').first().click()
    await page.locator('[data-tid="account-sign-out"]:visible').first().click()
    await expect(page).toHaveURL(/\/signin/)
    expect(state.loggedOut).toBe(1)
  })
})

test('6.2 requires a fresh passkey before each security change', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.credentials, 'get', { value: async () => ({
      id: 'pk-1', rawId: new ArrayBuffer(1), type: 'public-key',
      response: { clientDataJSON: new ArrayBuffer(1), signature: new ArrayBuffer(1) }
    }) })
  })
  const state = await openAccount(page, '/account/security', state => {
    state.approvers = [{ id: 'test-device', name: 'Test phone' }]
  })
  const toggle = page.getByRole('switch', { name: 'Emailed sign-in links' })
  const confirm = page.getByRole('button', { name: 'Confirm with passkey' })
  await toggle.click()
  await expect(confirm).toBeVisible()
  await expect(page.locator('#acct-reauth-password')).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(state.seen).not.toContain('PUT /v1/me/sign-in-options')
  await toggle.click()
  await confirm.click()
  await expect(toggle).not.toBeChecked()
  const remove = page.getByRole('button', { name: 'Remove Test phone' })
  page.once('dialog', dialog => dialog.accept())
  await remove.click()
  await expect(confirm).toBeVisible()
  expect(state.approvers).toHaveLength(1)
  await confirm.click()
  await expect(remove).toHaveCount(0)
  expect(state.seen.filter(path => path === 'POST /v1/me/reauth/passkey')).toHaveLength(2)
})

test('6.2 signed-out recovery codes stay visible until saved', async ({ page }) => {
  await openAccount(page, '/account/security', state => seedAccount(state, { passkeys: false }))
  await page.route('**/v1/me/totp/recovery-codes', route => route.fulfill({ json: {
    ok: true, signed_out: true, recovery_codes: ['TEST-CODE']
  } }))
  await page.locator('[data-tid="twostep-btn"]').click()
  await page.getByRole('button', { name: 'New recovery codes' }).click()
  await expect(page.getByText('TEST-CODE')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('TEST-CODE')).toBeVisible()
  await page.getByRole('button', { name: "I've saved them" }).click()
  await expect(page.getByText('TEST-CODE')).toHaveCount(0)
})

test('6.2 shows a local QR and setup key for authenticator enrollment', async ({ page }) => {
  await openAccount(page, '/account/security', state => {
    seedAccount(state, { passkeys: false })
    state.accounts[0].twoStep = false
  })
  await page.route('**/v1/me/totp', route => route.fulfill({ json: {
    secret: 'TESTKEY', otpauth_url: 'otpauth://totp/test?secret=TESTKEY'
  } }))
  await page.getByRole('button', { name: 'Turn on', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('TESTKEY')).toBeVisible()
  await expect(dialog.locator('canvas')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('TESTKEY')).toHaveCount(0)
})
