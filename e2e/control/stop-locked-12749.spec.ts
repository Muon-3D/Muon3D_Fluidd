/**
 * KAN-12749: the emergency stop of a locked printer goes to the address it is listed at, once that address says it is
 * this printer. The address is shown nowhere and nothing connects to it.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'

test.use({ serviceWorkers: 'block' })

const ADDRESS = '192.168.1.44'
const ID = 'd4'.repeat(32)
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** A locked printer listed nearby, and `answersAs` at its address. */
async function lockedNearby (page: Page, answersAs: string) {
  await page.route('**/v1/links/nearby', route => route.fulfill({
    headers: CORS,
    json: { printers: [{ printer_id: ID, name: 'Locked Studio', model: 'M1', linked: true, access: 'locked', local_addrs: [ADDRESS] }] }
  }))
  const asked: string[] = []
  await page.route(`http://${ADDRESS}/**`, route => {
    const path = new URL(route.request().url()).pathname
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    asked.push(`${route.request().method()} ${path}`)
    if (path === '/server/muon/identity') return route.fulfill({ headers: CORS, json: { endpoint_id: answersAs, name: 'Studio', display: 'Studio' } })
    if (path === '/printer/emergency_stop') return route.fulfill({ headers: CORS, json: { result: 'ok' } })
    return route.abort()
  })
  await page.goto('/')
  await ready(page)
  return asked
}

const card = (page: Page) => page.locator('article').filter({ hasText: 'Locked Studio' })

/** "Emergency stop" in its card's menu (KAN-12956). */
async function pressStop (page: Page) {
  await card(page).getByRole('button', { name: 'Options for Locked Studio' }).click()
  await expect(page.getByRole('menuitem', { name: 'Emergency stop Locked Studio' })).toBeVisible()
  // A menu takes no press in its first moments.
  await page.waitForTimeout(450)
  await page.getByRole('menuitem', { name: 'Emergency stop Locked Studio' }).click()
}

test('STOP on a locked printer\'s card stops that printer', async ({ page }) => {
  const asked = await lockedNearby(page, ID)
  await expect(card(page)).toBeVisible()
  await expect(page.locator('body')).not.toContainText(ADDRESS)
  // Nothing goes to it before the press.
  expect(asked).toEqual([])
  await pressStop(page)
  await expect(page.getByTestId('stop-notice')).toContainText('Stopped Locked Studio')
  expect(asked).toContain('POST /printer/emergency_stop')
  expect(asked.filter(a => !/identity|emergency_stop/.test(a))).toEqual([])
  await expect(page.locator('body')).not.toContainText(ADDRESS)
})

test('another printer at that address is never sent the stop, and the card says it did not reach it', async ({ page }) => {
  const asked = await lockedNearby(page, 'e5'.repeat(32))
  await pressStop(page)
  await expect(page.getByTestId('stop-notice')).toContainText('did NOT reach Locked Studio', { timeout: 15_000 })
  expect(asked).not.toContain('POST /printer/emergency_stop')
})
