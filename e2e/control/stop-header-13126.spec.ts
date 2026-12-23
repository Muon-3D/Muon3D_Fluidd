/**
 * KAN-13126: no STOP button outside a menu anywhere. A printer's page has a three-dot menu in its top bar whose first
 * entry is Emergency stop, also before anything has loaded; the page that says there is no access has the same menu.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { pressStop, stopEntry, stopMenu } from './stop-press'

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

for (const path of ['/', '/wifi', '/control', '/camera', '/jobs', '/settings']) {
  test(`on ${path} there is no STOP button outside a menu`, async ({ page, open }) => {
    await printerPage(page, open, path)
    await expect(page.locator('.app-header')).toBeVisible()
    await expect(stopButtons(page)).toHaveCount(0)
  })
}

test('the menu in the top bar: Emergency stop first, red, named, and one press sends it', async ({ page, open }) => {
  const printer = await printerPage(page, open, '/wifi')
  await stopMenu(page).click()
  const items = page.locator('.menuable__content__active [role="menuitem"]')
  await expect(items.first()).toHaveText('Emergency stop, Boxwood')
  await expect(items.first()).toHaveCSS('background-color', 'rgb(224, 36, 31)')
  await items.first().click()
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await expect(page.getByTestId('stop-notice')).toContainText('Stopped Boxwood')
  await expect(page.locator('.v-dialog--active')).toHaveCount(0)
})

test.describe('signed out on a computer', () => {
  test('there is one three-dot button, with Emergency stop first above the account rows', async ({ page, open, isMobile }) => {
    test.skip(isMobile, 'the phone bar of a printer has no account button')
    const printer = await printerPage(page, open, '/wifi')
    await expect(page.locator('.app-header').getByRole('button', { name: /^More/ })).toHaveCount(1)
    await stopMenu(page).click()
    const items = page.locator('.menuable__content__active [role="menuitem"]')
    await expect(items.first()).toHaveText('Emergency stop, Boxwood')
    await expect(items.first()).toHaveCSS('background-color', 'rgb(224, 36, 31)')
    await items.first().click()
    await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  })

  test('with no printer open the account menu has no stop', async ({ page, isMobile }) => {
    test.skip(isMobile, 'as above')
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
})

test('the menu opens above a panel that was open, and above a dialog that comes after it', async ({ page, open }) => {
  const printer = await printerPage(page, open, '/wifi')
  await page.goto('/wifi?share=1')
  await expect(page.locator('.sshare, .sacct').first()).toBeVisible()
  await pressStop(page)
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await page.goto('/wifi')
  await stopMenu(page).click()
  await page.evaluate(() => { (document.querySelector('.v-application') as any).__vue__.$confirm('Sure?', { title: 'A question', persistent: true }) })
  await expect(page.locator('.v-dialog--active')).toBeVisible()
  await stopEntry(page).click()
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(2)
})

test('a press beside the entry, anywhere in the menu, leaves the menu open', async ({ page, open }) => {
  const printer = await printerPage(page, open, '/wifi')
  await stopMenu(page).click()
  await expect(stopEntry(page)).toBeVisible()
  await page.waitForTimeout(400)
  // Every point of the menu's panel that is not the entry: whatever is pressed there, the menu stays.
  const panel = page.locator('.menuable__content__active')
  const box = (await panel.boundingBox())!
  for (const [x, y] of [[3, box.height - 3], [box.width - 3, box.height - 3], [3, 3], [box.width - 3, 3]]) {
    await page.mouse.click(box.x + x, box.y + y)
    if (!printer.called('printer.emergency_stop').length) await expect(stopEntry(page)).toBeVisible()
    else await stopMenu(page).click()
  }
})

test('a press just inside any edge of the entry is sent', async ({ page, open }) => {
  const printer = await printerPage(page, open, '/wifi')
  let sent = 0
  for (const [fx, fy, dx, dy] of [[0.5, 0, 0, 2], [0.5, 1, 0, -2], [0, 0.5, 2, 0], [1, 0.5, -2, 0]]) {
    await stopMenu(page).click()
    await expect(stopEntry(page)).toBeVisible()
    let last = ''
    await expect.poll(async () => {
      const now = JSON.stringify(await stopEntry(page).boundingBox())
      const same = now === last
      last = now
      return same
    }, { intervals: [200] }).toBe(true)
    // The red entry, to its very edges: what is beside it keeps the menu open (the test above).
    const box = (await stopEntry(page).boundingBox())!
    await page.mouse.click(box.x + box.width * fx + dx, box.y + box.height * fy + dy)
    await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(++sent)
  }
})

test('the keyboard opens the menu and sends it, and the shortcut still sends at once', async ({ page, open, isMobile }) => {
  test.skip(isMobile, 'a phone has no keys')
  const printer = await printerPage(page, open, '/wifi')
  await stopMenu(page).focus()
  await page.keyboard.press('Enter')
  await expect(stopEntry(page)).toBeVisible()
  // Signed out on a computer the focus is on the entry already; in the stop's own menu an arrow reaches it.
  if (!await stopEntry(page).evaluate(el => el === document.activeElement)) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await page.keyboard.press('Control+Shift+E')
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(2)
})

test('with the printer unreachable from the start, the menu is there and says what came of the press', async ({ page }) => {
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
  await expect(page.getByTestId('stop-notice')).toContainText(/NOT confirmed|did NOT reach/, { timeout: 10_000 })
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
  await stopEntry(page).click()
  await expect.poll(() => stops).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText('Stopped')
})
