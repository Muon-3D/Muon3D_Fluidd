/**
 * All printers: Grid and List (KAN-9882). The Bench, a third view, is gone: the choice of view is kept,
 * and an old saved or linked Bench opens the Grid.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'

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

test('the view is kept across a reload, Grid and List', async ({ page }) => {
  await openPrinters(page)
  await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await ready(page)
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('view-grid').click()
  await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
})

test('there is no Bench view, and a saved or linked Bench opens the Grid', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('muon3d.printers.view', 'bench'))
  await page.goto('/?view=bench')
  await ready(page)
  await expect(page.getByTestId('view-bench')).toHaveCount(0)
  await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.bench')).toHaveCount(0)
})

test('the default Grid has the printing printer before switching to List', async ({ page }) => {
  await openPrinters(page)
  await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
  const printing = page.locator('article[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })
  await expect(printing).toBeVisible()
  await expect(printing).toContainText('Printing')
  await expect(printing.getByTestId('timer-pill')).toBeVisible()
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('group-ungrouped')).toContainText('Boxwood')
})

test.describe('signed in', () => {
  test.use({ signedIn: true })

  test('a found printer linked to another account offers Ask for access in Grid', async ({ page }) => {
    await withAccountPrinters(page, [cloudPrinter('p-elm', 'Elm')])
    await withFoundPrinter(page, { linked: true })
    await openPrinters(page)
    const found = page.getByTestId('found')
    await found.getByRole('button', { name: /More actions/ }).click()
    await expect(found.getByTestId('card-menu-save')).toHaveCount(0)
    await expect(found.getByTestId('card-menu-ask')).toHaveCount(0)
    await found.getByTestId('card-menu-connection').click()
    await found.getByRole('button', { name: 'Ask for access' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId('access-code').or(page.getByTestId('access-outcome'))).toBeVisible()
  })
})
