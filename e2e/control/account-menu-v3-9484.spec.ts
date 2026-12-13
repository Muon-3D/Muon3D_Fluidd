/**
 * KAN-9484 PR B: the account menu rebuilt to storyboard v3, frames 2.8 (signed out) and 2.9 (signed in),
 * and the in-app Library links gone from the rail and the tab bar (the /library route stays, unlinked).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'

test.use({ serviceWorkers: 'block' })

const visible = (page: Page, tid: string) => page.locator(`[data-tid="${tid}"]:visible`).first()

async function visit (page: Page, path = '/') {
  await page.goto(path, { waitUntil: 'commit' })
  await ready(page)
}

// A popup's first document belongs to the new tab. Route it on the context
// before activation so the page event never waits on a live external site.
async function expectNewTab (page: Page, url: string, activate: () => Promise<void>) {
  await page.context().route(url, route => route.fulfill({ contentType: 'text/html', body: '<title>Menu destination</title>' }))
  const [tab] = await Promise.all([page.context().waitForEvent('page'), activate()])
  await expect(tab).toHaveURL(url)
  await expect(tab).toHaveTitle('Menu destination')
  await tab.close()
}

test.describe('2.8 the more menu, signed out', () => {
  test('opens the sign-in card, Theme and the three groups', async ({ page }) => {
    await visit(page)
    await expect(page.getByTestId('account')).toHaveCount(0)
    await visible(page, 'topbar-more').click()
    const menu = page.getByTestId('signed-out-menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByTestId('signin-card')).toContainText('Sign in to reach your printers from anywhere and share them')
    await expect(menu.locator('.acct-signin__text')).toHaveCSS('font-size', '13px')
    await expect(menu.locator('.acct-signin__text')).toHaveCSS('font-weight', '500')
    await expect(menu.getByTestId('menu-sign-in')).toHaveText('Sign in')
    await expect(menu.getByTestId('menu-create-account')).toHaveText('Create account')
    await expect(menu.getByTestId('menu-theme').getByRole('radio')).toHaveCount(3)
    for (const label of ['Printers', 'Apps', 'Help']) await expect(menu.locator('.acct-menu__caps', { hasText: label })).toBeVisible()
    await expect(menu.getByTestId('account-sign-out')).toHaveCount(0)
    await expect(menu.getByTestId('account-staff-group')).toHaveCount(0)
  })

  test('Share printers is a live row: it closes the menu and sets ?share', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    const row = page.getByTestId('menu-share')
    await expect(row).not.toHaveAttribute('aria-disabled', 'true')
    await expect(row.getByTestId('menu-lock')).toBeVisible()
    await row.click()
    await expect(page.getByTestId('signed-out-menu')).toBeHidden()
    await expect(page).toHaveURL(/[?&]share=1/)
  })

  test('shows Language and What’s new while keeping the held and signed-out rows hidden', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    await expect(page.getByTestId('signed-out-menu')).toBeVisible()
    for (const id of ['menu-remote', 'menu-units', 'menu-slicer', 'menu-report']) await expect(page.getByTestId(id)).toHaveCount(0)
    for (const id of ['menu-language', 'menu-whatsnew']) await expect(page.getByTestId(id)).toBeVisible()
  })

  test('Library is an external link; Help centre is external', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    const lib = page.getByTestId('menu-library')
    await expect(lib).toHaveAttribute('href', 'https://library.muon3d.com')
    await expect(lib).toHaveAttribute('target', '_blank')
    await expect(lib).toHaveAttribute('rel', /noopener/)
    await expect(page.getByTestId('menu-help')).toHaveAttribute('target', '_blank')
    await expect(page.getByTestId('account-keys')).toContainText('?')
  })

  test('the Theme pill changes the theme and the menu stays open on the chosen pill (KAN-9887)', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    const menu = page.getByTestId('signed-out-menu')
    await expect(menu).toBeVisible()
    for (const mode of ['light', 'dark', 'auto']) {
      await page.getByTestId(`menu-theme-${mode}`).click()
      await expect(menu).toBeVisible()
      await expect(page.getByTestId(`menu-theme-${mode}`)).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByTestId(`menu-theme-${mode}`)).toBeFocused()
    }
  })

  test('arrow keys on the Theme pill change the theme, keep the menu open and move focus', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    const menu = page.getByTestId('signed-out-menu')
    await page.getByTestId('menu-theme-light').click()
    await page.keyboard.press('ArrowRight')
    await expect(menu).toBeVisible()
    await expect(page.getByTestId('menu-theme-dark')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('menu-theme-dark')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(menu).toBeVisible()
    await expect(page.getByTestId('menu-theme-light')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('menu-theme-light')).toBeFocused()
  })

  test('another row still closes the menu', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    await page.getByTestId('menu-create-account').click()
    await expect(page.getByTestId('signed-out-menu')).toBeHidden()
  })

  test('the chosen theme is still ticked after closing and reopening the menu', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    await page.getByTestId('menu-theme-light').click()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('signed-out-menu')).toBeHidden()
    await visible(page, 'topbar-more').click()
    await expect(page.getByTestId('menu-theme-light')).toHaveAttribute('aria-checked', 'true')
  })

  for (const how of ['click', 'Enter'] as const) {
    for (const [tid, label, url] of [
      ['menu-help', 'Help centre', 'https://muon3d.com/docs'],
      ['menu-library', 'Library', 'https://library.muon3d.com/']
    ] as const) {
      test(`${label} opens a new tab and closes the menu (${how})`, async ({ page }) => {
        await visit(page)
        await visible(page, 'topbar-more').click()
        const menu = page.getByTestId('signed-out-menu')
        await expect(menu).toBeVisible()
        await expectNewTab(page, url, async () => {
          if (how === 'click') await page.getByTestId(tid).click()
          else {
            await page.getByTestId(tid).focus()
            await page.keyboard.press('Enter')
          }
        })
        await expect(menu).toBeHidden()
      })
    }
  }

  test('Create account opens the dialog on sign-up', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    await page.getByTestId('menu-create-account').click()
    await expect(page.getByRole('dialog')).toContainText('Create your Muon3D account')
  })

  test('hovering Muon app shows its QR (a pointer device only)', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no hover on a phone')
    await visit(page)
    await visible(page, 'topbar-more').click()
    await page.getByTestId('menu-app').hover()
    await expect(page.getByTestId('menu-app-qr')).toContainText('Scan to get the Muon app')
  })

  test('at 320px the QR card stays on screen', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a phone has no hover')
    await page.setViewportSize({ width: 320, height: 800 })
    await visit(page)
    await visible(page, 'topbar-more').click()
    await page.getByTestId('menu-app').hover()
    const box = (await page.getByTestId('menu-app-qr').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
  })
})

test.describe('2.9 the avatar menu, signed in', () => {
  test.use({ signedIn: true })
  test.beforeEach(async ({ page, account, baseURL }) => {
    account.staffRole = null
    await serveConsoleHere(page, account, new URL(baseURL!).origin)
  })

  async function openMenu (page: Page) {
    await visit(page, '/account')
    await visible(page, 'account').click()
    await expect(page.getByTestId('account-card').first()).toBeVisible()
  }

  test('the header card, the Printers rows with no lock, and the two sign-out rows', async ({ page }) => {
    await openMenu(page)
    const card = page.getByTestId('account-card')
    await expect(card).toContainText('@')
    await expect(card.getByTestId('account-open')).toContainText('Manage your MUON3D account')
    await expect(page.getByTestId('menu-lock')).toHaveCount(0)
    await expect(page.getByTestId('menu-remote')).toContainText('Not available')
    for (const id of ['menu-units', 'menu-slicer', 'menu-report']) await expect(page.getByTestId(id)).toHaveCount(0)
    for (const id of ['menu-language', 'menu-whatsnew']) await expect(page.getByTestId(id)).toBeVisible()
    await expect(page.getByTestId('menu-theme').getByRole('radio')).toHaveCount(3)
    await expect(page.getByTestId('menu-library')).toHaveAttribute('href', 'https://library.muon3d.com')
    const menu = page.locator('.acct-menu')
    await expect(menu.getByTestId('account-sign-out')).toHaveText(/^\s*Sign out\s*$/)
    await expect(menu.getByTestId('account-forget-device')).toContainText('Sign out and forget this device')
    await expect(page.getByTestId('account-library')).toHaveCount(0)
  })

  test('Manage your MUON3D account opens a new tab and closes the menu', async ({ page }) => {
    await openMenu(page)
    await expectNewTab(page, 'https://accounts.muon3d.com/account', () => page.getByTestId('account-open').click())
    await expect(page.getByTestId('account-card')).toBeHidden()
  })

  test('an admin sees Admin and Fleet, and no Observability row (its link flag is off)', async ({ page, account }) => {
    account.staffRole = 'admin'
    await openMenu(page)
    await expect(page.getByTestId('account-staff-group')).toHaveText('Muon3D staff')
    for (const id of ['account-admin', 'account-fleet']) await expect(page.getByTestId(id)).toBeVisible()
    await expect(page.getByTestId('account-observability')).toHaveCount(0)
  })

  test('a moderator sees Admin only; anyone else sees no staff group', async ({ page, account }) => {
    account.staffRole = 'moderator'
    await openMenu(page)
    await expect(page.getByTestId('account-admin')).toBeVisible()
    await expect(page.getByTestId('account-observability')).toHaveCount(0)
  })

  test('a plain account sees no staff group and no Observability', async ({ page }) => {
    await openMenu(page)
    await expect(page.getByTestId('account-staff-group')).toHaveCount(0)
    await expect(page.getByTestId('account-observability')).toHaveCount(0)
  })
})

test.describe('no Library links in Control', () => {
  test('the rail has no Library entry', async ({ page, open, isMobile }) => {
    test.skip(isMobile, 'the rail is the desktop navigation')
    await open('/')
    await expect(page.getByTestId('rail-all-printers')).toHaveCount(1)
    await expect(page.getByTestId('rail-library')).toHaveCount(0)
  })

  test('the tab bar More sheet has no Library row', async ({ page, open, isMobile }) => {
    test.skip(!isMobile, 'the tab bar is the phone navigation')
    await open('/')
    await page.getByTestId('tab-more').click()
    await expect(page.locator('.app-more').first()).toBeVisible()
    await expect(page.getByTestId('more-library')).toHaveCount(0)
  })

  test('the /library route is still served, unlinked', async ({ page }) => {
    await visit(page, '/library')
    await expect(page).toHaveURL(/\/library/)
  })
})

test.describe('the account menu on a printer\'s own page', () => {
  test.use({ signedIn: true })

  test('the signed-in printer menu shares Light, Dark and Auto and applies the chosen theme', async ({ page }) => {
    await visit(page, '/account')
    await visible(page, 'account').click()
    const menu = page.getByRole('menu', { name: 'Account', exact: true })
    await expect(menu.getByTestId('account-manage')).toBeVisible()
    await expect(menu.getByTestId('account-card')).toHaveCount(0)
    const pill = menu.getByTestId('menu-theme')
    await expect(pill).toBeVisible()
    await expect(pill.getByRole('radio')).toHaveCount(3)
    for (const mode of ['Light', 'Dark', 'Auto']) {
      await expect(pill.getByRole('radio', { name: mode, exact: true })).toBeVisible()
    }
    await page.getByTestId('menu-theme-dark').click()
    await expect(page.locator('.v-application')).toHaveClass(/theme--dark/)
    await page.getByTestId('menu-theme-light').click()
    await expect(pill).toBeVisible()
    await expect(page.getByTestId('menu-theme-light')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('menu-theme-light')).toBeFocused()
    await expect(page.locator('.v-application')).toHaveClass(/theme--light/)
  })
})
