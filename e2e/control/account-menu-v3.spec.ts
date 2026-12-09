/**
 * V3-SPEC §1.5 "Control's top-right menu" (frames 2.8 signed-out & 2.9 signed-in).
 *
 * Runs on both desktop (1440×900) and phone (390×844) in dark and light themes,
 * checking item order, theme 3-way pill, Muon app QR reveal, staff visibility,
 * locked cloud actions when signed out, and sign-out, while attaching screenshots.
 */
import type { Page, TestInfo } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance, type Theme } from '../theme'

const THEMES: Theme[] = ['dark', 'light']

async function attachShot (page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const path = info.outputPath(`${name}.png`)
  await page.screenshot({ path, animations: 'disabled', scale: 'css' })
  await info.attach(name, { path, contentType: 'image/png' })
}

async function openSignedInMenu (page: Page, isMobile: boolean) {
  if (isMobile && await page.getByTestId('tab-more').isVisible()) {
    await page.getByTestId('tab-more').click()
  }
  await page.locator('[data-tid="account"]:visible').first().click()
  await expect(page.getByTestId('account-open').first()).toBeVisible()
}

for (const theme of THEMES) {
  test.describe(`signed out (${theme})`, () => {
    test.use({ signedIn: false })

    test.beforeEach(async ({ page, account, baseURL }) => {
      await useAppearance(page, theme)
      await serveConsoleHere(page, account, new URL(baseURL!).origin)
    })

    test(`2.8 shows Sign in + overflow menu with locked cloud actions (${theme})`, async ({ page, isMobile }, info) => {
      await page.goto('/')
      await ready(page)

      if (isMobile && await page.getByTestId('tab-more').isVisible()) {
        await page.getByTestId('tab-more').click()
      }
      await expect(page.locator('[data-tid="topbar-sign-in"]:visible').first()).toBeVisible()
      await page.locator('[data-tid="account-more"]:visible').first().click()

      const menu = page.getByRole('menu', { name: 'Account', exact: true })
      await expect(menu).toBeVisible()
      await expect(menu.getByTestId('account-menu-signed-out')).toBeVisible()
      await expect(menu.getByTestId('menu-theme')).toBeVisible()
      await expect(menu.getByTestId('menu-share-lock')).toBeVisible()
      await expect(menu.getByTestId('menu-remote-lock')).toBeVisible()
      await expect(menu.getByTestId('account-sign-out')).toHaveCount(0)

      await expectNoA11yViolations(page, { include: '[role="menu"][aria-label="Account"]' })
      await attachShot(page, info, `control-menu-signed-out-${theme}`)
    })

    // KAN-9488: the 2.8 phone bar (Sign in and the overflow) fits inside 390 px, nothing clipped or overflowing.
    test(`2.8 Sign in and the overflow fit inside 390 px on a phone (${theme})`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'phone only')
      await page.goto('/')
      await ready(page)
      const width = page.viewportSize()!.width
      expect(width).toBeLessThanOrEqual(390)
      for (const tid of ['topbar-sign-in', 'account-more']) {
        const box = await page.locator(`[data-tid="${tid}"]:visible`).first().boundingBox()
        expect(box, tid).not.toBeNull()
        expect(box!.x, `${tid} left edge`).toBeGreaterThanOrEqual(0)
        expect(box!.x + box!.width, `${tid} right edge`).toBeLessThanOrEqual(width)
        expect(box!.width, `${tid} is a real target`).toBeGreaterThanOrEqual(28)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    })
  })

  test.describe(`signed in (${theme})`, () => {
    test.use({ signedIn: true })

    test.beforeEach(async ({ page, account, baseURL }) => {
      await useAppearance(page, theme)
      await serveConsoleHere(page, account, new URL(baseURL!).origin)
    })

    test(`2.9 shows full menu in §1.5 order, theme pill, Muon app QR, and account link (${theme})`, async ({ page, account, isMobile }, info) => {
      account.staffRole = 'admin'
      await page.goto('/')
      await ready(page)

      await openSignedInMenu(page, isMobile)
      const menu = page.getByRole('menu', { name: 'Account', exact: true })
      await expect(menu.getByTestId('account-menu-header')).toBeVisible()
      await expect(menu.getByTestId('account-open')).toContainText('Manage your MUON3D account')
      await expect(menu.getByTestId('menu-theme')).toBeVisible()
      await expect(menu.getByTestId('menu-units')).toBeVisible()
      await expect(menu.getByTestId('menu-language')).toBeVisible()
      await expect(menu.getByTestId('menu-add-printer')).toBeVisible()
      await expect(menu.getByTestId('menu-share-printers')).toBeVisible()
      await expect(menu.getByTestId('menu-remote-access')).toBeVisible()
      await expect(menu.getByTestId('account-library')).toBeVisible()
      await expect(menu.getByTestId('menu-slicer')).toBeVisible()
      await expect(menu.getByTestId('menu-muon-app')).toBeVisible()
      await expect(menu.getByTestId('menu-help')).toBeVisible()
      await expect(menu.getByTestId('account-keys')).toBeVisible()
      await expect(menu.getByTestId('account-staff-group')).toBeVisible()
      await expect(menu.getByTestId('account-sign-out')).toBeVisible()

      // Order check on rendered menu text
      const text = (await menu.textContent()) ?? ''
      const expectedOrder = [
        'Manage your MUON3D account',
        'Theme',
        'Units',
        'Language',
        'Printers',
        'Add a printer',
        'Share printers',
        'Remote access',
        'Apps',
        'Library',
        'Slicer',
        'Muon app',
        'Help',
        'Help centre',
        'Keyboard shortcuts',
        'Muon3D staff',
        'Sign out'
      ]
      let pos = -1
      for (const label of expectedOrder) {
        const next = text.indexOf(label)
        expect(next, `expected "${label}" in menu`).toBeGreaterThan(pos)
        pos = next
      }

      await expectNoA11yViolations(page, { include: '[role="menu"][aria-label="Account"]' })
      await attachShot(page, info, `control-menu-signed-in-${theme}`)

      // Muon app QR reveal: hovering the row reveals it (by design), clicking toggles it shut.
      // A plain click lands the mouse on the row first, so the hover-open and the click-toggle cancel out.
      await menu.getByTestId('menu-muon-app').hover()
      await expect(menu.getByTestId('menu-muon-app-qr')).toBeVisible()
      await attachShot(page, info, `control-menu-muon-qr-${theme}`)
      await menu.getByTestId('menu-muon-app').click()
      await expect(menu.getByTestId('menu-muon-app-qr')).toHaveCount(0)

      // Theme 3-way toggle switches between dark and light live
      const targetTheme = theme === 'dark' ? 'light' : 'dark'
      await menu.getByTestId(`menu-theme-${targetTheme}`).click()
      // Control carries its theme as the v-application class; html[data-theme] is the accounts app's alone.
      await expect(page.locator('.v-application')).toHaveClass(new RegExp(`theme--${targetTheme}`))
    })
  })
}
