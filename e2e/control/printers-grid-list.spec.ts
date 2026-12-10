/**
 * The printers page in Grid and List: the checks that were in the Bench spec (KAN-2257) and still apply
 * once the Bench view is gone (KAN-9356, frames 2.1 and 2.2: Grid / List only). The Bench-only tests (the
 * drawing, folding, New bench, its phone rows, its search) went with the view; Heating in amber was only ever
 * drawn by the Bench and the Printing now card, and the v3 card has no heating state.
 *
 * What a person sees: the printing printer's card has its timer pill; a printer shared with them sits in its
 * group tagged with who shared it; printers found nearby offer the routes they have, and Link or Ask for access
 * where they apply; a printer heard only over Bluetooth offers Bluetooth but not Local; the view is kept.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { NOT_PAIRED_HERE, useNearbyPrinters } from '../fakes/blePair'

const FOUND_HOST = '192.168.77.6'

async function openPrinters (page: Page) {
  await page.goto('/')
  await ready(page)
}

function cloudPrinter (id: string, name: string, extra: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000)
  return { id, name, model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: now, online: true, online_since: 1_700_000_000, role: 'operator', ...extra }
}

interface Layout { groups: Array<{ id: string, name: string, printers: string[] }> }

async function withAccountPrinters (page: Page, printers: Array<ReturnType<typeof cloudPrinter>>, groups: Layout['groups'] = []) {
  const saved: Layout[] = []
  await page.route(`${CONSOLE}/v1/printers`, route =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ printers }) }))
  await page.route(`${CONSOLE}/v1/fleet/layout`, async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': '*' }
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (request.method() === 'PUT') {
      const layout = request.postDataJSON().layout as Layout
      saved.push(layout)
      groups = layout.groups
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ ok: true }) })
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ layout: { groups } }) })
  })
  return saved
}

/** `linked`: the found printer is already linked to another account, so it offers Ask its owner rather than Add. */
async function withFoundPrinter (page: Page, { linked = false } = {}) {
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ printers: [{ printer_id: 'larch-41c2', name: 'muon-larch-41c2', model: 'M1', linked, local_addrs: [FOUND_HOST] }] })
  }))
  await page.route(`http://${FOUND_HOST}/**`, route => {
    const url = new URL(route.request().url())
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    // The printer itself says whose it is: linked to an account that is not the signed-in one.
    if (linked && url.pathname === '/server/muon/link') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ result: { phase: 'linked', account: 'someone.else@example.com' } }) })
    }
    if (url.pathname === '/server/muon/identity') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ name: 'muon-larch-41c2', display: 'muon-larch-41c2', endpoint_id: 'larch-41c2', derived_name: 'larch', suffix: '41c2' }) })
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ result: { status: { webhooks: { state: 'ready' }, print_stats: { state: 'standby' } } } }) })
  })
}

test('the default Grid has the printing printer with its timer pill, and List has it as a row of the table (frame 2.10: no group sections)', async ({ page }) => {
  await openPrinters(page)
  await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
  const printing = page.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })
  await expect(printing).toBeVisible()
  await expect(printing).toContainText('Printing')
  await expect(printing.getByTestId('timer-pill')).toBeVisible()
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('home-list')).toContainText('Boxwood')
  await expect(page.getByTestId('group-saved')).toHaveCount(0)
})

test('the view is kept across a reload, and Grid and List are as they were', async ({ page }) => {
  await openPrinters(page)
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await ready(page)
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('view-grid').click()
  await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('printing-now')).toHaveCount(0)
})

test.describe('signed in', () => {
  test.use({ signedIn: true })

  test('your groups are sections; a printer shared with you is in its own section tagged with who shared it', async ({ page }) => {
    await withAccountPrinters(page, [
      cloudPrinter('p-elm', 'Elm'),
      cloudPrinter('p-cedar', 'Cedar'),
      cloudPrinter('p-elder', 'Elder', { shared: true, sharer: { account_id: 'a-mara', display_name: 'Mara' } })
    ], [{ id: 'g1', name: 'Workshop', printers: ['p-elm', 'p-cedar'] }])
    await openPrinters(page)
    const workshop = page.getByTestId('group-g1')
    await expect(workshop.getByRole('heading', { name: 'Workshop' })).toBeVisible()
    await expect(workshop.getByTestId('printer-tile-cloud:p-elm')).toBeVisible()
    await expect(workshop.getByTestId('printer-tile-cloud:p-cedar')).toBeVisible()
    const shared = page.getByTestId('group-shared')
    await expect(shared.getByRole('heading', { name: 'Shared with you' })).toBeVisible()
    for (const view of ['grid', 'list']) {
      await page.getByTestId(`view-${view}`).click()
      await expect(page.getByTestId(`view-${view}`)).toHaveAttribute('aria-pressed', 'true')
      // The list is one table with no group sections (frame 2.10): the row is found by its own id.
      const elder = view === 'list'
        ? page.getByTestId('printer-tile-cloud:p-elder')
        : page.getByTestId('group-shared').getByTestId('printer-tile-cloud:p-elder')
      await expect(elder.getByTestId('shared-by')).toHaveText('from Mara')
      await expect(page.getByTestId('shared-by')).toHaveCount(1)
    }
  })

  test('a printer found nearby offers its available routes, and Link opens the link dialog', async ({ page }) => {
    await useNearbyPrinters(page, NOT_PAIRED_HERE)
    await withAccountPrinters(page, [cloudPrinter('p-elm', 'Elm')])
    await withFoundPrinter(page)
    await openPrinters(page)
    await page.getByTestId('view-list').click()
    const found = page.getByTestId('found')
    await expect(found.getByRole('heading', { name: 'Other printers on your network' })).toBeVisible({ timeout: 30_000 })
    const larch = found.getByTestId('found-list').locator('> *').first()
    await expect(larch).toContainText('Larch')
    await expect(larch.getByTestId('found-connect-local')).toBeEnabled()
    await expect(larch.getByTestId('found-connect-bluetooth')).toBeEnabled()
    // Not linked to anyone: Link (I-879), and it opens the link dialog for that printer.
    await expect(larch.getByTestId('found-link')).toHaveText('Link to my account')
    await larch.getByTestId('found-link').click()
    await expect(page.getByRole('dialog')).toContainText('Link a printer to your account')
  })

  test('a found printer linked to another account offers Ask for access in Grid', async ({ page }) => {
    await withAccountPrinters(page, [cloudPrinter('p-elm', 'Elm')])
    await withFoundPrinter(page, { linked: true })
    await openPrinters(page)
    const found = page.getByTestId('found')
    await found.getByRole('button', { name: /More actions/ }).click()
    await found.getByRole('menuitem', { name: 'Ask for access' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId('access-code').or(page.getByTestId('access-outcome'))).toBeVisible()
  })

  test('a found printer linked to another account offers Ask for access in List, and it opens the request dialog', async ({ page }) => {
    await useNearbyPrinters(page, NOT_PAIRED_HERE)
    await withAccountPrinters(page, [cloudPrinter('p-elm', 'Elm')])
    await withFoundPrinter(page, { linked: true })
    await openPrinters(page)
    await page.getByTestId('view-list').click()
    const larch = page.getByTestId('found').getByTestId('found-list').locator('> *').first()
    await expect(larch).toContainText('Larch', { timeout: 30_000 })
    await expect(larch.getByTestId('found-connect-local')).toBeEnabled()
    await expect(larch.getByTestId('found-connect-bluetooth')).toBeEnabled()
    await expect(larch.getByTestId('found-ask')).toHaveText('Ask for access')
    await larch.getByTestId('found-ask').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId('access-code').or(page.getByTestId('access-outcome'))).toBeVisible()
  })

  test('a printer heard only over Bluetooth is Nearby and offers Bluetooth but not Local', async ({ page }) => {
    await useNearbyPrinters(page, NOT_PAIRED_HERE, { advertise: true, granted: true })
    await page.addInitScript(printer => {
      localStorage.setItem('muon.ble.printers', JSON.stringify({
        [`e2e-${printer.advertised}`]: { endpointId: printer.id, localName: printer.advertised }
      }))
    }, NOT_PAIRED_HERE)
    await withAccountPrinters(page, [cloudPrinter('p-elm', 'Elm')])
    await openPrinters(page)
    await page.getByTestId('view-list').click()
    const sloe = page.getByTestId('found').getByTestId('found-list').locator('> *').filter({ hasText: 'Sloe' })
    await expect(sloe).toContainText('Nearby')
    await expect(sloe.getByTestId('found-connect-bluetooth')).toBeEnabled()
    await expect(sloe.getByTestId('found-connect-local')).toHaveCount(0)
  })
})
