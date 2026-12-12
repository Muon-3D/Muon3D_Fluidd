import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { reachOnLan, routeCounts, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT } from '../ports'

test.use({ signedIn: true, serviceWorkers: 'block' })

for (const mode of ['lan', 'cloud', 'ble'] as const) {
  test(`card Connection switches to ${mode} and holds it`, async ({ page, account }) => {
    await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
    await useAllRoutes(page, account)
    await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
      json: { name: 'Boxwood', display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' },
      headers: { 'access-control-allow-origin': '*' }
    }))
    const where = () => page.evaluate(async () => {
      const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
      return m.where()
    })
    // Start on a different transport so merely recording a preference cannot pass.
    await page.goto('/')
    await ready(page)
    await goToAllPrinters(page)
    await page.getByTestId('view-list').click()
    await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).click()
    const startBle = mode === 'cloud'
    await page.locator('.v-list-item').getByText(startBle ? 'Connect over Bluetooth' : 'Connect through Muon3D', { exact: true }).click()
    await expect.poll(where).toMatchObject({ socketOpen: true, mode: startBle ? 'ble' : 'cloud', carrying: startBle })
    await expect(page).toHaveURL(/\/boxwood-367a$/)
    await goToAllPrinters(page)
    await reachOnLan(page)
    if (mode === 'ble') await page.evaluate(async () => {
      const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
      await m.hearNearby()
    })
    await page.getByTestId('view-grid').click()
    await page.getByRole('button', { name: `More actions for ${ROUTE_PRINTER.name}`, exact: true }).click()
    await page.getByTestId('card-menu-connection').click()
    await expect(page.getByTestId('connection-submenu')).toBeVisible()
    await page.getByTestId(`connection-row-${mode}`).locator('.connection-row__name').click()
    await expect.poll(where).toMatchObject({
      socketOpen: true, mode, carrying: mode === 'ble',
      activeCloud: mode === 'lan' ? null : ROUTE_PRINTER.id,
      ...(mode === 'lan' ? { apiUrl: `http://localhost:${MOCK_PORT}` } : {})
    })
    if (mode !== 'lan') expect((await routeCounts(page)).routes.at(-1)).toBe(mode)
  })
}
