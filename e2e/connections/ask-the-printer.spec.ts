/**
 * KAN-14152: a page a printer serves asks that printer who else is there. Every request to a home network is counted: with
 * the printer's list none goes to an address that is neither known nor listed, until a person presses for the whole network.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'

test.use({ serviceWorkers: 'block' })

const LISTED = '192.168.77.20'

/** The serving printer's list, and a home network where only the listed printer answers. Returns the addresses asked. */
async function network (page: Page, list: string[] | null) {
  const asked = new Set<string>()
  await page.route(/^http:\/\/(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./, route => {
    const url = new URL(route.request().url())
    asked.add(url.hostname)
    if (!list?.includes(url.hostname)) return route.abort('connectionrefused')
    const json = url.pathname === '/server/muon/identity' ? { name: 'Walnut 1111', display: 'Walnut 1111', endpoint_id: '1c'.repeat(32) } : {}
    return route.fulfill({ json, headers: { 'access-control-allow-origin': '*' } })
  })
  if (list) {
    await page.route('**/muon/lan-printers.json', route => route.fulfill({
      json: { version: 1, printers: list.map(host => ({ name: 'muon-walnut-1111', apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, authKey: 'muon-walnut-1111.local' })) }
    }))
  }
  await page.goto('/')
  await ready(page)
  await goToAllPrinters(page)
  return asked
}

async function addPrinter (page: Page) {
  await page.getByTestId('find-printer-link').click()
  await page.getByTestId('find-setup').click()
  return page.getByTestId('add-printer-sheet')
}

test('KAN-14152: a listed printer is found, and no other address is asked', async ({ page }) => {
  const asked = await network(page, [LISTED])
  await expect(page.locator('article').filter({ hasText: 'Walnut 1111' }).first()).toBeVisible({ timeout: 30_000 })
  const sheet = await addPrinter(page)
  await expect(sheet.getByTestId('search-again')).toBeEnabled({ timeout: 30_000 })
  expect([...asked]).toEqual([LISTED])
})

test('KAN-14152: an empty list is said as what it is, and a press goes through the whole network', async ({ page }) => {
  const asked = await network(page, [])
  // On the page itself, with the press beside it, and in the ways to add one.
  const left = page.getByTestId('printers-search-left')
  await expect(left).toContainText('This printer hears no others nearby.', { timeout: 30_000 })
  await expect(left.getByTestId('search-whole')).toHaveText('Search the whole network')
  const sheet = await addPrinter(page)
  await expect(sheet).toContainText('This printer hears no others nearby.', { timeout: 30_000 })
  expect([...asked]).toEqual([])
  await expect(sheet.getByTestId('enter-address')).toBeVisible()
  await sheet.getByRole('button', { name: 'Search the whole network', exact: true }).click()
  await expect.poll(() => asked.size, { timeout: 30_000 }).toBeGreaterThan(50)
})

test('KAN-14152: a printer that keeps no list is searched around as before', async ({ page }) => {
  const asked = await network(page, null)
  await expect.poll(() => asked.size, { timeout: 30_000 }).toBeGreaterThan(50)
})
