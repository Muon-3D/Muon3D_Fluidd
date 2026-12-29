import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { reachOnLan, routeCounts, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT } from '../ports'

test.use({ signedIn: true, serviceWorkers: 'block' })

const where = (page: Page) => page.evaluate(async () => {
  const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
  return m.where()
})

test.beforeEach(async ({ page, account }) => {
  await useAllRoutes(page, account)
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    json: { name: 'Boxwood', display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' },
    headers: { 'access-control-allow-origin': '*' }
  }))
})

async function startOnRoute (page: Page, mode: 'cloud' | 'ble') {
  const startBle = mode === 'ble'
  await page.goto('/')
  await ready(page)
  await goToAllPrinters(page)
  await page.getByTestId('view-list').click()
  await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).click()
  await page.locator('.v-list-item').getByText(startBle ? 'Connect over Bluetooth' : 'Connect over the cloud', { exact: true }).click()
  await expect.poll(() => where(page)).toMatchObject({ socketOpen: true, mode, carrying: startBle })
  await expect(page).toHaveURL(/\/boxwood-367a$/)
  await goToAllPrinters(page)
}

async function openConnection (page: Page) {
  await page.getByTestId('view-grid').click()
  await page.getByRole('button', { name: `More actions for ${ROUTE_PRINTER.name}`, exact: true }).click()
  await page.getByTestId('card-menu-connection').click()
  await expect(page.getByTestId('connection-submenu')).toBeVisible()
}

// Red now and then with the card's menu never appearing, cause not yet found (KAN-13918).
test('Auto counts down in Connection when the live cloud socket drops', async ({ page }) => {
  await startOnRoute(page, 'cloud')
  await openConnection(page)
  await page.getByTestId('connection-prefer-auto').click()
  await expect.poll(() => where(page)).toMatchObject({ mode: 'auto', socketOpen: true })
  await expect(page).toHaveURL(/\/boxwood-367a$/)
  await goToAllPrinters(page)
  await openConnection(page)
  // Let the Auto controller observe the live route before cutting it.
  await expect(page.getByTestId('connection-badge-cloud')).toHaveText('Active')
  await page.waitForTimeout(1500)
  await page.evaluate(() => (window as any).__e2eRoute.cloud(false))
  const banner = page.getByTestId('lost-connection-text')
  await expect(banner).toHaveText(/^Lost connection · reconnecting over the cloud… [1-9]\d? s$/)
  const first = await banner.innerText()
  await expect(banner).not.toHaveText(first)
  await expect(banner).toBeVisible()
})

test('Reconnect Bluetooth reuses the remembered device from the card menu', async ({ page }) => {
  await startOnRoute(page, 'cloud')
  await page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
    await m.hearNearby()
  })
  await page.getByTestId('view-grid').click()
  await page.getByRole('button', { name: `More actions for ${ROUTE_PRINTER.name}`, exact: true }).click()
  const chooserCount = () => page.evaluate(() => (window as any).__e2eRoute.chooserAsks)
  const before = await chooserCount()
  await page.getByRole('menuitem', { name: 'Reconnect Bluetooth' }).click()
  await expect.poll(() => where(page)).toMatchObject({ socketOpen: true, mode: 'ble', carrying: true })
  expect(await chooserCount()).toBe(before)
})

for (const mode of ['lan', 'cloud', 'ble'] as const) {
  test(`card Connection switches to ${mode} and holds it`, async ({ page }) => {
    // Start on a different transport so merely recording a preference cannot pass.
    await startOnRoute(page, mode === 'cloud' ? 'ble' : 'cloud')
    await reachOnLan(page)
    if (mode === 'ble') {
      await page.evaluate(async () => {
        const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
        await m.hearNearby()
      })
    }
    await openConnection(page)
    await page.getByTestId(`connection-row-${mode}`).locator('.connection-row__name').click()
    await expect.poll(() => where(page)).toMatchObject({
      socketOpen: true,
      mode,
      carrying: mode === 'ble',
      activeCloud: mode === 'lan' ? null : ROUTE_PRINTER.id,
      ...(mode === 'lan' ? { apiUrl: `http://localhost:${MOCK_PORT}` } : {})
    })
    if (mode !== 'lan') expect((await routeCounts(page)).routes.at(-1)).toBe(mode)
  })
}

for (const mode of ['ble', 'cloud'] as const) {
  test(`tapping the live ${mode} route keeps the session and link open`, async ({ page }) => {
    const ble = mode === 'ble'
    await startOnRoute(page, mode)
    await openConnection(page)
    if (!ble) {
      // Release the relay choice. Cloud is still the best available transport.
      await page.getByTestId('connection-prefer-auto').click()
      await expect.poll(() => where(page)).toMatchObject({ mode: 'auto', socketOpen: true })
      await expect(page).toHaveURL(/\/boxwood-367a$/)
      await goToAllPrinters(page)
      await openConnection(page)
    }
    await expect(page.getByTestId(`connection-badge-${mode}`)).toHaveText(ble ? 'Held' : 'Active')
    const before = await routeCounts(page)
    const links = () => page.evaluate(() => (window as any).__e2eRoute.links.size)
    if (ble) expect(await links()).toBe(1)
    await page.getByTestId(`connection-row-${mode}`).click()
    await expect(page.getByTestId('connection-submenu')).toBeHidden()
    await expect.poll(() => where(page)).toMatchObject({ socketOpen: true, mode, carrying: ble })
    const after = await routeCounts(page)
    expect(after.linkEvents).toEqual(before.linkEvents)
    expect(after.sessionEvents).toEqual(before.sessionEvents)
    expect(after.dials).toBe(before.dials)
    expect(after.closes).toBe(before.closes)
    if (ble) expect(await links()).toBe(1)
  })
}

for (const route of ['lan', 'ble'] as const) {
  test(`the ${route} icon opens that route directly`, async ({ page }) => {
    await startOnRoute(page, 'cloud')
    await reachOnLan(page)
    if (route === 'ble') {
      await page.evaluate(async () => {
        const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
        await m.hearNearby()
      })
    }
    await page.getByTestId('view-grid').click()
    const card = page.locator('article').filter({ hasText: ROUTE_PRINTER.name })
    await card.getByTestId(`route-icon-${route}`).click()
    await expect.poll(() => where(page)).toMatchObject({
      socketOpen: true,
      carrying: route === 'ble',
      activeCloud: route === 'lan' ? null : ROUTE_PRINTER.id
    })
  })
}

test('Reconnect offers search when a disconnected device is still permitted but out of range', async ({ page }) => {
  await startOnRoute(page, 'ble')
  await page.getByTestId('view-grid').click()
  const menu = page.getByRole('button', { name: `More actions for ${ROUTE_PRINTER.name}`, exact: true })
  await menu.click()
  await page.getByRole('menuitem', { name: 'Disconnect Bluetooth' }).click()
  await expect.poll(() => where(page)).toMatchObject({ carrying: false })
  const before = await page.evaluate(() => {
    const state = (window as any).__e2eRoute
    state.device.gatt.connect = async () => { throw new DOMException('Out of range', 'NetworkError') }
    return state.chooserAsks
  })
  await menu.click()
  await page.getByRole('menuitem', { name: 'Reconnect Bluetooth' }).click()
  const search = page.getByTestId('route-choice-search-bluetooth')
  await expect(search).toBeVisible({ timeout: 45_000 })
  const asks = () => page.evaluate(() => (window as any).__e2eRoute.chooserAsks)
  expect(await asks()).toBe(before)
  await search.click()
  await expect.poll(asks).toBe(before + 1)
})

test('Auto shows Next and Then through LAN loss until Cloud takes over', async ({ page, browserName }) => {
  test.setTimeout(180_000)
  const sockets = new Set<import('@playwright/test').WebSocketRoute>()
  let up = true
  await page.routeWebSocket(new RegExp(`:${MOCK_PORT}/websocket(?!.*e2e_route=)`), socket => {
    if (!up) return socket.close()
    sockets.add(socket)
    socket.onClose(() => { sockets.delete(socket) })
    socket.connectToServer()
  })
  await page.route(new RegExp(`^http://localhost:${MOCK_PORT}/`), route => {
    if (up || new URL(route.request().url()).searchParams.has('e2e_route')) return route.fallback()
    return route.abort('connectionrefused')
  })
  await startOnRoute(page, 'cloud')
  await reachOnLan(page)
  await page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
    await m.hearNearby()
  })
  await openConnection(page)
  if (browserName !== 'chromium') {
    // KAN-14567: get to the same live LAN through the person's choice, then release it to Auto.
    await page.getByTestId('connection-prefer-lan').click()
    await expect.poll(() => where(page)).toMatchObject({ mode: 'lan', socketOpen: true, activeCloud: null })
    await goToAllPrinters(page)
    await openConnection(page)
  }
  await page.getByTestId('connection-prefer-auto').click()
  await expect.poll(() => where(page), { timeout: 45_000 }).toMatchObject({ mode: 'auto', socketOpen: true, activeCloud: null })
  await goToAllPrinters(page)
  await openConnection(page)
  await expect(page.getByTestId('connection-badge-lan')).toHaveText('Active')
  await reachOnLan(page, false)
  up = false
  for (const socket of sockets) await socket.close()
  const banner = page.getByTestId('lost-connection-text')
  await expect(banner).toHaveText(/^Lost connection · reconnecting over Local network… [1-9]\d? s$/)
  await expect(page.getByTestId('connection-badge-cloud')).toHaveText('Next')
  await expect(page.getByTestId('connection-badge-ble')).toHaveText('Then')
  // It counts down. Not every number is asked for: on a slow computer the last one is not always drawn before the
  // next way takes over. 0 once the line has gone.
  const secondsLeft = async () => Number((await banner.allInnerTexts())[0]?.match(/(\d+) s$/)?.[1] ?? 0)
  const first = await secondsLeft()
  expect(first).toBeGreaterThan(0)
  await expect.poll(secondsLeft, { timeout: 20_000, intervals: [200] }).toBeLessThan(first)
  await expect.poll(() => where(page), { timeout: 35_000 }).toMatchObject({ mode: 'auto', activeCloud: ROUTE_PRINTER.id, socketOpen: true, carrying: false })
  await expect(banner).toBeHidden()
  await expect(page.getByTestId('connection-badge-cloud')).toHaveText('Active')
})

// The menu with the card's emergency stop. Its double-press guard outlived the card, so the next press on the dots did
// nothing for up to 2.5 s after the first one.
test('KAN-14119: the printers page left with a card\'s menu open, the next press on its dots opens it', async ({ page }) => {
  await page.goto('/boxwood-367a')
  await ready(page)
  await goToAllPrinters(page)
  const dots = page.getByRole('button', { name: `More actions for ${ROUTE_PRINTER.name}`, exact: true })
  await dots.click()
  await expect(page.getByTestId('card-menu')).toBeVisible()
  // Back with the menu open: the card goes with its page, and nothing closes the menu.
  await page.goBack()
  await expect(page).toHaveURL(/\/boxwood-367a$/)
  await goToAllPrinters(page)
  await dots.click()
  await expect(page.getByTestId('card-menu')).toBeVisible()
})
