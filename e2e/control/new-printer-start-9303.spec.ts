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

test('?from=hotspot makes row 1 the hotspot, and an uppercase id still opens', async ({ page }) => {
  await setupPrinter(page)
  await identity(page, '8a7f')
  await page.goto('/printers/new/8A7F?from=hotspot')
  await ready(page)
  await expect(page.getByTestId('new-printer-step-wifi')).toContainText("Join the printer's hotspot")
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
