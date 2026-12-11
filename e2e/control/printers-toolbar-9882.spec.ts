/**
 * KAN-9882, first half: the printers toolbar. Bluetooth, Grid / List and Scan for printers sit at the left; search and
 * Add printer at the right. On a phone search is not shown, and the left group keeps the first row. Nothing is sent
 * to a printer: the account's printers are stubbed.
 */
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

test('Bluetooth, Grid / List and Scan are at the left; search and Add printer at the right', async ({ page }, info) => {
  await useNearbyPrinters(page, OPEN_PRINTER)
  await openWithPrinters(page)
  const bluetooth = await box(page, 'connect-bluetooth')
  const grid = await box(page, 'view-grid')
  const list = await box(page, 'view-list')
  const scan = await box(page, 'scan-printers')
  const add = await box(page, 'add-printer')
  // In that order along the first row.
  expect(bluetooth.x + bluetooth.width).toBeLessThanOrEqual(grid.x)
  expect(list.x + list.width).toBeLessThanOrEqual(scan.x)
  if (info.project.name === 'phone') {
    await expect(page.getByTestId('printers-search')).toBeHidden()
    // The left group keeps its row; Add printer is under it, on the page's full width.
    expect(Math.abs(bluetooth.y - scan.y)).toBeLessThan(8)
    expect(add.y).toBeGreaterThan(scan.y)
    const viewport = page.viewportSize()!
    for (const b of [bluetooth, grid, list, scan, add]) {
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width).toBeLessThanOrEqual(viewport.width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  } else {
    const search = await box(page, 'printers-search')
    expect(scan.x + scan.width).toBeLessThanOrEqual(search.x)
    expect(search.x + search.width).toBeLessThanOrEqual(add.x)
    // Add printer is the right-most control.
    expect(add.x).toBeGreaterThan(search.x)
  }
  // Still working from there.
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('add-printer').click()
  await expect(page.getByTestId('add-printer-sheet')).toBeVisible()
})

test('without Web Bluetooth the button is not offered and one quiet line says why, with the rest of the left group in place', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined })
  })
  await openWithPrinters(page)
  await expect(page.getByTestId('connect-bluetooth')).toHaveCount(0)
  await expect(page.getByTestId('bluetooth-needs-chrome')).toContainText("can't use Bluetooth")
  const grid = await box(page, 'view-grid')
  const scan = await box(page, 'scan-printers')
  expect(grid.x + grid.width).toBeLessThanOrEqual(scan.x)
  expect(grid.x).toBeLessThan(200)
})
