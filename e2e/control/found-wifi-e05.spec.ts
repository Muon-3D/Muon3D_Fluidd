/**
 * Frame 2.14, Found over Wi-Fi (E05-T20, KAN-8042): with nothing saved, printers
 * appear live as they answer on this network, with a banner that says it is
 * listening and a dashed slot that keeps listening. Nothing to type, no account.
 * Nothing here touches a real printer: every address is a made-up one answered
 * by the test.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'

test.use({ serviceWorkers: 'block', signedIn: false })

const HOSTS = { 'workshop-m1': '192.168.77.21', 'bench-m1': '192.168.77.22' }

/** No printer in config.json, so nothing is saved. */
async function withNoPrinters (page: Page) {
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = []
    await route.fulfill({ response, json: config })
  })
}

/** The console lists the printers named in `answering` (grown by the test); each answers its identity. */
async function withAnswers (page: Page, answering: string[]) {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    headers,
    json: {
      printers: answering.map(id => ({
        printer_id: id,
        name: id === 'workshop-m1' ? 'Workshop M1' : 'Bench M1',
        model: 'M1',
        linked: false,
        local_addrs: [HOSTS[id as keyof typeof HOSTS]]
      }))
    }
  }))
  for (const [id, host] of Object.entries(HOSTS)) {
    await page.route(`http://${host}/**`, route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      const name = id === 'workshop-m1' ? 'Workshop M1' : 'Bench M1'
      if (new URL(route.request().url()).pathname === '/server/muon/identity') {
        return route.fulfill({ headers, json: { name, display: name, endpoint_id: id, entry: 'open' } })
      }
      return route.fulfill({ headers, json: { result: { status: {} } } })
    })
  }
}

test('2.14 printers appear as they answer, with a banner, the count and a listening slot', async ({ page }) => {
  const answering: string[] = ['workshop-m1']
  await withNoPrinters(page)
  await withAnswers(page, answering)
  await page.goto('/')
  await ready(page)
  const banner = page.getByTestId('found-banner')
  await expect(banner).toContainText('Looking for M1 printers on this network…', { timeout: 30_000 })
  await expect(page.getByTestId('found-banner-count')).toContainText('1 answered so far')
  const section = page.getByTestId('found')
  await expect(section).toContainText('Found on this network')
  await expect(section.locator('article')).toHaveCount(1)
  await expect(section.locator('article').first()).toContainText(/answered (in \d+\.\d s|just now)/)
  await expect(page.getByTestId('listening-slot')).toContainText('Listening for more printers…')
  await expect(page.getByTestId('listening-slot').locator('svg')).toBeVisible()
  // The chips count the printers that have answered; the banner is a plain row, not a card.
  await expect(page.getByText('All · 1', { exact: true })).toBeVisible()
  await expect(banner).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(page.getByTestId('listening-slot')).toContainText('Printers that are off, or on another network, won’t answer here.')
  // Nothing to type, and no account: the one control is Add by address.
  await expect(page.getByTestId('printers-welcome')).toHaveCount(0)
  await expect(banner.locator('input')).toHaveCount(0)
  await expect(page.getByTestId('found-banner-address')).toBeVisible()
  // The second printer answers while the page is listening: it joins live.
  answering.push('bench-m1')
  await page.getByTestId('dont-see-printer').click()
  await expect(page.getByTestId('find-status')).toContainText('Found')
  await page.keyboard.press('Escape')
  await expect(section.locator('article')).toHaveCount(2, { timeout: 30_000 })
})

test('2.14 Add by address opens the address dialog', async ({ page }) => {
  await withNoPrinters(page)
  await withAnswers(page, ['workshop-m1'])
  await page.goto('/')
  await ready(page)
  await page.getByTestId('found-banner-address').click({ timeout: 30_000 })
  await expect(page.getByTestId('add-printer-dialog')).toBeVisible()
})
