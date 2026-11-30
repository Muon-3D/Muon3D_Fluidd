import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { answerConsole, CONSOLE, consoleState, useConsole } from '../fakes/console'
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
  const guest = consoleState({ account: { id: 'guest', email: 'guest@example.test', name: 'Guest' } })
  const other = consoleState({ account: { id: 'other', email: 'other@example.test', name: 'Other' } })
  await useConsole(page)
  await page.route(`${CONSOLE}/**`, async route => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (pathname === '/v1/links/nearby') {
      const printers = [
        { printer_id: PAIRED_BEFORE.id, name: 'Boxwood', model: 'M1', linked: true, local_addrs: [BOXWOOD_HOST] },
        { printer_id: NOT_PAIRED_HERE.id, name: 'Sloe', model: 'M1', linked: true, local_addrs: [SLOE_HOST] }
      ]
      return route.fulfill({ headers, json: { printers } })
    }
    if (pathname === '/v1/auth/sign-in') {
      const state = request.postDataJSON().email === other.account.email ? other : guest
      return route.fulfill({ headers, json: { token: `access-${state.account.id}`, account: state.account } })
    }
    return answerConsole(route, request.headers().authorization === 'Bearer access-other' ? other : guest)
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
}

async function nearbyRoutes (page: Page, email: string | null) {
  await expect.poll(() => page.evaluate(async () => {
    const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    return cloudState.account?.email ?? null
  })).toBe(email)
  await page.evaluate(async () => {
    const { refreshCloudNearby } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
    await refreshCloudNearby()
  })
  await expect.poll(() => page.evaluate(async () => {
    const { discoveryState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
    return discoveryState.found.find(p => p.name === 'Boxwood')?.health?.state
  })).toBe('ready')
  await expect.poll(() => page.evaluate(async () => {
    const { nearbyState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-ble', 'nearby.ts'].join('/'))
    return nearbyState.printers.find(p => p.localName.includes('sloe'))?.advert?.unclaimed
  })).toBe(false)
  for (const name of ['Boxwood', 'Sloe']) {
    const row = page.getByTestId('found-list').locator('.row').filter({ has: page.getByText(name, { exact: true }) })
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

test('LAN and Bluetooth stay available when signing in and switching between non-owner accounts', async ({ page }) => {
  await consoleAndLan(page)
  await useNearbyPrinters(page, NOT_PAIRED_HERE, { advertise: true, granted: true })
  await page.addInitScript(printer => {
    localStorage.setItem('muon.ble.printers', JSON.stringify({
      [`e2e-${printer.advertised}`]: { endpointId: printer.id, localName: printer.advertised }
    }))
  }, NOT_PAIRED_HERE)
  await page.goto('/')
  await ready(page)
  await nearbyRoutes(page, null)

  await page.getByTestId('sign-in').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email', { exact: true }).fill('guest@example.test')
  await dialog.getByLabel('Password', { exact: true }).fill('a valid password')
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(dialog).toBeHidden()
  await nearbyRoutes(page, 'guest@example.test')

  // Adopt a different account in the same document, so a reload cannot hide discovery being lost.
  await page.evaluate(async () => {
    const { signIn } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    await signIn('other@example.test', 'a valid password')
  })
  await nearbyRoutes(page, 'other@example.test')
})
