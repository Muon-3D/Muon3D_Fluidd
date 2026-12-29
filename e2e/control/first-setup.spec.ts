/**
 * Setting up a printer that comes out of its box, every way there is, against a printer with the rules of the real one
 * (./new-printer-fake.ts): nobody has pressed its knob, and nothing but its set-up answers.
 */
import type { Page } from '@playwright/test'
import { expect, ready, test } from '../fixtures'
import { HOTSPOT, NewPrinter, carryOn, newPrinterOverBluetooth, servedByNewPrinter } from './new-printer-fake'

test.use({ signedIn: false, serviceWorkers: 'block' })

const card = (page: Page) => page.locator('.setup-step')
const title = (page: Page) => card(page).locator('h1')
/** Red or not: no message about a refused request comes up. */
const complaints = (page: Page) => page.locator('.v-snack__content, .v-alert, [role="alert"]')

test.describe('its own page, over its hotspot', () => {
  test('its address opens the set-up by itself, and no refusal is shown', async ({ page }) => {
    const { refused } = await servedByNewPrinter(page)
    await page.goto(`${HOTSPOT}/`)
    await ready(page)
    await expect(page.getByRole('heading', { name: /Set up/ })).toBeVisible()
    await expect(page.getByText(/not available yet|nobody has pressed/)).toHaveCount(0)
    await expect(complaints(page)).toHaveCount(0)
    test.info().annotations.push({ type: 'refused', description: refused().join('\n') })
  })

  test('Start goes on to the Wi-Fi networks', async ({ page }) => {
    await servedByNewPrinter(page)
    await page.goto(`${HOTSPOT}/setup`)
    await ready(page)
    await page.getByTestId('setup-start').click()
    await expect(title(page)).toHaveText('Choose Wi-Fi')
  })
})

test('Control on the web over Bluetooth goes from the characters to the Wi-Fi networks', async ({ page }) => {
  const printer = await newPrinterOverBluetooth(page)
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'Look nearby' }).click()
  await page.getByTestId('found-set-up').click()
  const sheet = page.getByTestId('ble-sheet')
  await expect(sheet.getByTestId('setup-ble-compare')).toBeVisible()
  // What this page shows is what the printer's screen shows.
  const shown = (await sheet.getByTestId('ble-sas').getAttribute('aria-label'))!.replace(/\s/g, '')
  expect(shown).toBe(printer.onScreen)
  await sheet.getByTestId('ble-sas-match').click()
  await sheet.getByTestId('setup-start').click()
  await expect(title(page)).toHaveText('Choose Wi-Fi')
})

export const _ = { NewPrinter, carryOn }
