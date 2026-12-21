import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { answerConsole, CONSOLE, consoleState, signIn as seedOwnerSession, useConsole } from '../fakes/console'
import { NOT_PAIRED_HERE, PAIRED_BEFORE, useNearbyPrinters } from '../fakes/blePair'

test.use({ serviceWorkers: 'block' })

const BOXWOOD_HOST = '192.168.137.24'
const SLOE_HOST = '192.168.137.25'
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*'
}

async function consoleAndLan (page: Page) {
  const owner = consoleState({
    account: { id: 'owner', email: 'owner@example.test', name: 'Owner' },
    printers: [{ id: PAIRED_BEFORE.id, name: 'Boxwood', model: 'M1', version: '1.0', linked_at: 0, last_seen: 0, online: true, online_since: 0 }]
  })
  const guest = consoleState({ account: { id: 'guest', email: 'guest@example.test', name: 'Guest' } })
  const other = consoleState({ account: { id: 'other', email: 'other@example.test', name: 'Other' } })
  await useConsole(page)
  await seedOwnerSession(page)
  await page.route(`${CONSOLE}/**`, async route => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    const auth = request.headers().authorization
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (pathname === '/v1/links/nearby') {
      const printers = [
        { printer_id: PAIRED_BEFORE.id, name: 'Boxwood', model: 'M1', linked: true, local_addrs: [BOXWOOD_HOST] },
        { printer_id: NOT_PAIRED_HERE.id, name: 'Sloe', model: 'M1', linked: true, local_addrs: [SLOE_HOST] }
      ]
      if (auth) {
        const name = auth === 'Bearer e2e-session' ? 'Owner sighting' : auth === 'Bearer access-guest' ? 'Guest sighting' : 'Other sighting'
        printers.push({ printer_id: name, name, model: 'M1', linked: true, local_addrs: ['192.168.137.26'] })
      }
      return route.fulfill({ headers, json: { printers } })
    }
    if (pathname === '/v1/auth/sign-in') {
      const state = request.postDataJSON().email === other.account.email ? other : guest
      return route.fulfill({ headers, json: { token: `access-${state.account.id}`, account: state.account } })
    }
    return answerConsole(route, auth === 'Bearer e2e-session' ? owner : auth === 'Bearer access-other' ? other : guest)
  })
  await page.route(`http://${BOXWOOD_HOST}/**`, route => {
    const { pathname } = new URL(route.request().url())
    const result = pathname === '/server/muon/identity'
      ? { display: 'Boxwood', endpoint_id: PAIRED_BEFORE.id, entry: 'open' }
      : pathname === '/server/muon/link'
        ? { phase: 'linked', account: 'owner@example.test' }
        : { status: { webhooks: { state: 'ready' }, print_stats: { state: 'standby' } } }
    return route.fulfill({ headers, json: { result } })
  })
  // Sloe is heard over the radio; the service knows its LAN address, but the scanner doesn't identify it.
  await page.route(`http://${SLOE_HOST}/**`, route => route.abort('connectionrefused'))
  await page.route('http://192.168.137.26/**', route => route.abort('connectionrefused'))
}

async function nearbyRoutes (page: Page, sighting: string | null) {
  for (const name of ['Owner sighting', 'Guest sighting', 'Other sighting']) {
    await expect(page.getByText(name, { exact: true })).toHaveCount(name === sighting ? 1 : 0)
  }
  for (const name of ['Boxwood', 'Sloe']) {
    const row = page.getByTestId('found-list').locator('.row').filter({ has: page.getByText(name, { exact: true }) })
    if (name === 'Boxwood' && sighting === 'Owner sighting') {
      await expect(row).toHaveCount(0)
      await page.getByRole('button', { name: 'More actions for Boxwood', exact: true }).click()
      await page.getByTestId('card-menu-connection').click()
      const menu = page.getByTestId('card-connection-menu')
      for (const route of ['lan', 'ble', 'cloud']) {
        await expect(menu.getByTestId(`connection-row-${route}`)).toBeVisible()
      }
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      continue
    }
    // On the Grid a printer found here is a card whose ⋯ menu lists the routes; Bluetooth-only finds stay rows.
    const card = page.locator('article[data-tid^="printer-tile-"]').filter({ has: page.getByRole('heading', { name, exact: true }) })
    await expect(row.or(card)).toHaveCount(1)
    if (await card.count()) {
      await card.getByRole('button', { name: `More actions for ${name}`, exact: true }).click()
      await card.getByTestId('card-menu-connection').click()
      await expect(card.getByTestId('connection-row-lan')).toBeVisible()
      await expect(card.getByTestId('connection-row-ble')).toBeVisible()
      await expect(card.getByTestId('connection-badge-cloud')).toHaveText('Unavailable')
      await expect(card.getByRole('button', { name: 'Connect Muon3D Cloud' })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      continue
    }
    await expect(page.getByRole('button', { name: `Options for ${name}`, exact: true })).toHaveCount(0)
    for (const label of ['Connect locally', 'Connect over Bluetooth']) {
      const route = row.getByRole('button', { name: label, exact: true })
      await expect(route).toBeVisible()
      await expect(route).toBeEnabled()
    }
    await expect(row.getByText('Offline', { exact: true })).toHaveCount(0)
    await expect(row.getByText('Connect through Muon3D', { exact: true })).toHaveCount(0)
  }
  await expect(page.getByTestId('offline')).toHaveCount(0)
}

async function signOut (page: Page) {
  if (await page.getByTestId('tab-more').isVisible()) await page.getByTestId('tab-more').click()
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).or(page.getByRole('menuitem', { name: 'Sign out of Muon3D on this page', exact: true })).click()
  await expect(page.getByTestId('signed-out-page')).toBeVisible()
  await page.getByRole('link', { name: 'Muon3D home' }).click()
  await expect(page.getByTestId('sign-in')).toBeVisible()
}

async function signIn (page: Page, email: string) {
  await page.getByTestId('sign-in').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email', { exact: true }).fill(email)
  await dialog.getByLabel('Password', { exact: true }).fill('a valid password')
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('LAN and Bluetooth stay available through owner sign-out and a non-owner account switch', async ({ page }) => {
  await consoleAndLan(page)
  await useNearbyPrinters(page, NOT_PAIRED_HERE, { advertise: true, granted: true })
  await page.addInitScript(printer => {
    localStorage.setItem('muon.ble.printers', JSON.stringify({
      [`e2e-${printer.advertised}`]: { endpointId: printer.id, localName: printer.advertised }
    }))
  }, NOT_PAIRED_HERE)
  // Until a printer is saved the page is the first-run panel, where nearby printers are added with an explicit Add.
  // This test is about the Found list of a page that already has a printer.
  await page.addInitScript(() => localStorage.setItem('appInstances', JSON.stringify([
    { name: 'Alder', endpointId: 'a1de'.repeat(16), apiUrl: 'http://alder.local', socketUrl: 'ws://alder.local/websocket', active: false }
  ])))
  await page.goto('/')
  await ready(page)
  await nearbyRoutes(page, 'Owner sighting')
  await signOut(page)
  await nearbyRoutes(page, null)
  await signIn(page, 'guest@example.test')
  await nearbyRoutes(page, 'Guest sighting')
  await signOut(page)
  await nearbyRoutes(page, null)
  await signIn(page, 'other@example.test')
  await nearbyRoutes(page, 'Other sighting')
})
