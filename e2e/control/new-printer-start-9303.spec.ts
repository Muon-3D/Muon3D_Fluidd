/**
 * KAN-9303, frames 2.22f (desktop) and 2.22j (phone): the start of set-up at
 * /printers/new/{id}. The printer's muon_setup is faked (./setup-printer.ts);
 * no printer is touched.
 */
import type { Page } from '@playwright/test'
import { capture, clickStep, expect, ready, test } from '../setup/screens'
import { checkPhoneField } from './wifi-field'
import { setupPrinter } from './setup-printer'

const identity = (page: Page, suffix: string) =>
  page.route('**/server/muon/identity', route => route.fulfill({ json: { result: { suffix } } }))

const progress = (page: Page) => page.getByTestId('new-printer-intro').getByRole('progressbar')

test('the start page shows the route through set-up, and Not now goes back to Printers', async ({ page }) => {
  await setupPrinter(page)
  await page.goto('/printers/new/8987')
  await ready(page)
  await expect(page.getByTestId('new-printer')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Find your M1' })).toBeVisible()
  await expect(page.getByTestId('new-printer-intro').locator('header')).toContainText('MUON3D')
  await expect(progress(page).locator('span')).toHaveText(['Find', 'Yours', 'Wi-Fi', 'Name', 'Account', 'Ready'])
  await expect(page.getByText('Anyone nearby can set up a new printer.')).toBeVisible()
  await expect(page.getByTestId('new-printer-connection')).toBeVisible()
  await expect(page.getByTestId('new-printer-start')).toBeVisible()
  await clickStep(page, 'new-printer-not-now')
  await expect(page).not.toHaveURL(/printers\/new/)
  await expect(page).toHaveURL(/\/(\?.*)?$/)
  await expect(page.getByTestId('new-printer')).toHaveCount(0)
})

test('?from=hotspot identifies the hotspot, and an uppercase id still opens', async ({ page }) => {
  await setupPrinter(page)
  await identity(page, '8a7f')
  await page.goto('/printers/new/8A7F?from=hotspot')
  await ready(page)
  await expect(page.getByTestId('new-printer-connection')).toContainText("Connected through the printer's hotspot")
})

test('Start set-up goes on to step 1 through the muon-setup service', async ({ page }) => {
  const printer = await setupPrinter(page)
  await identity(page, '8987')
  await page.goto('/printers/new/8987')
  await ready(page)
  await clickStep(page, 'new-printer-start')
  await expect(page.getByTestId('new-printer-walk')).toBeVisible()
  // One Start (KAN-9496): no second "Set up <name>" card; it goes straight to Wi-Fi.
  await expect(page.locator('.setup-frame h1')).toHaveText('Choose your Wi-Fi')
  await expect(page.getByTestId('setup-start')).toHaveCount(0)
  expect(printer.posts.map(p => p.path)).toEqual(['driver', 'clock'])
})

test('before the printer answers the walk says it is connecting, not that someone is setting it up', async ({ page }) => {
  await setupPrinter(page)
  await page.route('**/server/muon/setup', route => route.request().method() === 'GET' ? route.abort('connectionrefused') : route.fallback())
  await page.goto('/printers/new/8987')
  await ready(page)
  await clickStep(page, 'new-printer-start')
  await expect(page.getByTestId('setup-connecting')).toContainText('Connecting to your printer')
  await expect(page.getByTestId('new-printer-walk')).not.toContainText('Someone is setting')
})

test('a printer that is already set up gets its own page, with no Start set-up', async ({ page }) => {
  const printer = await setupPrinter(page)
  await identity(page, '8987')
  await expect(page.getByTestId('ready-later')).toBeVisible()
  await capture(page)
  printer.finishAtPanel()
  await page.goto('/printers/new/8987')
  await expect(page).not.toHaveURL(/printers\/new/, { timeout: 30_000 })
  await ready(page)
  await expect(page.getByTestId('new-printer-start')).toHaveCount(0)
  await expect(page.getByTestId('new-printer')).toHaveCount(0)
})

test('the new printer walk gives the Wi-Fi key a full row', async ({ page }) => {
  await setupPrinter(page)
  await identity(page, '8987')
  await page.goto('/printers/new/8987')
  await ready(page)
  await clickStep(page, 'new-printer-start')
  await clickStep(page, 'wifi-HomeWiFi')
  await capture(page)
  await checkPhoneField(page, page.getByTestId('wifi-key'), page.getByTestId('wifi-connect'))
})

test('finishing set-up leaves an Open button', async ({ page }) => {
  const printer = await setupPrinter(page)
  await identity(page, '8987')
  await page.goto('/printers/new/8987')
  await ready(page)
  await clickStep(page, 'new-printer-start')
  await clickStep(page, 'wifi-HomeWiFi')
  await page.getByTestId('wifi-key').fill('correct horse battery staple')
  await clickStep(page, 'wifi-connect')
  await clickStep(page, 'join-continue')
  await page.getByTestId('name-field').fill('Workshop')
  await clickStep(page, 'name-save')
  await clickStep(page, 'update-later')
  await clickStep(page, 'remote-skip')
  await expect(page.getByTestId('ready-later')).toBeVisible()
  await capture(page)
  printer.finishAtPanel()
  await expect(page.getByTestId('new-printer-open')).toHaveText('Open Workshop')
})

test('a link for another printer says so and offers no Start set-up; a bad id is not-found', async ({ page }) => {
  await setupPrinter(page)
  await identity(page, '8987')
  await page.goto('/printers/new/367a')
  await ready(page)
  await expect(page.getByTestId('new-printer-mismatch')).toContainText('367A')
  await expect(page.getByTestId('new-printer-start')).toHaveCount(0)
  await page.goto('/printers/new/hello-world')
  await ready(page)
  await expect(page.getByTestId('new-printer')).toHaveCount(0)
  await expect(page.getByText('404 Not Found')).toBeVisible()
  await expect(page.getByRole('link', { name: 'All printers', exact: true })).toBeVisible()
})

test('another printer answering: Start does not claim it by itself, and the mismatch shows', async ({ page }) => {
  const printer = await setupPrinter(page)
  await identity(page, '367a')
  await page.goto('/printers/new/8987')
  await ready(page)
  await expect(page.getByTestId('new-printer-mismatch')).toBeVisible()
  await page.waitForTimeout(3000)
  expect(printer.posts.map(p => p.path)).toEqual([])
})

test('a printer with no set-up (old software) says so instead of connecting forever', async ({ page }) => {
  await setupPrinter(page)
  await page.route('**/server/muon/setup', route => route.fulfill({ status: 404, json: { error: { message: 'Not found' } } }))
  await page.goto('/printers/new/8987')
  await ready(page)
  await clickStep(page, 'new-printer-start')
  await expect(page.getByTestId('setup-unavailable')).toContainText('can’t be set up from a phone yet')
  await expect(page.getByTestId('setup-connecting')).toHaveCount(0)
})
