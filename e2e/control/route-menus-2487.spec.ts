/**
 * KAN-2487 from the person's side (Jack, 13 Nov, I-257, I-285, I-289):
 *
 * - A printer's menus (its three dots on the printer page and on All printers) list the
 *   routes it is NOT on, and change when the route changes.
 * - A printer that is not open lists all three, the unavailable one greyed with a reason.
 * - Connect locally is open while the printer answers on the network, even over Bluetooth.
 * - A known printer shows on the network before any session is open.
 * - Another account, or none, changes only the Muon3D route: the printer on this network
 *   still connects locally.
 *
 * Every route reaches the same mock printer (e2e/fakes/routes.ts).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { reachOnLan, routeCounts, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'

test.use({ signedIn: true, serviceWorkers: 'block' })

const SLOE = { id: '5a1ce0de'.repeat(8), name: 'Sloe 8f21' }

const lastRoute = async (page: Page) => (await routeCounts(page)).routes.at(-1)
const where = (page: Page) => page.evaluate(async () => {
  const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
  return m.where()
})
const item = (page: Page, name: string) => page.getByRole('menuitem', { name: new RegExp(`^${name}`) })
const ID = { local: 'connect-local', cloud: 'connect-cloud', bluetooth: 'connect-bluetooth' } as const
/** The open menu's item for a route, greyed or not (a greyed item is not a menuitem for the accessibility tree). */
const route = (page: Page, id: typeof ID[keyof typeof ID]) => page.locator(`.menuable__content__active [data-action="${id}"]`)
const greyed = /v-list-item--disabled/

/** The printer answers on this network and is linked to nobody: a row under "Found", as LAN discovery lists it. */
async function foundOnLan (page: Page, id: string, name: string) {
  await page.evaluate(async ([port, id, name]) => {
    const discovery = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
    discovery.discoveryState.found = [{
      host: `localhost:${port}`,
      aliases: [`localhost:${port}`],
      apiUrl: `http://localhost:${port}`,
      name,
      endpointId: id,
      link: { phase: 'unlinked' }
    }]
    discovery.discoveryState.finishedAt = Date.now()
  }, [MOCK_PORT, id, name] as const)
}

/**
 * Until a printer is saved, the page is the first-run panel, where a nearby printer is added with an explicit Add (storyboard).
 * These tests are about the Found list of a page that already has a printer, so save another one first.
 */
async function saveAnotherPrinter (page: Page) {
  await page.addInitScript(() => localStorage.setItem('appInstances', JSON.stringify([
    { name: 'Alder', endpointId: 'a1de'.repeat(16), apiUrl: 'http://alder.local', socketUrl: 'ws://alder.local/websocket', active: false }
  ])))
}

async function allPrinters (page: Page) {
  await page.goto('/')
  await ready(page)
  await goToAllPrinters(page)
  await expect(page.getByText('Connecting...')).toHaveCount(0, { timeout: 30_000 })
}

async function openCardConnectionMenu (page: Page, name: string) {
  await page.getByRole('button', { name: `More actions for ${name}`, exact: true }).click()
  await page.getByTestId('card-menu-connection').click()
}

async function hearNearby (page: Page) {
  const heard = await page.evaluate(async () => {
    const actions = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
    return actions.hearNearby()
  })
  expect(heard).toBe(true)
}

async function preferBluetooth (page: Page) {
  // A preference can be held after this browser knows the printer. An unpaired
  // printer offers Pair in the Connection panel first.
  await hearNearby(page)
  await openCardConnectionMenu(page, ROUTE_PRINTER.name)
  const prefer = page.getByTestId('connection-prefer-ble')
  await expect(prefer).toBeEnabled()
  await prefer.click()
}

/**
 * Opens the printer's menu: the three dots on its own page, or, on a phone where the page has
 * none, the printer's card in the switcher. Both list the same routes.
 */
async function pageMenu (page: Page, isMobile = false) {
  if (isMobile) {
    // The phone's printer switcher lists the printer's card, with the same menu as All printers.
    // The sheet may be open already (Escape closes only the menu on it) or closing after the last pick;
    // an active sheet is open, so only then is it left alone, and otherwise it is opened afresh.
    const sheet = page.locator('.printer-switch__sheet.v-dialog--active')
    if (await sheet.count() === 0) {
      await page.getByRole('button', { name: 'Switch printer' }).click({ timeout: 10_000 })
    }
    await expect(sheet).toBeVisible({ timeout: 10_000 })
    await sheet.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).click({ timeout: 10_000 })
  } else {
    await page.getByTestId('printer-page-menu-button').click()
  }
  await expect(page.locator('.menuable__content__active [data-action]').first()).toBeVisible()
}

test.beforeEach(async ({ page, account }) => {
  await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
  await useAllRoutes(page, account)
  // The printer's own identity names the EndpointId the account lists it under, as a real printer's does,
  // so asking it again (the switcher does, on opening) keeps it the same printer.
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ name: 'Boxwood', display: ROUTE_PRINTER.name, derived_name: 'boxwood', suffix: '367a', endpoint_id: ROUTE_PRINTER.id })
  }))
  // A second printer on the account, never opened here: its menu is the main menu.
  account.printers.push({ ...account.printers[0], id: SLOE.id, name: SLOE.name })
})

test('the printer menu lists the routes it is not on, and follows the route it is on', async ({ page, isMobile }) => {
  await allPrinters(page)
  await preferBluetooth(page)
  await expect.poll(() => lastRoute(page)).toBe('ble')
  await expect.poll(() => where(page)).toMatchObject({ socketOpen: true, mode: 'ble' })

  // On Bluetooth: Muon3D and Locally, never Bluetooth (Jack: "it still has connect over bluetooth").
  await pageMenu(page, isMobile)
  await expect(item(page, 'Connect through Muon3D')).toBeVisible()
  await expect(route(page, ID.local)).toBeVisible()
  await expect(item(page, 'Connect over Bluetooth')).toHaveCount(0)

  // Pick Muon3D: the menu now offers Bluetooth and Locally, never Muon3D.
  await item(page, 'Connect through Muon3D').click()
  await expect.poll(() => lastRoute(page)).toBe('cloud')
  await expect.poll(() => where(page)).toMatchObject({ socketOpen: true, mode: 'cloud' })
  await pageMenu(page, isMobile)
  await expect(item(page, 'Connect over Bluetooth')).toBeVisible()
  await expect(route(page, ID.local)).toBeVisible()
  await expect(item(page, 'Connect through Muon3D')).toHaveCount(0)
})

test('Connect locally is open on Bluetooth when the printer answers on the network, and holds the local route', async ({ page, isMobile }) => {
  await allPrinters(page)
  await preferBluetooth(page)
  await expect.poll(() => lastRoute(page)).toBe('ble')
  await expect.poll(() => where(page)).toMatchObject({ socketOpen: true })

  await pageMenu(page, isMobile)
  // Not on the network yet: greyed.
  await expect(route(page, ID.local)).toHaveClass(greyed)
  await page.keyboard.press('Escape')
  await expect(page.locator('.menuable__content__active')).toHaveCount(0)

  await reachOnLan(page)
  await pageMenu(page, isMobile)
  await expect(route(page, ID.local)).not.toHaveClass(greyed)
  await item(page, 'Connect locally').click()
  await expect.poll(async () => (await where(page)).apiUrl).toBe(`http://localhost:${MOCK_PORT}`)
  expect((await where(page)).mode).toBe('lan')
})

test('after Connect locally the local route stays in the menu, marked as the current route (I-881, KAN-9192)', async ({ page, isMobile }) => {
  await allPrinters(page)
  await preferBluetooth(page)
  await expect.poll(() => lastRoute(page)).toBe('ble')
  await reachOnLan(page)
  await pageMenu(page, isMobile)
  await item(page, 'Connect locally').click()
  await expect.poll(() => where(page)).toMatchObject({
    mode: 'lan', apiUrl: `http://localhost:${MOCK_PORT}`, socketOpen: true
  })
  if (isMobile) await expect(page.locator('.printer-switch__sheet.v-dialog--active')).toHaveCount(0)

  await pageMenu(page, isMobile)
  await expect(route(page, ID.local)).toBeVisible()
  await expect(route(page, ID.local)).toContainText('Connected locally')
  await expect(route(page, ID.local)).toHaveClass(greyed)
})

test('the Connection section of a printer that is not open lists all three, with the unavailable one greyed and why', async ({ page }) => {
  await allPrinters(page)
  await openCardConnectionMenu(page, SLOE.name)
  const panel = page.getByTestId('card-connection-menu')
  await expect(panel.getByTestId('connection-badge-lan')).toHaveText('Unavailable')
  await expect(panel.getByTestId('connection-line-lan')).toContainText('network')
  await expect(panel.getByTestId('connection-badge-cloud')).toHaveText(/Available|Standby/)
  await expect(panel.getByTestId('connection-row-ble')).toBeVisible()
  await expect(panel.getByTestId('connection-action-ble')).toHaveText('Pair')
})

test('a known printer shows on the network before any session is opened to it', async ({ page }) => {
  await allPrinters(page)
  await page.evaluate(async ([port, id, name]) => {
    const discovery = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
    discovery.discoveryState.found = [{ host: `localhost:${port}`, aliases: [`localhost:${port}`], apiUrl: `http://localhost:${port}`, name, endpointId: id }]
    discovery.discoveryState.finishedAt = Date.now()
  }, [MOCK_PORT, SLOE.id, SLOE.name] as const)
  await expect(page.getByRole('button', { name: 'Local network, available' }).first()).toBeVisible()
  await openCardConnectionMenu(page, SLOE.name)
  await expect(page.getByTestId('connection-action-lan')).toHaveText('Connect')
})

test.describe('another account, or none, changes only the Muon3D route', () => {
  test('signed in as an account that owns no printers, the printer on this network still connects locally', async ({ page, account }) => {
    account.printers = []
    await saveAnotherPrinter(page)
    await page.goto('/')
    await ready(page)
    await goToAllPrinters(page)
    await foundOnLan(page, ROUTE_PRINTER.id, ROUTE_PRINTER.name)
    // Found on this network, not offline, and not behind the account.
    const open = page.getByTestId('found').getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true })
    await expect(open).toBeVisible()
    await expect(page.getByTestId('offline')).toHaveCount(0)
    await open.click()
    await expect.poll(async () => (await where(page)).apiUrl).toBe(`http://localhost:${MOCK_PORT}`)
    await expect.poll(() => where(page)).toMatchObject({ socketOpen: true })
    expect((await where(page)).activeCloud).toBeNull()
  })

  test('a printer you do not own is offered over Bluetooth, and choosing it holds Bluetooth', async ({ page, account }) => {
    account.printers = []
    await saveAnotherPrinter(page)
    await page.goto('/')
    await ready(page)
    await goToAllPrinters(page)
    // This page has heard the printer over Bluetooth (Look nearby), and it is on no account here.
    await hearNearby(page)
    await foundOnLan(page, ROUTE_PRINTER.id, ROUTE_PRINTER.name)
    const found = page.getByTestId('found')
    await found.getByRole('button', { name: /More actions/ }).click()
    await found.getByTestId('card-menu-connection').click()
    await found.getByTestId('connection-prefer-ble').click()
    await expect.poll(() => lastRoute(page)).toBe('ble')
    await expect.poll(() => where(page)).toMatchObject({ socketOpen: true, mode: 'ble' })
  })

  test.describe('signed out', () => {
    test.use({ signedIn: false })

    test('the printer on this network still connects locally', async ({ page, account }) => {
      account.printers = []
      await saveAnotherPrinter(page)
      await page.goto('/')
      await ready(page)
      await goToAllPrinters(page)
      await foundOnLan(page, ROUTE_PRINTER.id, ROUTE_PRINTER.name)
      const open = page.getByTestId('found').getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true })
      await expect(open).toBeVisible()
      await open.click()
      await expect.poll(async () => (await where(page)).apiUrl).toBe(`http://localhost:${MOCK_PORT}`)
      await expect.poll(() => where(page)).toMatchObject({ socketOpen: true })
    })
  })
})

test('KAN-10440 the card keeps local and Muon3D icons after connecting over Bluetooth', async ({ page }) => {
  await page.addInitScript(({ port, id }) => {
    localStorage.setItem('appInstances', JSON.stringify([{
      name: 'Boxwood', mdnsHost: 'muon-boxwood-367a.local', apiUrl: `http://localhost:${port}`,
      socketUrl: `ws://localhost:${port}/websocket`, endpointId: id, active: true
    }]))
  }, { port: MOCK_PORT, id: ROUTE_PRINTER.id })
  await allPrinters(page)
  const card = page.getByTestId(`printer-tile-cloud:${ROUTE_PRINTER.id}`)
  const local = card.getByTestId('route-icon-lan')
  const cloud = card.getByTestId('route-icon-cloud')
  await expect(local).toBeVisible()
  await expect(cloud).toBeVisible()
  await preferBluetooth(page)
  await expect.poll(() => lastRoute(page)).toBe('ble')
  await expect.poll(() => where(page)).toMatchObject({ socketOpen: true, mode: 'ble' })
  await expect(page).toHaveURL(/\/boxwood-367a(\/|$)/)
  await goToAllPrinters(page)
  await expect(card.getByTestId('route-icon-ble')).toHaveAttribute('data-state', 'in-use')
  await expect(local).toBeVisible()
  await expect(cloud).toBeVisible()
})
