/**
 * KAN-9303, frames 2.22f (desktop) and 2.22j (phone): the start of set-up at
 * /printers/new/{id}. The printer's muon_setup is faked (./setup-printer.ts);
 * no printer is touched.
 */
import type { Page } from '@playwright/test'
import { expect, ready, test } from '../fixtures'
import { setupPrinter } from './setup-printer'

const identity = (page: Page, suffix: string) =>
  page.route('**/server/muon/identity', route => route.fulfill({ json: { result: { suffix } } }))

const rows = (page: Page) => page.getByTestId('new-printer-rows')

test('the start page shows the three steps, and Not now goes back to Printers', async ({ page }) => {
  await setupPrinter(page)
  await page.goto('/printers/new/8987')
  await ready(page)
  await expect(page.getByTestId('new-printer')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Set up your M1' })).toBeVisible()
  await expect(page.getByText('NEW PRINTER', { exact: true })).toBeVisible()
  await expect(rows(page)).toContainText('Join Wi-Fi')
  await expect(rows(page)).toContainText('Name it')
  await expect(rows(page)).toContainText('Add to your account')
  await expect(page.getByText('Anyone nearby can set up a new printer.')).toBeVisible()
  await expect(page.getByTestId('new-printer-start')).toBeVisible()
  await page.getByTestId('new-printer-not-now').click()
  await expect(page).not.toHaveURL(/printers\/new/)
  await expect(page).toHaveURL(/\/(\?.*)?$/)
  await expect(page.getByTestId('new-printer')).toHaveCount(0)
})

test('Start set-up goes on to step 1 through the muon-setup service', async ({ page }) => {
  await setupPrinter(page)
  await page.goto('/printers/new/8987')
  await ready(page)
  await page.getByTestId('new-printer-start').click()
  await expect(page.getByTestId('new-printer-walk')).toBeVisible()
  await expect(page.getByTestId('setup-start')).toBeVisible()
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
})

// KAN-9302: arriving from the printer's hotspot starts set-up by itself.
test('?from=hotspot starts set-up once, as if Start set-up was pressed, and survives a reload', async ({ page }) => {
  const printer = await setupPrinter(page)
  await page.goto('/printers/new/8987?from=hotspot')
  await ready(page)
  await expect(page.getByTestId('new-printer-walk')).toBeVisible()
  await expect(page.getByTestId('setup-start')).toBeVisible()
  // Once the owner goes on, this tab is the printer's driver; a reload resumes with no start button first.
  await page.getByTestId('setup-start').click()
  await expect.poll(() => printer.state.driver?.client_id).toBeTruthy()
  await page.reload()
  await ready(page)
  await expect(page.getByTestId('new-printer-walk')).toBeVisible()
  await expect(page.getByTestId('new-printer-start')).toHaveCount(0)
})

test('?from=hotspot does not start when another printer, already running, or already set up', async ({ page }) => {
  const printer = await setupPrinter(page)
  await identity(page, '8987')
  await page.goto('/printers/new/367a?from=hotspot')
  await ready(page)
  await expect(page.getByTestId('new-printer-mismatch')).toBeVisible()
  await expect(page.getByTestId('new-printer-walk')).toHaveCount(0)
  printer.state.state = 'in_progress'
  printer.state.driver = { kind: 'panel', client_id: 'the-panel', since: 1, renewed: 1, lapsed: false }
  await page.goto('/printers/new/8987?from=hotspot')
  await ready(page)
  await expect(page.getByTestId('new-printer-step-wifi')).toContainText("Join the printer's hotspot")
  await expect(page.getByTestId('new-printer-walk')).toHaveCount(0)
  expect(printer.posts.filter(p => p.path === 'driver')).toHaveLength(0)
})

test('?from=hotspot: Not now while it starts leaves for Printers without starting', async ({ page }) => {
  const printer = await setupPrinter(page)
  await page.route('**/server/muon/setup', async route => {
    await new Promise(resolve => setTimeout(resolve, 1500))
    await route.fallback()
  })
  await page.goto('/printers/new/8987?from=hotspot')
  await expect(page.getByTestId('new-printer-starting')).toContainText('Starting set-up')
  await page.getByTestId('new-printer-starting-not-now').click()
  await expect(page).not.toHaveURL(/printers\/new/)
  expect(printer.posts.filter(p => p.path === 'driver')).toHaveLength(0)
})
