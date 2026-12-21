import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { OPEN_PRINTER, useNearbyPrinters } from '../fakes/blePair'

test.use({ signedIn: true, serviceWorkers: 'block' })

function cloudPrinter (id: string, name: string) {
  const now = Math.floor(Date.now() / 1000)
  return { id, name, model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: now, online: true, online_since: 1_700_000_000, role: 'operator' }
}

async function openWithPrinters (page: Page) {
  await page.route(`${CONSOLE}/v1/printers`, route =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ printers: [cloudPrinter('p-elm', 'Elm'), cloudPrinter('p-cedar', 'Cedar')] }) }))
  await page.goto('/')
  await ready(page)
}

async function box (page: Page, tid: string) {
  const b = await page.getByTestId(tid).boundingBox()
  expect(b, `${tid} is on the page`).not.toBeNull()
  return b!
}

test('Only Grid, List and Bluetooth remain in the toolbar', async ({ page }) => {
  await useNearbyPrinters(page, OPEN_PRINTER)
  await openWithPrinters(page)
  const bluetooth = await box(page, 'connect-bluetooth')
  const grid = await box(page, 'view-grid')
  const list = await box(page, 'view-list')
  const centre = (b: { y: number, height: number }) => b.y + b.height / 2
  expect(grid.x + grid.width).toBeLessThanOrEqual(list.x)
  expect(bluetooth.x).toBeGreaterThanOrEqual(list.x + list.width)
  // The Bluetooth button is the storyboard's 32 x 32 icon alone, centred on the row.
  expect(Math.abs(bluetooth.width - 32)).toBeLessThanOrEqual(2)
  expect(Math.abs(bluetooth.height - 32)).toBeLessThanOrEqual(2)
  expect(Math.abs(centre(bluetooth) - centre(grid))).toBeLessThanOrEqual(1)
  for (const id of ['page-title', 'scan-printers', 'printers-search', 'printers-summary', 'add-printer', 'new-group', 'printing-now']) {
    await expect(page.getByTestId(id)).toHaveCount(0)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
})

test('without Web Bluetooth the button explains why and links to the app', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined })
  })
  await openWithPrinters(page)
  await expect(page.getByTestId('connect-bluetooth')).toHaveCount(0)
  await page.getByTestId('bluetooth-help').click()
  await expect(page.getByTestId('bluetooth-needs-chrome')).toContainText("can't use Bluetooth")
  await expect(page.getByRole('link', { name: 'Get the app' })).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByTestId('bluetooth-needs-chrome')).toBeHidden()
  await expect(page.getByTestId('view-grid')).toBeVisible()
  await expect(page.getByTestId('scan-printers')).toHaveCount(0)
})
