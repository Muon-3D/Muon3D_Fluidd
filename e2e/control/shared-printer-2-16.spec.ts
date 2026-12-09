import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'

test.use({ serviceWorkers: 'block', signedIn: true })

test.beforeEach(async ({ page, account }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
  account.printers.push({
    id: 'prn-studio',
    name: 'Studio M1',
    model: 'M1',
    state: 'idle',
    shared: true,
    online: true,
    role: 'operator',
    share_id: 'share-studio',
    sharer: { account_id: 'alex', display_name: 'Alex Example' }
  })
})

const cards = (page: Page) => page.locator('article[data-tid^="printer-tile-"]')
const studio = (page: Page) => cards(page).filter({ hasText: 'Studio M1' })

async function home (page: Page) {
  await page.goto('/')
  await ready(page)
  await expect(studio(page)).toBeVisible({ timeout: 30_000 })
}

test('a printer shared with you shows its badge, owner line and chip', async ({ page }) => {
  await home(page)
  await expect(studio(page).getByTestId('shared-badge')).toHaveText('Shared with you')
  await expect(studio(page).getByTestId('shared-by')).toHaveText('Shared by Alex Example · can print')
  await expect(studio(page)).not.toContainText(/\bfrom Alex/)
  await expect(page.getByTestId('strip-shared')).toHaveText('1 shared with you')
})

test('its menu has Leave and the owner note, and no Share, Rename or Remove', async ({ page }) => {
  await home(page)
  await studio(page).getByRole('button', { name: /More actions/ }).click()
  const menu = page.getByTestId('card-menu')
  await expect(menu).toBeVisible()
  for (const name of [/^Open/, /^Start a print…/, /^Move to/, /^Details/, /^Connection/, /^Leave/]) {
    await expect(menu.getByRole('menuitem', { name })).toBeVisible()
  }
  for (const name of [/Share…/, /Rename/, /Remove from Control/]) {
    await expect(menu.getByRole('menuitem', { name })).toHaveCount(0)
  }
  await expect(menu).toContainText('Only Alex Example can rename or share it.')
})

test('Leave asks first, then sends the DELETE and the card goes', async ({ page, account }) => {
  const sent = () => account.changes.map(c => c.call).filter(call => call.includes('/shares/'))
  await home(page)
  const leave = async () => {
    await studio(page).getByRole('button', { name: /More actions/ }).click()
    await page.getByTestId('card-menu-leave').click()
    await expect(page.getByTestId('confirm-message')).toContainText('You stop seeing it. Alex Example can share it with you again.')
  }
  await leave()
  await page.getByTestId('confirm-cancel').click()
  expect(sent()).toEqual([])
  await expect(studio(page)).toBeVisible()

  await leave()
  await page.getByTestId('confirm-ok').click()
  await expect.poll(sent).toEqual(['DELETE /v1/printers/prn-studio/shares/share-studio'])
  await expect(studio(page)).toHaveCount(0)
  await expect(page.getByTestId('strip-shared')).toHaveCount(0)
})
