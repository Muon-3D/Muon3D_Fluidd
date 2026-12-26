/**
 * KAN-14142: opening a printer and pressing always find a free connection, also in the middle of a search of the network.
 * The browser's own connections are what is tested, so nothing between the page and the printer is a route.
 */
import type { Page, Request } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { headerStop } from '../control/stop-press'
import { BUDGET_MS } from './budgets'
import { PRINTER_AT, RESOLVER, silentNetwork } from './silent-network'

test.use({ serviceWorkers: 'block', launchOptions: { args: [RESOLVER] } })
// Long enough for a search without a limit to use up all there is, and shorter than any system lets go of the first.
const SEARCHED_MS = 45_000
/** What the search of one origin may hold, and what an address that does not answer holds (ask-budget.ts). */
const MOST_HELD = 64
const PER_ASK = 2

const temperature = (page: Page) => page.getByText(/\d+\.\d\s*°/).first()
const goTo = (page: Page, path: string) => page.evaluate(path => {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}, path)

/** The asks nobody has answered, as the browser sent them. */
let unanswered: Set<Request>
let printer: Awaited<ReturnType<typeof silentNetwork>>
test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be given a network of its own')
  test.setTimeout(150_000)
  printer = await silentNetwork()
  unanswered = new Set()
  page.on('request', request => { if (/^http:\/\/(10|172|192\.168)\./.test(request.url()) && !request.url().includes(PRINTER_AT)) unanswered.add(request) })
  page.on('response', response => { unanswered.delete(response.request()) })
  await page.addInitScript(at => {
    localStorage.setItem('appInstances', JSON.stringify([{ name: 'Boxwood', apiUrl: `http://${at}`, socketUrl: `ws://${at}/websocket`, active: true }]))
  }, PRINTER_AT)
})
test.afterEach(async () => { await printer?.close() })

/** The printer open, then half a minute at All printers, where the search runs. Returns the printer's own page. */
async function searching (page: Page) {
  await page.goto('/boxwood-367a')
  await ready(page)
  await expect(temperature(page)).toBeVisible({ timeout: 30_000 })
  await goTo(page, '/')
  await expect(page.getByTestId('view-grid')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(SEARCHED_MS)
  expect(unanswered.size, 'the search ran').toBeGreaterThan(0)
}

async function pressed (page: Page) {
  const before = printer.stops.length
  const at = Date.now()
  await headerStop(page).click()
  await expect.poll(() => printer.stops.length, { timeout: 8_000, intervals: [20] }).toBeGreaterThan(before)
  return printer.stops[before].at - at
}

test('KAN-14142: a press in the middle of a search reaches the printer in time, over the open connection', async ({ page }) => {
  await searching(page)
  await goTo(page, '/boxwood-367a')
  expect(await pressed(page)).toBeLessThan(BUDGET_MS.pressWhileSearching)
})

test('KAN-14142: a press in the middle of a search finds a free connection when it needs a new one', async ({ page }) => {
  await searching(page)
  await goTo(page, '/boxwood-367a')
  await expect(headerStop(page)).toBeVisible()
  printer.dropSockets()
  await page.waitForTimeout(3_000)
  expect(await pressed(page)).toBeLessThan(BUDGET_MS.pressWhileSearching)
})

test('KAN-14142: a search never holds more than its share of the browser\'s connections, a reload in the middle of it included', async ({ page }) => {
  await searching(page)
  await page.reload()
  await ready(page)
  await goTo(page, '/')
  await page.waitForTimeout(10_000)
  expect(unanswered.size * PER_ASK).toBeLessThanOrEqual(MOST_HELD)
})

test('KAN-14142: a reload in the middle of a search opens the printer again', async ({ page }) => {
  await searching(page)
  await goTo(page, '/boxwood-367a')
  const start = Date.now()
  await page.reload()
  await expect(temperature(page)).toBeVisible({ timeout: 60_000 })
  expect(Date.now() - start).toBeLessThan(BUDGET_MS.printersOwnPage)
})
