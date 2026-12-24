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

// All printers itself: the `open` fixture would give a printer's own page, which has its stop in the bar.
test('on / there is no STOP button outside a menu', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/')
  await ready(page)
  await expect(page.locator('.app-header')).toBeVisible()
  // All printers, with its list: not a printer's own page.
  await expect(page.getByTestId('page-title')).toBeVisible()
  await expect(page.locator('[data-tid^="printer-tile-"]').first()).toBeVisible()
  await expect(stopButtons(page)).toHaveCount(0)
  // The printer's own page has exactly one, in its bar.
  await open('/')
  await expect(stopButtons(page)).toHaveCount(1)
})

test('with no printer open the account menu has no stop', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the phone bar of a printer has no account button')
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  // A page with no printer of its own to open.
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), endpoints: [], blacklist: ['localhost', '127.0.0.1'] } })
  })
  await page.goto('/')
  await ready(page)
  await page.getByTestId('topbar-more').click()
  await expect(page.getByTestId('signed-out-menu')).toBeVisible()
  await expect(page.getByTestId('estop')).toHaveCount(0)
})

test('the menu opens above a panel that was open, and above a dialog that comes after it', async ({ page, open }) => {
  const printer = await printerPage(page, open, '/wifi')
  await page.goto('/wifi?share=1')
  await ready(page)
  await expect(page.locator('.sshare, .sacct').first()).toBeVisible()
  await pressStop(page)
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await page.goto('/wifi')
  await ready(page)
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

test('without access, the one stop is the top bar\'s', async ({ page }) => {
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
    localSession.refused = { apiUrl: store.state.config.apiUrl, printerId: 'mockendpointboxwood367a' }
  })
  const card = page.getByTestId('nearby-stop')
  // The one stop is the top bar's, beside the printer's name; the screen adds none of its own (KAN-13215).
  await expect(card).toHaveCount(0)
  await expect(stopButtons(page)).toHaveCount(1)
  await pressStop(page)
  await expect.poll(() => stops).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText('Boxwood stopped.')
})

test('without access and with no id yet, the stop still goes, said to be not confirmed', async ({ page }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.offline = true
  // It cannot say who it is, at the address either: with an identity there, the screen learns its id and it is proven.
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({ status: 404, json: {}, headers: CORS }))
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
  // The one stop is the top bar's, beside the printer's name; the screen adds none of its own (KAN-13215).
  await expect(card).toHaveCount(0)
  await expect(stopButtons(page)).toHaveCount(1)
  await pressStop(page)
  await expect.poll(() => stops).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText('NOT confirmed: sent to localhost:')
  await expect(page.getByTestId('stop-notice')).toContainText(/not confirmed/i)
})
