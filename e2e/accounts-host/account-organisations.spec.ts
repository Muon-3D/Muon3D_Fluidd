/**
 * KAN-9602: the Organisations page on accounts.muon3d.com lists the account's organisations with the saved default,
 * makes another one the default, and opens Control on one in a tab of its own.
 */
import { expect, test } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { forEachTheme } from './themes'

const NOW = 1_796_000_000

async function openOrganisations (page: import('@playwright/test').Page, setup: (state: AccountsFake) => void = () => {}) {
  const state = new AccountsFake()
  const user = { email: 'jack@muon3d.com', name: 'Jack Wilson', password: 'fixture-password', twoStep: false, verified: true, created_at: NOW - 86_400 * 200, passkeys: [] }
  state.accounts = [user]
  state.signedIn = user
  state.orgs = [
    { id: 'org_alpha', name: 'Alpha School', type: 'school', my_role: { id: 'rol_teacher', label: 'Teacher' }, status: 'active', joined_at: '2026-03-02T10:00:00Z' },
    { id: 'org_beta', name: 'Beta Makerspace', type: 'makerspace', my_role: { id: 'rol_member', label: 'Member' }, status: 'active', joined_at: '2026-06-11T09:00:00Z' }
  ]
  state.defaultOrg = 'org_alpha'
  setup(state)
  await serveAccounts(page, state)
  await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  await page.goto('/account/organisations')
  await expect(page.locator('[data-tid="account-band"]')).toBeVisible({ timeout: 12_000 })
  return state
}

forEachTheme(theme => {
  test(`organisations page lists memberships, marks the default and makes another the default (${theme})`, async ({ page }) => {
    const state = await openOrganisations(page)
    const rows = page.locator('[data-tid="orgs-row"]')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText('Alpha School')
    await expect(rows.nth(0)).toContainText('Teacher')
    await expect(rows.nth(0).locator('[data-tid="orgs-default-tag"]')).toBeVisible()
    await expect(rows.nth(1).locator('[data-tid="orgs-default-tag"]')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Organisations' }).first()).toBeVisible()

    await expect(page.locator('[data-tid="orgs-open-org_beta"]')).toHaveAttribute('href', 'https://control.muon3d.com/?org=org_beta')

    await page.locator('[data-tid="orgs-make-default-org_beta"]').click()
    await expect(rows.nth(1).locator('[data-tid="orgs-default-tag"]')).toBeVisible()
    await expect(rows.nth(0).locator('[data-tid="orgs-default-tag"]')).toHaveCount(0)
    expect(state.defaultOrg).toBe('org_beta')
  })

  test(`organisations page says so when the account is in none (${theme})`, async ({ page }) => {
    await openOrganisations(page, state => { state.orgs = [] })
    await expect(page.locator('[data-tid="orgs-empty"]')).toContainText("You're not in an organisation yet")
    // With none, the rail does not offer the page.
    await expect(page.getByRole('link', { name: 'Organisations' })).toHaveCount(0)
  })
})
