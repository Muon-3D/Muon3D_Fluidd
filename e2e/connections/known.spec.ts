/**
 * Faults that are known and not yet repaired, each with its right expectation and its ticket. The test is marked as
 * expected to fail at that one expectation, so it is green while the fault stands, red when anything before it breaks,
 * and red once the repair is in: then take the mark off and move the test where it belongs.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { reachOnLan, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT } from '../ports'

test.use({ signedIn: true, serviceWorkers: 'block' })

const where = (page: Page) => page.evaluate(async () => {
  const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
  return m.where()
})

/**
 * Back to the printers page once the printer's page has arrived, by the address: a press on a menu while that page is
 * still arriving waits for an entry that has gone.
 */
async function backToPrinters (page: Page) {
  await expect(page).toHaveURL(/\/boxwood-367a$/, { timeout: 30_000 })
  await page.evaluate(() => {
    history.pushState(null, '', '/')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByTestId('view-grid')).toBeVisible({ timeout: 30_000 })
}

async function openConnection (page: Page) {
  await page.getByTestId('view-grid').click()
  await page.getByRole('button', { name: `More actions for ${ROUTE_PRINTER.name}`, exact: true }).click()
  await page.getByTestId('card-menu-connection').click()
  await expect(page.getByTestId('connection-submenu')).toBeVisible()
}

// KAN-13917: the link dropped just after Auto moved to the local network, and for a long while the menu said nothing
// was wrong: no "Lost connection" line, no Next or Then.
test('known, KAN-13917: a drop just after Auto moves to the local network is said at once', async ({ page, account }) => {
  await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
  await useAllRoutes(page, account)
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    json: { name: 'Boxwood', display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' },
    headers: { 'access-control-allow-origin': '*' }
  }))
  // The local way drops the moment its connection has carried something: before Auto has looked at it again.
  let up = true
  let dropAtOnce = false
  let dropped = false
  await page.routeWebSocket(new RegExp(`:${MOCK_PORT}/websocket(?!.*e2e_route=)`), socket => {
    if (!up) return socket.close()
    const server = socket.connectToServer()
    server.onMessage(message => {
      if (!up) return
      socket.send(message)
      if (!dropAtOnce) return
      up = false
      dropped = true
      socket.close()
    })
  })
  await page.route(new RegExp(`^http://localhost:${MOCK_PORT}/`), route => {
    if (up || new URL(route.request().url()).searchParams.has('e2e_route')) return route.fallback()
    return route.abort('connectionrefused')
  })

  await page.goto('/')
  await ready(page)
  await page.getByTestId('view-list').click()
  await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).click()
  await page.locator('.v-list-item').getByText('Connect over the cloud', { exact: true }).click()
  await expect.poll(() => where(page), { timeout: 30_000 }).toMatchObject({ socketOpen: true, mode: 'cloud' })
  await backToPrinters(page)
  await reachOnLan(page)
  await page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
    await m.hearNearby()
  })
  await openConnection(page)
  dropAtOnce = true
  await page.getByTestId('connection-prefer-auto').click()
  await expect.poll(() => dropped, { timeout: 45_000 }).toBe(true)
  await reachOnLan(page, false)
  // The press on Auto also goes to the printer's page.
  await backToPrinters(page)
  await openConnection(page)

  // Everything above must work. Only what follows is the known fault.
  test.fail()
  await expect(page.getByTestId('lost-connection-text')).toContainText('Lost connection', { timeout: 5_000 })
})
