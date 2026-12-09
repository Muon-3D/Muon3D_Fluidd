/**
 * KAN-9602: the organisation switcher in Control's account menu. Runs against a vite with VITE_CONTROL_ORG on
 * (playwright.org.config.ts), the fake console served on the page's own origin.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'

const ORGS = [
  { id: 'org_alpha', name: 'Alpha School', type: 'school', my_role: { id: 'rol_teacher', label: 'Teacher' }, console_access: false },
  { id: 'org_beta', name: 'Beta Makerspace', type: 'makerspace', my_role: { id: 'rol_member', label: 'Member' }, console_access: false }
]

test.beforeEach(async ({ page, account, baseURL }) => {
  account.orgs = ORGS.map(o => ({ ...o }))
  account.defaultOrg = 'org_alpha'
  await serveConsoleHere(page, account, new URL(baseURL!).origin)
})

async function openMenu (page: Page, isMobile: boolean) {
  if (isMobile && await page.getByTestId('tab-more').isVisible()) await page.getByTestId('tab-more').click()
  await page.locator('[data-tid="account"]:visible').first().click()
  await expect(page.getByTestId('org-switcher')).toBeVisible()
}

const activeOrgName = (page: Page) => page.evaluate(() => {
  const saved = JSON.parse(localStorage.getItem('muon3d.org.active') ?? 'null') as { org?: string } | null
  return saved?.org ?? null
})

test('opens on the saved default, switches org and keeps it after a reload', async ({ page, open, account, isMobile }) => {
  await open('/')
  await openMenu(page, isMobile)
  await expect(page.getByTestId('org-row-org_alpha')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('org-row-org_beta')).toHaveAttribute('aria-checked', 'false')

  await page.getByTestId('org-row-org_beta').click()
  await expect(page.getByTestId('org-row-org_beta')).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => account.defaultOrg).toBe('org_beta')
  expect(account.changes.some(c => c.call === 'PUT /v1/me/active-org' && (c.body as { org_id?: string }).org_id === 'org_beta')).toBe(true)
  expect(await activeOrgName(page)).toBe('org_beta')

  await page.reload()
  await ready(page)
  await openMenu(page, isMobile)
  await expect(page.getByTestId('org-row-org_beta')).toHaveAttribute('aria-checked', 'true')
})

test('"This tab only" keeps the default and shows the tab note', async ({ page, open, account, isMobile }) => {
  await open('/')
  await openMenu(page, isMobile)
  await page.getByTestId('org-tab-only-org_beta').click()
  await expect(page.getByTestId('org-tab-note')).toContainText('This tab: Beta Makerspace')
  expect(account.defaultOrg).toBe('org_alpha')
  expect(account.changes.some(c => c.call === 'PUT /v1/me/active-org')).toBe(false)
  await page.getByTestId('org-tab-reset').click()
  await expect(page.getByTestId('org-tab-note')).toHaveCount(0)
  await expect(page.getByTestId('org-row-org_alpha')).toHaveAttribute('aria-checked', 'true')
})

test('a refused switch puts the old org back', async ({ page, open, account, isMobile }) => {
  account.failOn = call => call === 'PUT /v1/me/active-org' ? 503 : null
  await open('/')
  await openMenu(page, isMobile)
  await page.getByTestId('org-row-org_beta').click()
  await expect(page.getByText("Couldn't switch. Try again.")).toBeVisible()
  await expect(page.getByTestId('org-row-org_alpha')).toHaveAttribute('aria-checked', 'true')
  expect(account.defaultOrg).toBe('org_alpha')
})

test('draws nothing when the console serves no organisations yet', async ({ page, open, account, isMobile }) => {
  account.orgs = undefined
  await open('/')
  if (isMobile && await page.getByTestId('tab-more').isVisible()) await page.getByTestId('tab-more').click()
  await page.locator('[data-tid="account"]:visible').first().click()
  await expect(page.getByTestId('account-open').first()).toBeVisible()
  await expect(page.getByTestId('org-switcher')).toHaveCount(0)
})
