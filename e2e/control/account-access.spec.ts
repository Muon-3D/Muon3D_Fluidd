/** Even before central sign-in is enabled, Account belongs to the accounts host.
 * The destination's navigation, sharing sheet and printer list are covered in accounts-host/account-pages. */
import { test, expect, PRINTER } from '../fixtures'

test.use({ signedIn: true })
for (const [path, suffix] of [
  ['/account', ''],
  [`${PRINTER}/account/printers?view=list`, '/printers?view=list'],
  ['/account/profile?return=https%3A%2F%2Flibrary.muon3d.com', '/profile?return=https%3A%2F%2Flibrary.muon3d.com'],
  ['/account/tokens', '/tokens'],
  ['/account/notifications', '/notifications']
]) {
  test(`${path} leaves the printer frame and opens Accounts`, async ({ page }) => {
    const target = 'https://accounts.muon3d.com/account' + suffix
    await page.route('https://accounts.muon3d.com/account**', route => route.fulfill({ contentType: 'text/html', body: '<main>Accounts</main>' }))
    await page.goto(path)
    await expect(page).toHaveURL(target)
    await expect(page.locator('main')).toHaveText('Accounts')
    await expect(page.getByTestId('account-page')).toHaveCount(0)
    await expect(page.locator('.app-rail')).toHaveCount(0)
  })
}
