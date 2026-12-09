import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

// KAN-9360 (Storyboard v3, frame 2.13): the hosted palette groups by what it is for.
test.use({ serviceWorkers: 'block' })

async function openPalette (page: Page, path = '/') {
  await page.goto(path, { waitUntil: 'commit' })
  await ready(page)
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-bar')).toBeVisible()
}

// Headings are drawn in capitals by CSS (innerText gives "LIBRARY ↗"), so compare without case.
const headings = async (page: Page) => (await page.locator('.command-bar__group').allInnerTexts()).map(h => h.trim().toLowerCase())

test('Printers first, then Help, then Library (new tab); none of the old group names', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page)
  const found = await headings(page)
  expect(found[0]).toBe('printers')
  expect(found).toContain('help')
  expect(found.at(-1)).toBe('library ↗')
  for (const old of ['do', 'jobs', 'quick commands']) expect(found).not.toContain(old)
})

test('Library opens library.muon3d.com in a new tab and leaves this one where it is', async ({ page, context }) => {
  await context.route('https://library.muon3d.com/**', route => route.fulfill({ contentType: 'text/html', body: '' }))
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page)
  const current = page.url()
  const popup = page.waitForEvent('popup')
  await page.getByTestId('command-library').click()
  await expect(await popup).toHaveURL(/^https:\/\/library\.muon3d\.com\/?$/)
  await expect(page).toHaveURL(current)
})

test('Actions and Files on printers on a printer page', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page, `${PRINTER}/`)
  const found = await headings(page)
  expect(found).toContain('actions')
  expect(found.indexOf('printers')).toBeLessThan(found.indexOf('actions'))
})
