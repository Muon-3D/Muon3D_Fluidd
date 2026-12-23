/**
 * KAN-13126, KAN-13215: a printer's page has its stop in the top bar (header-stop-13215.spec.ts), also before anything has
 * loaded. All printers has none outside a card's menu, and the page that says there is no access keeps its menu.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { headerStop, pressStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** Buttons that say STOP or Emergency stop and are not entries of a menu. "Stop print" (cancel) is not the emergency stop. */
const stopButtons = (page: Page) => page.getByRole('button', { name: /^(e-?stop|stop|emergency stop)/i }).and(page.locator(':not([role="menuitem"]):not(:has-text("Stop print"))'))

async function printerPage (page: Page, open: (path: string) => Promise<void>, path: string) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await open(path)
  return printer
}

test('on / there is no STOP button outside a menu', async ({ page, open }) => {
  await printerPage(page, open, '/')
  await expect(page.locator('.app-header')).toBeVisible()
  await expect(stopButtons(page)).toHaveCount(0)
})

test('the menu opens above a panel that was open, and above a dialog that comes after it', async ({ page, open }) => {
  const printer = await printerPage(page, open, '/wifi')
  await page.goto('/wifi?share=1')
  await expect(page.locator('.sshare, .sacct').first()).toBeVisible()
  await pressStop(page)
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await page.goto('/wifi')
  await page.evaluate(() => { (document.querySelector('.v-application') as any).__vue__.$confirm('Sure?', { title: 'A question', persistent: true }) })
  await expect(page.locator('.v-dialog--active')).toBeVisible()
  await headerStop(page).click()
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(2)
})

test('with the printer unreachable from the start, the stop is there and says what came of the press', async ({ page }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.offline = true
  const sent: string[] = []
  await page.route(`http://localhost:${MOCK_PORT}/**`, route => {
    if (route.request().url().endsWith('/printer/emergency_stop') && route.request().method() === 'POST') sent.push('stop')
    return route.abort('connectionrefused')
  })
  await page.goto('/wifi')
  await pressStop(page)
  await expect.poll(() => sent.length).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText(/is not confirmed|did NOT reach|Not connected to/, { timeout: 10_000 })
})

test('without access, the screen has the same menu, and no STOP button', async ({ page }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.offline = true
  let stops = 0
  await page.route(`http://localhost:${MOCK_PORT}/muon/session`, route => route.fulfill({ json: { nearby_estop: true }, headers: CORS }))
  await page.route(`http://localhost:${MOCK_PORT}/printer/emergency_stop`, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    stops++
    return route.fulfill({ json: { result: 'ok' }, headers: CORS })
  })
  await page.goto('/wifi')
  await expect(page.locator('[data-tid^="connection-"]').first()).toBeVisible()
  await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const { localSession } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'local-session.ts'].join('/'))
    localSession.refused = { apiUrl: store.state.config.apiUrl, printerId: null }
  })
  const card = page.getByTestId('nearby-stop')
  await expect(card).toBeVisible()
  await expect(stopButtons(page)).toHaveCount(0)
  await card.getByTestId('estop-menu').click()
  await page.locator('[data-tid="estop"]:visible').click()
  await expect.poll(() => stops).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText('stopped.')
})
