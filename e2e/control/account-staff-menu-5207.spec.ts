/**
 * KAN-5207: staff products in the selector. An admin sees Admin and Fleet,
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

const openMenu = async (page: Page) => {
  await page.goto('/settings/appearance')
  await ready(page)
  await expect(page.getByTestId('account').first()).toBeVisible()
  await page.getByTestId('suite-selector').click()
  await expect(page.getByTestId('suite-menu')).toBeVisible()
}

test('an admin account sees Admin and Fleet; Fleet opens fleet.muon3d.com in a new tab', async ({ page, account, context }) => {
  account.staffRole = 'admin'
  await context.route('https://fleet.muon3d.com/', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Fleet</title><p>Fleet</p>' }))
  await openMenu(page)
  await expect(page.getByTestId('suite-item-admin')).toBeVisible()
  await expect(page.getByTestId('suite-item-fleet')).toBeVisible()
  await expect(page.getByTestId('suite-item-observability')).toContainText('Coming soon')
  await expect(page.getByTestId('suite-item-observability')).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByText('Grafana')).toHaveCount(0)
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page.getByTestId('suite-item-fleet').click()
  ])
  await expect(tab).toHaveURL('https://fleet.muon3d.com/')
  await expect(tab).toHaveTitle('Fleet')
  await tab.close()
  expect(new URL(page.url()).pathname).toBe('/settings/appearance')
})

test('Admin opens admin.muon3d.com in a new tab', async ({ page, account, context }) => {
  account.staffRole = 'admin'
  await context.route('https://admin.muon3d.com/', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Admin</title><p>Admin</p>' }))
  await openMenu(page)
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page.getByTestId('suite-item-admin').click()
  ])
  await expect(tab).toHaveURL('https://admin.muon3d.com/')
  await tab.close()
  expect(new URL(page.url()).pathname).toBe('/settings/appearance')
})

test('a moderator sees the group with Admin only: no Fleet, no Grafana', async ({ page, account }) => {
  account.staffRole = 'moderator'
  await openMenu(page)
  await expect(page.getByTestId('suite-item-admin')).toBeVisible()
  await expect(page.getByTestId('suite-item-fleet')).toHaveCount(0)
  await expect(page.getByText('Grafana')).toHaveCount(0)
})

for (const [label, value] of [['a console without the field', undefined], ['null', null], ['true (the old shape)', true], ['an unknown value', 'owner'], ['the old "staff" value', 'staff'], ['a malformed value', { role: 'admin' }]] as const) {
  test(`${label} sees no staff group at all`, async ({ page, account }) => {
    account.staffRole = value
    await openMenu(page)
    await expect(page.getByTestId('suite-item-admin')).toHaveCount(0)
    await expect(page.getByTestId('suite-item-fleet')).toHaveCount(0)
  })
}
