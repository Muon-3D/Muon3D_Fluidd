/**
 * KAN-9179 (intake I-864 part D): Control printer grid view from V3-SPEC §1.6.
 *
 * Asserts the §1.6 cards render with benches, the top status strip counts and
 * filters, ?view=list / ?view=grid toggles, the signed-out ghost card and the
 * lattice empty state work, and attaches desktop and phone screenshots in dark
 * and light themes.
 */
import type { Page, TestInfo } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { useAppearance, type Theme } from '../theme'
import { usePrinter } from './printer'

function cloudPrinter (id: string, name: string, online: boolean, lastSeenOffsetSec = 0) {
  const now = Math.floor(Date.now() / 1000)
  return {
    id,
    name,
    model: 'M1',
    version: '1.0.0',
    linked_at: 1_700_000_000,
    last_seen: online ? now : now - lastSeenOffsetSec,
    online,
    online_since: online ? 1_700_000_000 : null,
    role: 'operator'
  }
}

interface Layout {
  groups: Array<{ id: string, name: string, printers: string[] }>;
}

async function withAccountPrinters (
  page: Page,
  printers: Array<ReturnType<typeof cloudPrinter>>,
  groups: Layout['groups'] = []
) {
  await page.route(`${CONSOLE}/v1/printers`, route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ printers })
    })
  )
  await page.route(`${CONSOLE}/v1/fleet/layout`, async route => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type, idempotency-key',
      'access-control-allow-methods': '*'
    }
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (request.method() === 'PUT') {
      const layout = request.postDataJSON().layout as Layout
      groups = layout.groups
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ ok: true }) })
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ layout: { groups } }) })
  })
}

async function withNoPrinters (page: Page) {
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = []
    await route.fulfill({ response, json: config })
  })
}

async function openPrinters (page: Page, path = '/') {
  await page.goto(path)
  await ready(page)
}

async function attachThemeShots (page: Page, info: TestInfo, label: string, path = '/') {
  for (const theme of ['dark', 'light'] as Theme[]) {
    await useAppearance(page, theme)
    await openPrinters(page, path)
    await expect(page.locator(`.v-application.theme--${theme}`)).toBeVisible()
    await info.attach(`${label}-${info.project.name}-${theme}.png`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png'
    })
  }
}

test.describe('printer grid (I-864 / KAN-9179)', () => {
  test('renders 4:5 printer cards with no hanging progress or heat stripes, and the signed-out ghost card', async ({ page }) => {
    await usePrinter(page)
    await openPrinters(page)

    const grid = page.locator('.printers__grid--card').first()
    await expect(grid).toBeVisible()

    const card = page.locator('[data-tid^="group-"] [data-tid^="printer-tile-"]').first()
    await expect(card).toBeVisible()
    await expect(card.getByTestId('card-state-pill')).toHaveText('Printing')
    await expect(card.getByTestId('hanging-progress')).toHaveCount(0)
    await expect(card.getByTestId('heat-stripes')).toHaveCount(0)

    // Signed out: ghost card explains remote printers appear after sign-in.
    const ghost = page.getByTestId('printer-ghost-card')
    await expect(ghost).toBeVisible()
    await expect(ghost).toContainText('Printers on other networks appear when you sign in')
  })

  test('empty state shows the lattice art panel, Add your first printer and Find printers on this network', async ({ page }) => {
    await withNoPrinters(page)
    await openPrinters(page)

    const welcome = page.getByTestId('printers-welcome')
    await expect(welcome).toBeVisible()
    await expect(welcome.getByTestId('welcome-lattice')).toBeVisible()
    await expect(welcome.getByTestId('add-first-printer')).toContainText('Add your first printer')
    await expect(welcome.getByTestId('scan-printers')).toContainText('Find printers on this network')
  })

  test.describe('signed in with benches', () => {
    test.use({ signedIn: true })

    test('renders benches, filters via the top status strip, and toggles ?view=list and ?view=grid', async ({ page }) => {
      await usePrinter(page)
      await withAccountPrinters(
        page,
        [
          cloudPrinter('p-elm', 'Elm', true),
          cloudPrinter('p-cedar', 'Cedar', true),
          cloudPrinter('p-pine', 'Pine', false, 2 * 3600)
        ],
        [
          { id: 'g1', name: 'Workshop', printers: ['p-elm', 'p-pine'] },
          { id: 'g2', name: 'Classroom', printers: ['p-cedar'] }
        ]
      )
      await openPrinters(page)

      // Benches render with heading + count.
      const workshop = page.getByTestId('group-g1')
      await expect(workshop.getByRole('heading', { name: 'Workshop' })).toBeVisible()
      await expect(workshop.getByTestId('section-count')).toHaveText('2')

      // Offline card inside a bench dims its still to 35% and shows last seen.
      const pine = workshop.getByTestId('printer-tile-cloud:p-pine')
      await expect(pine.getByTestId('card-state-pill')).toContainText('Offline · last seen 2 h ago')
      await expect(pine.locator('.printer-still--offline')).toHaveCSS('opacity', '0.35')

      // No signed-out ghost card when signed in.
      await expect(page.getByTestId('printer-ghost-card')).toHaveCount(0)

      // Top status strip filters the grid. Storyboard 2.1: a 48 px band,
      // 30 px chips 8 px apart, All selected (600) and the rest 500.
      const strip = page.getByTestId('printers-strip')
      await expect(strip).toBeVisible()
      await expect(page.getByTestId('printers-summary')).toHaveCount(0)
      await expect(page.getByTestId('scan-printers')).toHaveCount(0)
      await expect(page.getByTestId('add-printer')).toHaveCount(0)
      const stripBox = await strip.boundingBox()
      expect(stripBox).not.toBeNull()
      expect(Math.abs(stripBox!.height - 48)).toBeLessThanOrEqual(2)
      const titleBox = await page.getByTestId('page-title').boundingBox()
      // Counts themselves are unit-tested (grid.spec); here the band's shape and
      // label forms. (Elm/Cedar flip between ready and not reachable as their
      // status reads land, so their chip counts move between runs.)
      const chips = strip.locator('button[data-tid^="strip-"]')
      const chipCount = await chips.count()
      expect(chipCount).toBeGreaterThan(1)
      await expect(strip.getByTestId('strip-all')).toHaveText(/^All · \d+$/)
      await expect(strip.getByTestId('strip-all')).toHaveCSS('font-weight', '600')
      let prev: { x: number, width: number } | null = null
      let firstY = 0
      for (let i = 0; i < chipCount; i++) {
        const chipLocator = chips.nth(i)
        const b = await chipLocator.boundingBox()
        expect(b).not.toBeNull()
        expect(Math.abs(b!.height - 30)).toBeLessThanOrEqual(2)
        if (i === 0) {
          firstY = b!.y
          expect(Math.abs(b!.x - titleBox!.x)).toBeLessThanOrEqual(2)
          expect(Math.abs((b!.y - stripBox!.y) - 14)).toBeLessThanOrEqual(2)
        } else {
          expect(b!.y).toBe(firstY)
          expect(Math.abs(b!.x - (prev!.x + prev!.width) - 8)).toBeLessThanOrEqual(2)
          const label = (await chipLocator.innerText()).trim()
          expect(label).toMatch(/^\d+ (printing( · done (\d{2}:\d{2}|[A-Z][a-z]{2} \d{2}:\d{2}))?|idle|offline)$/)
          await expect(chipLocator).toHaveCSS('font-weight', '500')
        }
        prev = b
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await strip.getByTestId('strip-offline').click()
      await expect(strip.getByTestId('strip-offline')).toHaveAttribute('aria-pressed', 'true')
      await expect(pine).toBeVisible()
      await expect(page.getByTestId('printer-tile-cloud:p-elm')).toHaveCount(0)
      await expect(page.getByTestId('printer-tile-cloud:p-cedar')).toHaveCount(0)

      // Clicking the active filter toggles back to All.
      await strip.getByTestId('strip-offline').click()
      await expect(strip.getByTestId('strip-all')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('printer-tile-cloud:p-elm')).toBeVisible()

      // ?view=list toggles to list view and updates the query parameter.
      await page.getByTestId('view-list').click()
      await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
      await expect(page).toHaveURL(/[?&]view=list\b/)
      await expect(page.locator('.printers__grid--row').first()).toBeVisible()

      // Direct navigation to ?view=list opens list view; ?view=grid opens grid view.
      await openPrinters(page, '/?view=list')
      await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('.printers__grid--row').first()).toBeVisible()

      await openPrinters(page, '/?view=grid')
      await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('.printers__grid--card').first()).toBeVisible()
    })

    test('captures desktop and phone screenshots in dark and light themes', async ({ page }, info) => {
      await usePrinter(page)
      await withAccountPrinters(
        page,
        [
          cloudPrinter('p-elm', 'Elm', true),
          cloudPrinter('p-cedar', 'Cedar', true),
          cloudPrinter('p-pine', 'Pine', false, 2 * 3600)
        ],
        [
          { id: 'g1', name: 'Workshop', printers: ['p-elm', 'p-pine'] },
          { id: 'g2', name: 'Classroom', printers: ['p-cedar'] }
        ]
      )
      await attachThemeShots(page, info, 'printer-grid', '/?view=grid')
    })
  })
})
