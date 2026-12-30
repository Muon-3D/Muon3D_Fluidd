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
  test('opens the sign-in card and Settings without sharing or product rows', async ({ page }) => {
    await visit(page)
    await expect(page.getByTestId('account')).toHaveCount(0)
    await visible(page, 'topbar-more').click()
    const menu = page.getByTestId('signed-out-menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByTestId('signin-card')).toContainText('Sign in to reach your printers from anywhere and share them')
    await expect(menu.getByTestId('menu-sign-in')).toHaveText('Sign in')
    await expect(menu.getByTestId('menu-create-account')).toHaveText('Create account')
    await expect(menu.getByTestId('account-settings')).toHaveAttribute('aria-expanded', 'false')
    for (const id of ['menu-share', 'menu-library', 'menu-app', 'menu-theme']) await expect(menu.getByTestId(id)).toHaveCount(0)
    await expect(menu.getByTestId('account-sign-out')).toHaveCount(0)
    await expect(menu.getByTestId('account-staff-group')).toHaveCount(0)
  })

  test('the rows with no backend yet are not rendered (KAN-9519)', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    await expect(page.getByTestId('signed-out-menu')).toBeVisible()
    for (const id of ['menu-remote', 'menu-units', 'menu-language', 'menu-slicer', 'menu-report', 'menu-whatsnew']) await expect(page.getByTestId(id)).toHaveCount(0)
  })

  test('Settings includes Help centre and keyboard shortcuts', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    await page.getByTestId('account-settings').click()
    await expect(page.getByTestId('menu-help')).toHaveAttribute('target', '_blank')
    await expect(page.getByTestId('account-keys')).toContainText('?')
  })

  test('the Theme pill changes the theme and the menu stays open on the chosen pill (KAN-9887)', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    await page.getByTestId('account-settings').click()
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
    await page.getByTestId('account-settings').click()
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
    await page.getByTestId('account-settings').click()
    await page.getByTestId('menu-theme-light').click()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('signed-out-menu')).toBeHidden()
    await visible(page, 'topbar-more').click()
    await page.getByTestId('account-settings').click()
    await expect(page.getByTestId('menu-theme-light')).toHaveAttribute('aria-checked', 'true')
  })

  for (const how of ['click', 'Enter'] as const) {
    test(`Help centre opens a new tab and closes the menu (${how})`, async ({ page }) => {
      await visit(page)
      await visible(page, 'topbar-more').click()
      await page.getByTestId('account-settings').click()
      const help = page.getByTestId('menu-help')
      await expectNewTab(page, 'https://muon3d.com/docs', () => how === 'click' ? help.click() : help.press('Enter'))
      await expect(page.getByTestId('signed-out-menu')).toBeHidden()
    })
  }

  test('Create account opens the dialog on sign-up', async ({ page }) => {
    await visit(page)
    await visible(page, 'topbar-more').click()
    await page.getByTestId('menu-create-account').click()
    await expect(page.getByRole('dialog')).toContainText('Create your Muon3D account')
  })
})

test.describe('2.9 the avatar menu, signed in', () => {
  test.use({ signedIn: true })
  test.beforeEach(async ({ page, account, baseURL }) => {
    account.staffRole = null
    await serveConsoleHere(page, account, new URL(baseURL!).origin)
  })

  async function openMenu (page: Page) {
    await visit(page, '/settings/appearance')
    await visible(page, 'account').click()
    await expect(page.getByTestId('account-card').first()).toBeVisible()
  }

  test('the header card, Settings and Sign out when there are no printers', async ({ page }) => {
    await openMenu(page)
    const card = page.getByTestId('account-card')
    await expect(card).toContainText('@')
    await expect(card.getByTestId('account-open')).toBeHidden()
    await expect(page.getByTestId('account-profile')).toHaveText('My account')
    await expect(page.getByTestId('account-models')).toHaveAttribute('href', 'https://library.muon3d.com/library/all')
    await expect(page.getByTestId('account-printers')).toHaveAttribute('href', 'https://control.muon3d.com/')
    await expect(page.getByTestId('menu-theme')).toBeVisible()
    for (const id of ['menu-share', 'menu-remote', 'menu-app', 'menu-library', 'account-forget-device']) await expect(page.getByTestId(id)).toHaveCount(0)
    await page.getByTestId('account-settings').click()
    const theme = page.getByTestId('menu-theme').getByRole('group', { name: 'Theme' })
    await expect(theme.getByRole('menuitemradio')).toHaveCount(3)
    await expect(theme.getByRole('menuitemradio', { checked: true })).toHaveCount(1)
    const menu = page.locator('.acct-menu')
    await expect(menu.getByTestId('account-sign-out')).toHaveText(/^\s*Sign out\s*$/)
    await expect(menu.getByTestId('account-forget-device')).toContainText('Sign out and forget this device')
    await expect(page.getByTestId('account-library')).toHaveCount(1)
    await expect(page.getByTestId('account-library')).toHaveAttribute('href', 'https://library.muon3d.com/')
    await expect(page.getByTestId('account-library')).toContainText('Your files and projects')
  })

  test('Appearance and the open account menu show the same theme choice', async ({ page }) => {
    await openMenu(page)
    const picker = page.getByTestId('setting-theme-mode')
    for (const [mode, label] of [['light', 'Light'], ['dark', 'Dark'], ['auto', 'As the computer']]) {
      const button = page.getByTestId('menu-theme-' + mode)
      await button.click()
      await expect(button).toBeFocused()
      await expect(picker.getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true')
      await expect(picker.getByRole('radio', { checked: true })).toHaveCount(1)
    }
    await page.keyboard.press('Escape')
    await picker.getByRole('radio', { name: 'Light' }).click()
    await visible(page, 'account').click()
    await expect(page.getByTestId('menu-theme-light')).toHaveAttribute('aria-checked', 'true')
  })

  test('loads and updates the signed-in theme without changing the guest preference', async ({ page, account }) => {
    account.uiPreferences = { mode: 'light', color: '#80d6d1' }
    await page.addInitScript(() => localStorage.setItem('muon3d.appearance', JSON.stringify({ mode: 'dark' })))
    await openMenu(page)
    await page.getByTestId('account-settings').click()
    await expect(page.getByTestId('menu-theme-light')).toHaveAttribute('aria-checked', 'true')
    await page.getByTestId('menu-theme-auto').click()
    await expect.poll(() => account.uiPreferences?.mode).toBe('auto')
    expect(await page.evaluate(() => localStorage.getItem('muon3d.appearance'))).toBe('{"mode":"dark"}')
  })

  test('My account opens a new tab and closes the menu', async ({ page }) => {
    await openMenu(page)
    await expectNewTab(page, 'https://accounts.muon3d.com/account', () => page.getByTestId('account-profile').click())
    await expect(page.getByTestId('account-card')).toBeHidden()
  })

  test('an owner gets one sharing centre for every printer of their own: invite to some, remove, cancel', async ({ page, account }) => {
    account.printers = [
      { id: 'p1', name: 'Elm', model: 'M1', state: 'offline', shared: false },
      { id: 'p2', name: 'Cedar', model: 'M1', state: 'offline', shared: false },
      { id: 'p3', name: 'Theirs', model: 'M1', state: 'offline', shared: true }
    ]
    account.shares.p1 = [{ id: 's1', printer_id: 'p1', email: 'alex@example.test', name: 'Alex', role: 'operator', ends_at: null, created_at: 1 }]
    account.approvals = [{ id: 'r1', kind: 'access_request', printer_id: 'p2', role: 'operator', state: 'pending', requester: { name: 'Kim' }, created_at: 1, expires_at: 4_000_000_000 }] as never
    await openMenu(page)
    await expect(page.getByTestId('menu-share-waiting')).toHaveText('1')
    await page.getByTestId('menu-share').click()
    await expect(page.getByTestId('account-card')).toBeHidden()
    const centre = page.getByTestId('sharing-centre')
    await expect(centre.getByRole('heading', { name: 'Share printers' })).toBeVisible()
    await expect(centre.getByTestId('centre-printer-p1')).toContainText('Alex')
    await expect(centre.getByTestId('centre-printer-p3')).toHaveCount(0)
    await expect(centre.getByTestId('centre-printer-p2')).toContainText('Kim wants to join')
    await centre.getByRole('button', { name: 'Let Kim in to Cedar' }).click()
    await expect(centre.getByTestId('centre-printer-p2')).toContainText('Only you.')

    // Nothing is ticked for you.
    await centre.getByTestId('centre-email').fill('sam@example.test')
    await expect(centre.getByTestId('centre-invite')).toBeDisabled()
    await centre.getByTestId('centre-pick-p2').check()
    await centre.getByTestId('centre-invite').click()
    await expect(centre.getByTestId('centre-message')).toContainText('sam@example.test for Cedar.')
    await expect(centre.getByTestId('centre-printer-p2')).toContainText('sam@example.test')
    await expect(centre.getByTestId('centre-printer-p1')).not.toContainText('sam@example.test')

    await centre.getByRole('button', { name: 'Remove Alex from Elm' }).click()
    await expect(centre.getByTestId('centre-printer-p1')).toContainText('Only you.')
    await centre.getByRole('button', { name: 'Cancel the invite of sam@example.test to Cedar' }).click()
    await expect(centre.getByTestId('centre-printer-p2')).toContainText('Only you.')

    await page.keyboard.press('Escape')
    await expect(centre).toBeHidden()
    await expect(page.getByTestId('account')).toBeFocused()
  })

  test('the centre never says "Only you" when it could not read who has access, and shows a link that is on', async ({ page, account }) => {
    account.printers = [{ id: 'p1', name: 'Elm', model: 'M1', state: 'offline', shared: false }, { id: 'p2', name: 'Cedar', model: 'M1', state: 'offline', shared: false }]
    account.links.p2 = [{ id: 'l1', printer_id: 'p2' }]
    await page.route('**/v1/printers/p1/invites', route => route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { error: 'boom' } }))
    await openMenu(page)
    await page.getByTestId('menu-share').click()
    const centre = page.getByTestId('sharing-centre')
    await expect(centre.getByTestId('centre-printer-p1')).toContainText("Couldn't read who has access.")
    await expect(centre.getByTestId('centre-printer-p1')).not.toContainText('Only you.')
    await expect(centre.getByTestId('centre-printer-p2')).toContainText('Anyone with the link')
    await expect(centre.getByTestId('centre-printer-p2')).not.toContainText('Only you.')
  })

  for (const role of ['admin', 'moderator', null]) {
    test(`no staff products in the account menu for ${role}`, async ({ page, account }) => {
      account.staffRole = role
      await openMenu(page)
      for (const id of ['account-admin', 'account-fleet', 'account-observability']) await expect(page.getByTestId(id)).toHaveCount(0)
    })
  }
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

  test('the Theme pill is there: Light keeps the menu open, ticked, and the page goes light', async ({ page }) => {
    await visit(page, '/settings/appearance')
    await visible(page, 'account').click()
    const pill = page.getByTestId('menu-theme')
    await expect(pill).toBeVisible()
    await expect(page.getByTestId('account-card')).toHaveCount(0)
    await page.getByTestId('menu-theme-dark').click()
    await expect(page.locator('.v-application')).toHaveClass(/theme--dark/)
    await page.getByTestId('menu-theme-light').click()
    await expect(pill).toBeVisible()
    await expect(page.getByTestId('menu-theme-light')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('menu-theme-light')).toBeFocused()
    await expect(page.locator('.v-application')).toHaveClass(/theme--light/)
  })
})
