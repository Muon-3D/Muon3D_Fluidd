/** KAN-12443, the second review of #911: unlink then link again while the lists still say "linked", and found rows at 320 px. */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'

test.use({ serviceWorkers: 'block', signedIn: true })

const ID = 'ab'.repeat(32)
const nearby = (page: Page, linked: boolean) => page.route('**/v1/links/nearby', route => route.fulfill({
  headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
  json: { printers: [{ printer_id: ID, name: 'Newt workshop printer', model: 'M1', linked, local_addrs: ['192.168.1.44'] }] }
}))

/** Its three dots, by their whole name: the simple card the page begins with is one big button, whose name has theirs in it. */
const dots = (page: Page) => page.getByRole('button', { name: /^(More actions|Options) for Newt workshop printer$/ }).first()

test.beforeEach(async ({ page }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
})

test('a printer just unlinked can be linked again at once, though the nearby list still says linked', async ({ page, account }) => {
  account.printers = [{ id: ID, name: 'Newt workshop printer', online: false, model: 'M1', state: 'idle', role: 'owner', shared: false, linked_at: 1 }] as never
  await nearby(page, true)
  await page.goto('/')
  await ready(page)
  await dots(page).click()
  await page.getByRole('menuitem', { name: /Unlink/ }).click()
  await page.locator('.v-dialog--active').getByRole('button', { name: /Unlink/ }).click()
  // The card moves to "Nearby, not saved": open its menu once it is there.
  await expect(page.getByText('was unlinked from your account')).toBeVisible()
  await expect(page.locator('.v-dialog--active')).toHaveCount(0)
  await page.waitForTimeout(800)
  await dots(page).click()
  const asked: string[] = []
  page.on('request', request => { if (/\/(links\/start|server\/muon\/link)/.test(request.url())) asked.push(request.url()) })
  await page.getByRole('menuitem', { name: /Link printer/ }).click()
  const dialog = page.locator('.v-dialog--active')
  await expect(dialog).toBeVisible()
  await expect(dialog).not.toContainText('another account')
  await expect(dialog).not.toContainText('already linked')
  // The printer is asked for its code where it is: the service's word is the stale one.
  await expect.poll(() => asked.some(url => url.includes('192.168.1.44'))).toBe(true)
  expect(asked.filter(url => url.includes('/v1/links/start'))).toEqual([])
})

test('at 320 px every button of a found row is on the screen', async ({ page, account }) => {
  account.printers = []
  await nearby(page, true)
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/?view=list')
  await ready(page)
  const row = page.getByTestId(/^found-(?!list$|connect|details|link|set|pair|cancel|steps|nearby|save|ask)/).first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  const buttons = await row.getByRole('button').all()
  expect(buttons.length).toBeGreaterThan(1)
  // The name is not squeezed away by them either.
  expect((await row.getByText('Newt workshop printer').boundingBox())!.width).toBeGreaterThan(100)
  for (const button of buttons) {
    const box = (await button.boundingBox())!
    expect(box.x, await button.innerText()).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, await button.innerText()).toBeLessThanOrEqual(320)
  }
})
