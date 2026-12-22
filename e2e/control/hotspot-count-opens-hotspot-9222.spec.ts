/**
 * KAN-9222 (Jack, 8 Dec): the device-count tab bottom-left (above the network
 * badge) is clickable and opens the networking settings, scrolled to the
 * Hotspot card, which lists the connected devices under Hotspot.
 *
 * The printer's stations answer is faked with page.route. No printer is touched.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

test.use({ signedIn: true, serviceWorkers: 'block' })

const STATIONS = '**/server/aux/wifi/ap/stations'
const count = (page: Page) => page.getByTestId('hotspot-count')

test.beforeEach(async ({ page }) => { await usePrinter(page, PRESETS.idleHomed()) })

test('clicking the rail device count lands on networking settings with the device list', async ({ page, open }) => {
  await page.route(STATIONS, route => route.fulfill({
    json: {
      up: true,
      count: 2,
      auto_off_at: null,
      requester_on_ap: false,
      clients: [
        { name: 'Jack phone', ip: '10.42.0.7', mac: 'aa:bb:cc:••:••:ef', connected_s: 720, signal_dbm: -52, you: true },
        { name: null, ip: '10.42.0.9', mac: '11:22:33:••:••:99', connected_s: 30, signal_dbm: null, you: false }
      ]
    }
  }))
  await open('/')
  await expect(count(page)).toBeVisible()
  await expect(count(page)).toHaveAttribute('aria-label', "2 devices on the printer's hotspot")

  await count(page).click()

  await expect.poll(() => page.url()).toContain('/wifi#hotspot')
  await expect(page.getByTestId('wifi-page')).toBeVisible()
  const card = page.getByTestId('hotspot-card')
  await expect(card).toBeVisible()
  const clients = card.getByTestId('hotspot-clients')
  await expect(clients).toBeVisible()
  const rows = card.getByTestId('hotspot-client')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Jack phone')
  await expect(rows.nth(1)).toContainText('Unnamed device')
})
