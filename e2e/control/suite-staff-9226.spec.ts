/**
 * KAN-9226: the product selector lists Admin and Fleet for staff, on the same gate as the account
 * menu's "Muon3D staff" group (KAN-5207). Observability stays out until KAN-7213 turns it on.
 */
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { useAppearance } from '../theme'

test.use({ signedIn: true, serviceWorkers: 'block' })

test.beforeEach(async ({ page, account, baseURL }) => {
  await serveConsoleHere(page, account, new URL(baseURL!).origin)
})

const openSuite = async (page: import('@playwright/test').Page) => {
  await page.goto('/')
  await expect(page.getByTestId('account')).toBeVisible()
  await page.getByTestId('suite-selector').click()
  await expect(page.getByTestId('suite-menu')).toBeVisible()
  await expect(page.getByTestId('suite-menu')).toHaveCSS('opacity', '1')
}

test('an admin sees Admin and Fleet under Muon3D staff, after the products; no Observability yet', async ({ page, account }) => {
  account.staffRole = 'admin'
  await openSuite(page)
  await expect(page.getByTestId('suite-staff-group')).toHaveText('Muon3D staff')
  const ids = await page.getByTestId('suite-menu').getByRole('menuitem').evaluateAll(items => items.map(item => item.getAttribute('data-tid')))
  expect(ids).toEqual(['control', 'slicer', 'library', 'store', 'app', 'admin', 'fleet'].map(id => `suite-item-${id}`))
  await expect(page.getByTestId('suite-item-observability')).toHaveCount(0)
})

test('a moderator sees Admin only; anyone else no staff group', async ({ page, account }) => {
  account.staffRole = 'moderator'
  await openSuite(page)
  await expect(page.getByTestId('suite-item-admin')).toBeVisible()
  await expect(page.getByTestId('suite-item-fleet')).toHaveCount(0)
  await page.reload()
  account.staffRole = undefined
  await openSuite(page)
  await expect(page.getByTestId('suite-staff-group')).toHaveCount(0)
  await expect(page.getByTestId('suite-item-admin')).toHaveCount(0)
})

test('Admin opens /admin in this tab; Fleet opens fleet.muon3d.com in a new tab', async ({ page, context, account }) => {
  account.staffRole = 'admin'
  await context.route('https://fleet.muon3d.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Fleet</title>' }))
  await openSuite(page)
  const popup = page.waitForEvent('popup')
  await page.getByTestId('suite-item-fleet').click()
  await expect(await popup).toHaveURL(/^https:\/\/fleet\.muon3d\.com\/?$/)
  await page.getByTestId('suite-selector').click()
  await page.getByTestId('suite-item-admin').click()
  await expect(page).toHaveURL(/\/admin$/)
})

test('light and dark (screenshots with E2E_SUITE_SCREENSHOTS)', async ({ page, account }, info) => {
  account.staffRole = 'admin'
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('about:blank')
    await useAppearance(page, theme)
    await openSuite(page)
    if (process.env.E2E_SUITE_SCREENSHOTS) await page.screenshot({ path: info.outputPath(`${theme}-staff-menu.png`), animations: 'disabled' })
  }
})
