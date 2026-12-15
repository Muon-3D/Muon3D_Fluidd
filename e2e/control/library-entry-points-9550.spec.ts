/**
 * KAN-9550: no entry point to Control's embedded /library page is left (the route itself stays, unlinked).
 * The header link is covered by KAN-9484 PR A, the menu, rail and tab bar by account-menu-v3-9484.
 */
import { test, expect, ready } from '../fixtures'

test.use({ serviceWorkers: 'block' })

test('the G B key goes nowhere', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no keyboard on a phone')
  await page.goto('/', { waitUntil: 'commit' })
  await ready(page)
  const url = page.url()
  await page.keyboard.press('g')
  await page.keyboard.press('b')
  await page.waitForTimeout(400)
  expect(page.url()).toBe(url)
})

test('the command bar offers the external Library only, and the shortcuts sheet does not list G B', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the command bar is the desktop route')
  await page.goto('/', { waitUntil: 'commit' })
  await ready(page)
  await page.getByTestId('command-bar-open').click()
  await page.keyboard.type('library')
  const bar = page.getByTestId('command-bar')
  await expect(bar).toContainText('library.muon3d.com')
  await expect(bar).not.toContainText('Go to')
  await page.keyboard.press('Escape')
  await page.keyboard.press('?')
  const sheet = page.getByTestId('keyboard-shortcuts')
  await expect(sheet).toBeVisible()
  await expect(sheet).not.toContainText('Your Library')
})

test('the /library route still loads when opened directly', async ({ page }) => {
  await page.goto('/library', { waitUntil: 'commit' })
  await ready(page)
  await expect(page).toHaveURL(/\/library$/)
  await expect(page).toHaveTitle('Control · Library')
  await expect(page.getByTestId('library-page')).toBeVisible()
})
