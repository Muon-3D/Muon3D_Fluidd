/** Printers toolbar layout on desktop and phone, with stubbed account printers. */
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

test('Grid / List and Bluetooth follow the title, search and Add printer at the right', async ({ page }, info) => {
  await useNearbyPrinters(page, OPEN_PRINTER)
  await openWithPrinters(page)
  const title = await box(page, 'page-title')
  const bluetooth = await box(page, 'connect-bluetooth')
  const grid = await box(page, 'view-grid')
  const list = await box(page, 'view-list')
  await expect(page.getByTestId('scan-printers')).toHaveCount(0)
  const add = await box(page, 'add-printer')
  const centre = (b: { y: number, height: number }) => b.y + b.height / 2
  // Storyboard 2.1 order along the row: title, Grid / List, the Bluetooth icon.
  expect(grid.x).toBeGreaterThan(title.x + title.width)
  expect(grid.x + grid.width).toBeLessThanOrEqual(list.x)
  expect(bluetooth.x).toBeGreaterThanOrEqual(list.x + list.width)
  // The Bluetooth button is the storyboard's 32 x 32 icon alone, centred on the row.
  expect(Math.abs(bluetooth.width - 32)).toBeLessThanOrEqual(2)
  expect(Math.abs(bluetooth.height - 32)).toBeLessThanOrEqual(2)
  expect(Math.abs(centre(bluetooth) - centre(grid))).toBeLessThanOrEqual(1)
  if (info.project.name === 'phone') {
    await expect(page.getByTestId('printers-search')).toBeHidden()
    await expect(page.getByTestId('printers-summary')).toBeHidden()
    expect(Math.abs(add.x - 16)).toBeLessThanOrEqual(2)
    expect(Math.abs(add.x + add.width - (page.viewportSize()!.width - 16))).toBeLessThanOrEqual(2)
    const viewport = page.viewportSize()!
    for (const b of [bluetooth, grid, list, add]) {
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width).toBeLessThanOrEqual(viewport.width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  } else {
    const search = await box(page, 'printers-search')
    // One row on a computer: every centre within 1 px of the title's.
    for (const b of [grid, bluetooth]) expect(Math.abs(centre(b) - centre(title))).toBeLessThanOrEqual(1)
    expect(bluetooth.x + bluetooth.width).toBeLessThanOrEqual(search.x)
    expect(search.x + search.width).toBeLessThanOrEqual(add.x)
    // Add printer is the right-most control, its right edge 24 px from the edge (storyboard margin).
    expect(add.x).toBeGreaterThan(search.x)
    expect(Math.abs(add.x + add.width - (page.viewportSize()!.width - 24))).toBeLessThanOrEqual(2)
    await expect(page.getByTestId('printers-summary')).toBeVisible()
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
  const title = await box(page, 'page-title')
  const grid = await box(page, 'view-grid')
  await expect(page.getByTestId('scan-printers')).toHaveCount(0)
  expect(grid.x).toBeGreaterThan(title.x + title.width)
  expect(grid.x).toBeLessThan(200)
})
