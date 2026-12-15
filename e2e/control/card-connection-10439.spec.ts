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
  await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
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
  await page.locator('.v-list-item').getByText(startBle ? 'Connect over Bluetooth' : 'Connect through Muon3D', { exact: true }).click()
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

for (const mode of ['lan', 'cloud', 'ble'] as const) {
  test(`card Connection switches to ${mode} and holds it`, async ({ page }) => {
    // Start on a different transport so merely recording a preference cannot pass.
    await startOnRoute(page, mode === 'cloud' ? 'ble' : 'cloud')
    await reachOnLan(page)
    if (mode === 'ble') await page.evaluate(async () => {
      const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
      await m.hearNearby()
    })
    await openConnection(page)
    await page.getByTestId(`connection-row-${mode}`).locator('.connection-row__name').click()
    await expect.poll(() => where(page)).toMatchObject({
      socketOpen: true, mode, carrying: mode === 'ble',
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
    if (route === 'ble') await page.evaluate(async () => {
      const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
      await m.hearNearby()
    })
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
