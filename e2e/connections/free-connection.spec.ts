/**
 * KAN-14142: opening a printer and pressing always find a free connection, also in the middle of a search of the network.
 * The browser's own connections are what is tested, so nothing between the page and the printer is a route.
 */
import type { Page, Request } from '@playwright/test'
import { closed } from '../closed'
import { test, expect, ready } from '../fixtures'
import { headerStop } from '../control/stop-press'
import { BUDGET_MS } from './budgets'
import { ANOTHER_PRINTER_AT, PRINTER_AT, PRINTER_ID, RESOLVER, silentNetwork } from './silent-network'

// For this browser the home networks' addresses are on this computer (RESOLVER). Everything else goes to the proxy that refuses it.
test.use({ serviceWorkers: 'block', launchOptions: { args: [RESOLVER] }, proxy: closed('192.168.*', '10.*', '172.*'), homeNetwork: 'own' })
// One after the other: the network stands on fixed ports, which two tests at once would both want.
test.describe.configure({ mode: 'default' })
// Long enough for a search without a limit to use up all there is, and shorter than any system lets go of the first.
const SEARCHED_MS = 45_000
/** What the search of one origin may hold, and what an address that does not answer holds (ask-budget.ts). */
const MOST_HELD = 48
const PER_ASK = 2

const temperature = (page: Page) => page.getByText(/\d+\.\d\s*°/).first()
const goTo = (page: Page, path: string) => page.evaluate(path => {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}, path)

/** The asks nobody has answered, as the browser sent them. */
let unanswered: Set<Request>
let printer: Awaited<ReturnType<typeof silentNetwork>>
test.beforeEach(async ({ context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be given a network of its own')
  test.setTimeout(150_000)
  printer = await silentNetwork()
  unanswered = new Set()
  context.on('request', request => { if (/^http:\/\/(10|172|192\.168)\./.test(request.url()) && !request.url().includes(PRINTER_AT)) unanswered.add(request) })
  context.on('response', response => { unanswered.delete(response.request()) })
  await context.addInitScript(([at, id]) => {
    localStorage.setItem('appInstances', JSON.stringify([{ name: 'Boxwood 367a', apiUrl: `http://${at}`, socketUrl: `ws://${at}/websocket`, active: true, endpointId: id }]))
  }, [PRINTER_AT, PRINTER_ID])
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

test('KAN-14142: a press in the middle of a search reaches the printer in time, over the open connection and when it needs a new one', async ({ page }) => {
  await searching(page)
  await goTo(page, '/boxwood-367a')
  expect(await pressed(page)).toBeLessThan(BUDGET_MS.pressWhileSearching)
  printer.dropSockets()
  await page.waitForTimeout(3_000)
  expect(await pressed(page)).toBeLessThan(BUDGET_MS.pressWhileSearching)
})

test('KAN-14142: a reload in the middle of a search opens the printer again, and the search keeps to its share of the connections', async ({ page }) => {
  await searching(page)
  await goTo(page, '/boxwood-367a')
  const start = Date.now()
  await page.reload()
  await expect(temperature(page)).toBeVisible({ timeout: 60_000 })
  expect(Date.now() - start).toBeLessThan(BUDGET_MS.printersOwnPage)
  // The page after the reload searches too. What the one before it asked still counts.
  await goTo(page, '/')
  await page.waitForTimeout(10_000)
  expect(unanswered.size * PER_ASK).toBeLessThanOrEqual(MOST_HELD)
})

test('KAN-14142: two tabs that ask in the same moment share what is left', async ({ page, context }) => {
  const other = await context.newPage()
  const pages = [page, other]
  for (const tab of pages) {
    await tab.goto('/config.json')
    await tab.evaluate(() => import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'ask-budget.ts'].join('/')))
  }
  // Room for one more, as after a reload in the middle of a search.
  await page.evaluate(() => localStorage.setItem('muon-asks:left:before', JSON.stringify(Array.from({ length: 23 }, (_, i) => [`192.0.2.${i + 1}`, Date.now() + 100_000]))))
  const start = Date.now() + 1_000
  const passed = await Promise.all(pages.map((tab, n) => tab.evaluate(async ({ n, start }) => {
    const { untilAsk } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'ask-budget.ts'].join('/'))
    while (Date.now() < start) { /* the same moment in both */ }
    const asks = await Promise.all(Array.from({ length: 16 }, (_, i) => untilAsk(`198.51.100.${n * 100 + i + 1}`, { most: 48, patience: 1_000 })))
    return asks.filter(Boolean).length
  }, { n, start })))
  expect(passed[0] + passed[1]).toBe(1)
})

test('KAN-14142: a press reaches the printer in time while two tabs search and its own ways to other addresses are silent', async ({ page, context }) => {
  // The service lists the printer at addresses where nobody answers, as after a move to another network.
  const elsewhere = Array.from({ length: 6 }, (_, i) => `10.20.30.${i + 1}`)
  for (const tab of [page, await context.newPage()]) {
    await tab.route('**/v1/links/nearby', route => route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
      json: { printers: [{ printer_id: PRINTER_ID, name: 'Boxwood 367a', model: 'M1', linked: false, access: 'open', local_addrs: elsewhere }] }
    }))
  }
  const other = context.pages()[1]
  await other.goto('/boxwood-367a')
  await ready(other)
  await goTo(other, '/')
  await page.bringToFront()
  await searching(page)
  await goTo(page, '/boxwood-367a')
  await expect(headerStop(page)).toBeVisible()
  expect(unanswered.size * PER_ASK, 'both tabs together').toBeLessThanOrEqual(MOST_HELD)
  const dialled = new Set<string>()
  page.on('request', request => {
    const url = new URL(request.url())
    if (elsewhere.includes(url.hostname)) dialled.add(url.hostname)
  })
  // The first press is lost on the way: its ways to the other addresses are out when the second one comes.
  printer.dropSockets()
  printer.deaf = true
  await page.waitForTimeout(3_000)
  await headerStop(page).click()
  await expect.poll(() => dialled.size, { timeout: 8_000 }).toBeGreaterThan(0)
  printer.deaf = false
  expect(await pressed(page)).toBeLessThan(BUDGET_MS.pressWhileSearching)
})

test('KAN-14142: a press reaches the printer in time while pages of three origins search', async ({ page, context, baseURL }) => {
  // They cannot see each other's count: each keeps to its own share, and there is room for all three.
  const port = new URL(baseURL!).port
  for (const origin of [`http://127.0.0.1:${port}`, `http://${ANOTHER_PRINTER_AT}`]) {
    const other = await context.newPage()
    await other.route('**/config.json', route => route.fulfill({ json: { endpoints: [], blacklist: ['127.0.0.1', ANOTHER_PRINTER_AT], hosted: false, themePresets: [] } }))
    await other.goto(`${origin}/boxwood-367a`)
    await ready(other)
    await expect(temperature(other)).toBeVisible({ timeout: 30_000 })
    await goTo(other, '/')
  }
  await page.bringToFront()
  await searching(page)
  const origins = new Set([...unanswered].map(request => new URL(request.frame().url()).origin))
  expect(origins.size, 'all three search').toBe(3)
  expect(unanswered.size * PER_ASK).toBeLessThanOrEqual(3 * MOST_HELD)
  await goTo(page, '/boxwood-367a')
  printer.dropSockets()
  await page.waitForTimeout(3_000)
  expect(await pressed(page)).toBeLessThan(BUDGET_MS.pressWhileSearching)
})
