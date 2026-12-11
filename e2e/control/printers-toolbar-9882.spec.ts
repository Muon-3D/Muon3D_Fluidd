/**
 * The storyboard toolbar starts with the title, Grid / List and Bluetooth.
 * Scan, search and Add printer follow, with search hidden on a phone.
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

test('Title, Grid / List and Bluetooth lead the toolbar; Scan, search and Add printer follow', async ({ page }, info) => {
  await useNearbyPrinters(page, OPEN_PRINTER)
  await openWithPrinters(page)
  const title = await box(page, 'page-title')
  const bluetooth = await box(page, 'connect-bluetooth')
  const grid = await box(page, 'view-grid')
  const list = await box(page, 'view-list')
  const scan = await box(page, 'scan-printers')
  const add = await box(page, 'add-printer')
  expect(title.x + title.width).toBeLessThanOrEqual(grid.x)
  expect(grid.x + grid.width).toBeLessThanOrEqual(list.x)
  expect(list.x + list.width).toBeLessThanOrEqual(bluetooth.x)
  const midY = (b: typeof title) => b.y + b.height / 2
  expect(Math.abs(midY(title) - midY(grid))).toBeLessThanOrEqual(1)
  expect(Math.abs(midY(title) - midY(bluetooth))).toBeLessThanOrEqual(1)
  if (info.project.name === 'phone') {
    await expect(page.getByTestId('printers-search')).toBeHidden()
    expect(scan.y).toBeGreaterThan(bluetooth.y)
    expect(scan.x).toBe(title.x)
    expect(add.x).toBe(title.x)
    expect(add.width).toBe(page.viewportSize()!.width - 2 * title.x)
    expect(add.y).toBeGreaterThan(scan.y)
    const viewport = page.viewportSize()!
    for (const b of [bluetooth, grid, list, scan, add]) {
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width).toBeLessThanOrEqual(viewport.width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  } else {
    expect(bluetooth.x + bluetooth.width).toBeLessThanOrEqual(scan.x)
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

test('without Web Bluetooth the button is not offered and one quiet line says why, with the title and view controls in place', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined })
  })
  await openWithPrinters(page)
  await expect(page.getByTestId('connect-bluetooth')).toHaveCount(0)
  await expect(page.getByTestId('bluetooth-needs-chrome')).toContainText("can't use Bluetooth")
  const title = await box(page, 'page-title')
  const grid = await box(page, 'view-grid')
  const list = await box(page, 'view-list')
  const scan = await box(page, 'scan-printers')
  expect(title.x + title.width).toBeLessThanOrEqual(grid.x)
  expect(Math.abs(title.y + title.height / 2 - (grid.y + grid.height / 2))).toBeLessThanOrEqual(1)
  if (scan.y >= list.y + list.height) expect(scan.x).toBe(title.x)
  else expect(list.x + list.width).toBeLessThanOrEqual(scan.x)
})
