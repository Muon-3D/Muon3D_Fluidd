/**
 * KAN-4371: small fixes from the Opus review of train 17.1 (Army demo, offline, hotspot + Bluetooth), as the person sees them.
 *
 * - The hotspot badge over the phone's tab bar is not a button: a tap on it reaches what is under it.
 * - Only the printer reached through its own hotspot describes that route (in its tooltip since KAN-10441).
 *
 * (The grant retry and the 8 s `/v1/me` timeout have no screen of their own: unit specs in muon-ble/__tests__/granted-role-retry.spec.ts
 * and muon-cloud/__tests__/me-timeout.spec.ts.) The printers are the shared mock and page.route fakes; no real printer is asked.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters, PRINTER } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'

test.use({ serviceWorkers: 'block' })

const STATIONS = '**/server/aux/wifi/ap/stations'
const SECOND = { id: '8f21abcd'.repeat(8), name: 'Sloe 8f21' }
const SECOND_URL = `http://127.0.0.1:${MOCK_PORT}`

async function stations (page: Page, body: unknown) {
  await page.route(STATIONS, route => route.fulfill({ json: body }))
}

/** Boxwood (the mock, on localhost) is the active local printer; a second one is saved in this browser. */
async function twoLocalPrinters (page: Page) {
  await usePrinter(page, PRESETS.idleHomed())
  await page.addInitScript(([apiUrl, name, endpointId]) => {
    // The second printer joins the saved list once the app has written its own.
    const add = () => {
      try {
        const saved = JSON.parse(localStorage.getItem('appInstances') ?? '[]')
        if (!saved.some((i: { endpointId?: string }) => i.endpointId === endpointId)) {
          saved.push({ apiUrl, name, endpointId, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: false })
          localStorage.setItem('appInstances', JSON.stringify(saved))
        }
      } catch { /* nothing saved yet */ }
    }
    add()
    window.addEventListener('pagehide', add)
  }, [SECOND_URL, SECOND.name, SECOND.id])
}

const homeCards = (page: Page) => page.locator('article[data-tid^="printer-tile-"]')

test.describe('the hotspot badge on the phone tab bar (KAN-9222)', () => {
  test('a tap on the badge opens the hotspot card, and the tabs still work', async ({ page, isMobile }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await stations(page, { up: true, count: 2, auto_off_at: null })
    await page.goto(PRINTER)
    await ready(page)
    const badge = page.locator('[data-tid="hotspot-count"]')
    await expect(badge).toBeVisible()
    if (!isMobile) {
      // The desktop rail holds it: there is no tab bar to cover.
      await expect(page.locator('.app-tab-bar__tabs')).toHaveCount(0)
      return
    }
    // It used to be a badge that let the tap through; since KAN-9222 it is the way into the Hotspot card, so the tap lands on it.
    const box = (await badge.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    expect(await page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('[data-tid="hotspot-count"]'), [x, y])).toBe(true)
    await page.touchscreen.tap(x, y)
    await expect.poll(() => page.url()).toContain('/wifi#hotspot')
    await expect(page.getByTestId('hotspot-card')).toBeVisible()
    // Every tab is still reachable.
    await page.getByTestId('tab-more').tap()
    await expect(page.locator('.v-bottom-sheet--active, .v-dialog--active').first()).toBeVisible()
  })
})

async function openLocalTooltip (card: Locator, isMobile: boolean) {
  const icon = card.getByTestId('route-icon-lan')
  if (isMobile) await icon.tap()
  else await icon.hover()
  const tooltip = card.getByRole('tooltip')
  await expect(tooltip).toBeVisible()
  return tooltip
}

test.describe('"Through hotspot" is for the printer reached through its own hotspot', () => {
  test('two local printers: only the hotspot route tooltip says Through hotspot', async ({ page, isMobile }) => {
    await twoLocalPrinters(page)
    await stations(page, { up: true, count: 1, auto_off_at: null, requester_on_ap: true })
    await page.goto(PRINTER)
    await ready(page)
    await expect(page.locator('[data-tid="hotspot-count"]')).toBeVisible()
    await goToAllPrinters(page)
    await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
    const tiles = homeCards(page)
    await expect(tiles.first()).toBeVisible()
    const boxwood = tiles.filter({ hasText: /Boxwood/i })
    await expect(tiles.filter({ hasText: /Sloe/i })).toBeVisible()
    await expect(tiles.filter({ hasText: 'Through hotspot' })).toHaveCount(0)
    const tooltip = await openLocalTooltip(boxwood, isMobile)
    await expect(tooltip).toContainText('Through hotspot')
  })

  test('on this network: the local route tooltip describes a direct connection', async ({ page, isMobile }) => {
    await twoLocalPrinters(page)
    await stations(page, { up: true, count: 1, auto_off_at: null, requester_on_ap: false })
    await page.goto(PRINTER)
    await ready(page)
    await expect(page.locator('[data-tid="hotspot-count"]')).toBeVisible()
    await goToAllPrinters(page)
    const cards = homeCards(page)
    const boxwood = cards.filter({ hasText: /Boxwood/i })
    await expect(boxwood).toBeVisible()
    await expect(boxwood).not.toContainText('Wi-Fi · this network')
    await expect(cards.filter({ hasText: 'Through hotspot' })).toHaveCount(0)
    const tooltip = await openLocalTooltip(boxwood, isMobile)
    await expect(tooltip).toContainText('Direct on this network')
    await expect(tooltip).not.toContainText('Through hotspot')
  })
})
