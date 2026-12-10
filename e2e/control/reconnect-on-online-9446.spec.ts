/**
 * KAN-9446 (and KAN-9451): a dropped network is said plainly and costs no retry storm, and Control
 * reconnects by itself when the network returns. A live, quiet-but-answering socket is never called dead.
 * Runs on both desktop and phone.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const DEV_MODE_ASKS = /\/server\/(aux|muon)\/dev_mode|database\?namespace=fluidd/

function countAsks (page: Page) {
  const seen = { n: 0 }
  page.on('request', request => { if (DEV_MODE_ASKS.test(request.url())) seen.n++ })
  return seen
}

test('KAN-9446: offline is said honestly, the asks stay bounded, and it reconnects with no click', async ({ page }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  const asks = countAsks(page)
  await page.goto('/control')
  await ready(page)
  await expect.poll(() => printer.socketOpens).toBeGreaterThan(0)
  await expect(page.getByTestId('connection-reconnecting')).toHaveCount(0)
  const opensBefore = printer.socketOpens

  await page.context().setOffline(true)
  await printer.offline()
  const banner = page.getByTestId('connection-reconnecting')
  await expect(banner).toContainText('This device is offline', { timeout: 20_000 })
  await expect(page.getByText('Could not connect to')).toHaveCount(0)

  // Nothing probes the printer's developer mode over and over while there is no network.
  const askedAtDrop = asks.n
  await page.waitForTimeout(8_000)
  expect(asks.n - askedAtDrop).toBeLessThanOrEqual(3)
  await expect(page.getByText('Could not connect to')).toHaveCount(0)

  // The network is back: no Try again press.
  printer.online()
  await page.context().setOffline(false)
  await expect(banner).toHaveCount(0, { timeout: 10_000 })
  expect(printer.socketOpens).toBeGreaterThan(opensBefore)
})

test('KAN-9451: a socket that keeps answering is never called dead, over a minute of fake time', async ({ page }) => {
  await page.clock.install()
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await page.goto('/control')
  await ready(page)
  await expect.poll(() => printer.socketOpens).toBeGreaterThan(0)
  const opens = printer.socketOpens
  // Steps of 8 s, with a real yield so the mock's frames reach the page between them.
  for (let t = 0; t < 60_000; t += 8_000) {
    await page.clock.runFor(8_000)
    await new Promise(resolve => setTimeout(resolve, 40))
    await expect(page.getByText('Could not connect to')).toHaveCount(0)
    await expect(page.getByTestId('connection-reconnecting')).toHaveCount(0)
  }
  // The app may settle one more socket early on (phone); a flap would open one every ~30 s, two or more in a minute.
  expect(printer.socketOpens).toBeLessThanOrEqual(opens + 1)
})
