/**
 * KAN-5207: the "Muon3D staff" group in the product selector. An admin sees Admin and Fleet,
 * a moderator sees Admin only, and a normal user, or a console that does not send the
 * field yet, sees no group at all. No passkey prompt decides any of it.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'

test.use({ signedIn: true })

test.beforeEach(async ({ page, account, baseURL }) => {
  await serveConsoleHere(page, account, new URL(baseURL!).origin)
})

const openMenu = async (page: Page, open: (path: string) => Promise<unknown>) => {
  await open('/account')
  await expect(page.getByTestId('account').first()).toBeVisible()
  await page.getByTestId('suite-selector').click()
  await expect(page.getByTestId('suite-menu')).toBeVisible()
}

test('an admin account sees Admin and Fleet; Fleet opens fleet.muon3d.com in a new tab', async ({ page, open, account, context }) => {
  account.staffRole = 'admin'
  await context.route('https://fleet.muon3d.com/', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Fleet</title><p>Fleet</p>' }))
  await openMenu(page, open)
  await expect(page.getByTestId('suite-item-admin')).toBeVisible()
  await expect(page.getByTestId('suite-item-fleet')).toBeVisible()
  await expect(page.getByText('Grafana')).toHaveCount(0)
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page.getByTestId('suite-item-fleet').click()
  ])
  await expect(tab).toHaveURL('https://fleet.muon3d.com/')
  await expect(tab).toHaveTitle('Fleet')
  await tab.close()
  expect(new URL(page.url()).pathname).toBe('/account')
})

test('Admin goes to /admin (Control\'s own page, until admin.muon3d.com is live)', async ({ page, open, account }) => {
  account.staffRole = 'admin'
  await openMenu(page, open)
  await page.getByTestId('suite-item-admin').click()
  await expect(page).toHaveURL(/\/admin$/)
})

test('a moderator sees the group with Admin only: no Fleet, no Grafana', async ({ page, open, account }) => {
  account.staffRole = 'moderator'
  await openMenu(page, open)
  await expect(page.getByTestId('suite-item-admin')).toBeVisible()
  await expect(page.getByTestId('suite-item-fleet')).toHaveCount(0)
  await expect(page.getByText('Grafana')).toHaveCount(0)
})

for (const [label, value] of [['a console without the field', undefined], ['null', null], ['true (the old shape)', true], ['an unknown value', 'owner'], ['the old "staff" value', 'staff'], ['a malformed value', { role: 'admin' }]] as const) {
  test(`${label} sees no staff group at all`, async ({ page, open, account }) => {
    account.staffRole = value
    await openMenu(page, open)
    await expect(page.getByTestId('suite-item-admin')).toHaveCount(0)
    await expect(page.getByTestId('suite-item-fleet')).toHaveCount(0)
  })
}

test.describe('printer-hosted navigation', () => {
  test.use({ printerHosted: true })

  for (const role of ['admin', 'moderator', null] as const) {
    test(`printer-hosted ${role ?? 'ordinary'} account has only its staff destinations`, async ({ page, account }) => {
      account.staffRole = role
      await page.goto('/')
      await ready(page)
      await expect(page.getByTestId('account').first()).toBeVisible()
      await expect(page.getByTestId('view-list')).toBeVisible()
      await expect(page.getByTestId('add-printer')).toHaveCount(0)
      if (!role) {
        await expect(page.getByTestId('suite-selector')).toHaveCount(0)
        await page.getByTestId('account').first().click()
        await expect(page.getByTestId('account-card')).toBeVisible()
        await expect(page.getByRole('menuitem', { name: /Admin|Fleet/ })).toHaveCount(0)
        return
      }
      await page.getByTestId('suite-selector').click()
      await expect(page.getByTestId('suite-item-admin')).toBeVisible()
      if (role === 'admin') await expect(page.getByTestId('suite-item-fleet')).toBeVisible()
      else await expect(page.getByTestId('suite-item-fleet')).toHaveCount(0)
    })
  }
})
