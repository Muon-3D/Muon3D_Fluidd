/**
 * KAN-9882, first half, as changed by KAN-10113: the printers toolbar is the
 * title, Grid / List and Bluetooth at the left and search at the right. There
 * is no summary line, no Scan for printers and no Add printer button
 * (storyboard 2.1); adding a printer by its address stays reachable from the
 * "Can't find your printer?" popup under the cards. Nothing is sent to a
 * printer: the account's printers are stubbed.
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

test('title, Grid / List and Bluetooth at the left, search at the right, and no summary, Scan or Add printer', async ({ page }, info) => {
  await useNearbyPrinters(page, OPEN_PRINTER)
  await openWithPrinters(page)
  await expect(page.getByTestId('printers-summary')).toHaveCount(0)
  await expect(page.getByTestId('scan-printers')).toHaveCount(0)
  await expect(page.getByTestId('add-printer')).toHaveCount(0)
  const title = await box(page, 'page-title')
  const grid = await box(page, 'view-grid')
  const list = await box(page, 'view-list')
  const bluetooth = await box(page, 'connect-bluetooth')
  // In that order along the first row, on the title's line.
  expect(title.x + title.width).toBeLessThanOrEqual(grid.x)
  expect(list.x + list.width).toBeLessThanOrEqual(bluetooth.x)
  const mid = (b: { y: number, height: number }) => b.y + b.height / 2
  expect(Math.abs(mid(bluetooth) - mid(title))).toBeLessThanOrEqual(1)
  if (info.project.name === 'phone') {
    await expect(page.getByTestId('printers-search')).toBeHidden()
    const viewport = page.viewportSize()!
    for (const b of [bluetooth, grid, list]) {
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width).toBeLessThanOrEqual(viewport.width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  } else {
    const search = await box(page, 'printers-search')
    expect(bluetooth.x + bluetooth.width).toBeLessThanOrEqual(search.x)
    // Search is the right-most control.
    expect(search.x).toBeGreaterThan(list.x)
  }
  // Still working from there.
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
  // Add by address is still reachable without the header button: the
  // "Can't find your printer?" popup under the cards takes an address.
  await page.getByTestId('find-printer-link').click()
  await page.getByTestId('find-address').fill('192.168.1.42')
  await page.getByTestId('find-address-connect').click()
  await expect(page.getByTestId('add-printer-dialog')).toBeVisible()
  await expect(page.getByTestId('add-printer-address')).toHaveValue('192.168.1.42')
})

test('without Web Bluetooth the button is not offered and one quiet line says why, with the rest of the left group in place', async ({ page }, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined })
  })
  await openWithPrinters(page)
  await expect(page.getByTestId('connect-bluetooth')).toHaveCount(0)
  await expect(page.getByTestId('bluetooth-needs-chrome')).toContainText("can't use Bluetooth")
  await expect(page.getByTestId('printers-summary')).toHaveCount(0)
  await expect(page.getByTestId('scan-printers')).toHaveCount(0)
  await expect(page.getByTestId('add-printer')).toHaveCount(0)
  const grid = await box(page, 'view-grid')
  expect(grid.x).toBeLessThan(200)
  if (info.project.name !== 'phone') {
    const search = await box(page, 'printers-search')
    expect(grid.x + grid.width).toBeLessThanOrEqual(search.x)
  } else {
    await expect(page.getByTestId('printers-search')).toBeHidden()
  }
})
