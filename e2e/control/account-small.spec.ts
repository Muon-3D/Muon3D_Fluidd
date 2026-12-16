/** Product settings that remain in Control. Notifications are on Accounts. */
import { test, expect, ready } from '../fixtures'
import { CONSOLE, serveConsoleHere } from '../fakes/console'

test.use({ signedIn: true })

test.beforeEach(async ({ page, account, baseURL, printerHosted }) => {
  if (!printerHosted) await serveConsoleHere(page, account, new URL(baseURL!).origin)
})

test.describe('printer-hosted Control', () => {
  test.use({ printerHosted: true })

  test('Library settings link directly to the console without local controls', async ({ page }) => {
    await page.goto('/account/library')
    await ready(page)
    const link = page.getByTestId('account-open-console')
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', `${CONSOLE}/settings/library`)
    await expect(page.getByTestId('library-settings')).toHaveCount(0)
    await expect(page.getByTestId('account-pane').locator('a[href^="/library"]')).toHaveCount(0)
  })
})

test.describe('Library and storage', () => {
  test('storage is used of the quota on a bar, with no split when the service sends none', async ({ page, open, models }) => {
    models.storage = { used_bytes: 1.2e9, quota_bytes: 5e9 }
    await open('/account/library')
    await expect(page.getByText('What your Library keeps for you, and how much room it takes')).toBeVisible()
    await expect(page.getByTestId('library-storage')).toHaveText(/1\.2 GB\s+of 5 GB/)
    await expect(page.getByRole('meter', { name: 'Library storage used' })).toHaveAttribute('aria-valuenow', '24')
    await expect(page.getByTestId('library-storage-split')).toHaveCount(0)
    for (const name of ['Save every slice', 'Ask after slicing something new', 'Offer to save it when you print']) {
      await expect(page.getByRole('switch', { name })).toBeVisible()
    }
    await page.getByTestId('library-profile-link').click()
    await expect(page).toHaveURL(/\/settings\/community$/)
    await expect(page.getByTestId('profile-username-change')).toBeVisible()
    await expect(page.getByTestId('profile-about-change')).toBeVisible()
    await expect(page.getByTestId('profile-name-change')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Edit name in Accounts' })).toHaveAttribute('href', 'https://accounts.muon3d.com/account/profile')
  })

  test('the split shows uploads, slices and designs when the service sends it', async ({ page, open, models }) => {
    models.storage = { used_bytes: 1.2e9, quota_bytes: 5e9, used_by_kind: { uploads: 4e8, slices: 7e8, designs: 1e8 } }
    await open('/account/library')
    const split = page.getByTestId('library-storage-split')
    await expect(split.getByTestId('library-storage-uploads')).toContainText('400 MB')
    await expect(split.getByTestId('library-storage-slices')).toContainText('700 MB')
    await expect(split.getByTestId('library-storage-designs')).toContainText('100 MB')
  })
})

test.describe('Plan', () => {
  test('payments closed: the plan and what it includes, and nothing to buy or change', async ({ page, open, models }) => {
    models.storage = { used_bytes: 1.2e9, quota_bytes: 5e9 }
    await open('/account/plan')
    await expect(page.getByRole('heading', { name: 'Plan' })).toBeVisible()
    await expect(page.getByTestId('plan-closed')).toHaveText('Paid plans open soon. Nothing here can charge you yet.')
    await expect(page.getByTestId('plan-tile-printers')).toContainText('Unlimited')
    await expect(page.getByTestId('plan-tile-storage')).toContainText(/1\.2 GB of 5 GB/)
    const pane = page.getByTestId('account-plan')
    await expect(pane.getByRole('button', { name: /Change plan|Choose|Buy credits|£|\$|€/ })).toHaveCount(0)
    await expect(page.getByTestId('plan-credits')).toHaveCount(0)
  })
})
