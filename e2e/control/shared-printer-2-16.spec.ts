import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { useAppearance } from '../theme'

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
    last_seen: Math.floor(Date.now() / 1000),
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
  // The name stays whole beside the badge and the state: those wrap below it before it is cut.
  const name = studio(page).getByRole('heading', { name: 'Studio M1' })
  await expect(name).toBeVisible()
  expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(studio(page).getByTestId('shared-by')).toHaveText('Shared by Alex Example · can print')
  await expect(studio(page)).not.toContainText(/\bfrom Alex/)
  await expect(page.getByTestId('strip-shared')).toHaveText('1 shared with you')
})

test('its menu has Leave and the owner note, and no Share, Rename or Remove', async ({ page }) => {
  await home(page)
  await studio(page).getByRole('button', { name: /More actions/ }).click()
  const menu = page.getByTestId('card-menu')
  await expect(menu).toBeVisible()
  for (const name of [/^Open/, /^Start$/, /^Move to/, /^Details/, /^Connection/, /^Leave/]) {
    await expect(menu.getByRole('menuitem', { name })).toBeVisible()
  }
  // The fixture printer is online at the console only, so this browser has no way in yet: Start is there but disabled.
  // (An idle, reachable one reads "Start a print…": the menu unit test covers that.)
  await expect(menu.getByRole('menuitem', { name: /^Start$/ })).toHaveAttribute('aria-disabled', 'true')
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
  await expect(page.getByTestId('confirm-message')).toHaveCount(0)
  expect(sent()).toEqual([])
  await expect(studio(page)).toBeVisible()

  await leave()
  await page.getByTestId('confirm-ok').click()
  await expect.poll(sent).toEqual(['DELETE /v1/printers/prn-studio/shares/share-studio'])
  await expect(studio(page)).toHaveCount(0)
  await expect(page.getByTestId('strip-shared')).toHaveCount(0)
})

// Build screenshots for the PR (our own pages): the shared card and its open menu, both themes, on the project's viewport.
for (const theme of ['dark', 'light'] as const) {
  test(`screenshots: the shared card and its menu, ${theme}`, async ({ page }, testInfo) => {
    await useAppearance(page, theme)
    await home(page)
    await studio(page).scrollIntoViewIfNeeded()
    const shot = async (name: string) => {
      const path = testInfo.outputPath(`${name}-${theme}-${testInfo.project.name}.png`)
      await page.screenshot({ path })
      await testInfo.attach(`${name}-${theme}-${testInfo.project.name}`, { path, contentType: 'image/png' })
    }
    await shot('2.16-card')
    await studio(page).getByRole('button', { name: /More actions/ }).click()
    await expect(page.getByTestId('card-menu')).toBeVisible()
    await expect(page.getByTestId('card-menu')).toHaveCSS('opacity', '1')
    await shot('2.16-menu')
  })
}
