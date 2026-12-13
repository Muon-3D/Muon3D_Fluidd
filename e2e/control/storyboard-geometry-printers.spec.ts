/**
 * The Printers home against the storyboard (train 1, I-1036): measured, not eyeballed.
 *
 * The constants are the numbers of storyboard frames 2.1 (grid, signed out and in), 2.10 (list rows),
 * 2.14 (found cards) and 2.18 (mixed grid), read from the frame's own layout at 1440 px wide (the frames
 * are drawn on a 1280 px screen at 0.595 scale and are fluid, so each was laid out at 1440). The frames
 * draw a hanging print line, heat bars and a left gauge column on each card; those stay out (agreed), so
 * the picture box has its 10 px inset on both sides and the route icons share the detail line,
 * right-aligned (Jack, D-321).
 * Positions and sizes are within 2 px; order and alignment are exact.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { usePrinter } from './printer'

// Frame 2.1 / 2.18 at 1440 (px, relative to the card unless said).
const SB = {
  gridGap: 16, // .cgrid gap
  cardColumns1440: 5, // 2.18: five 265.6 px columns in 1392 px
  cardWidth1440: 265.6,
  margin1440: 24, // .chead and .cben side padding
  marginPhone: 16, // 2.1f phone frame
  cardRadius: 22, // .v7a-pc
  well: { x: 10, y: 10, h: 212, radius: 14 }, // .im is 232 tall, the well sits 10 px in
  bodyInset: 14, // .me padding 14 14 16
  nameTop: 246, // .im 232 + .me padding 14
  nameRow: 22, // .nm
  detailTop: 272, // .nm 22 + gap 4
  detailRow: 22, // .v7a-flr
  routeIcon: 22, // .v7a-rts .rt
  bottomPad: 16,
  more: { top: 12, right: 12, size: 34 }, // .v7a-dots
  timer: { top: 14, right: 14 }, // .v7a-tmr
  // Frame 2.1 .chead: a 52 px row, 14 px gaps, items centred on the title.
  headTitleH: 24,
  headTitleFont: 20,
  headGap: 14,
  segH: 32,
  btSize: 32,
  // Frame 2.1 .cstrip: a 48 px band (14 top padding), 30 px chips, 8 px gaps.
  stripH: 48,
  stripTopPad: 14,
  chipH: 30,
  chipGap: 8,
  // Frame 2.10: rows are 60 px, the thumbnail a 44 px circle 10 px in.
  rowH: 60,
  rowThumb: 44,
  rowThumbX: 10
}
const near = (a: number, b: number, tol = 2) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tol)
const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 600

async function box (l: Locator) {
  const b = await l.boundingBox()
  if (!b) throw new Error('not visible')
  return b
}

function cloudPrinter (id: string, name: string, online: boolean, off = 0) {
  const now = Math.floor(Date.now() / 1000)
  return { id, name, model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: online ? now : now - off, online, online_since: online ? 1_700_000_000 : null, role: 'operator' }
}

async function accountPrinters (page: Page) {
  const printers = [cloudPrinter('p-elm', 'Elm', true), cloudPrinter('p-cedar', 'Cedar', true), cloudPrinter('p-pine', 'Pine', false, 7200)]
  await page.route(`${CONSOLE}/v1/printers`, route =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ printers }) }))
  await page.route(`${CONSOLE}/v1/fleet/layout`, route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ layout: { groups: [] } }) })
  })
}

async function open (page: Page, path = '/') {
  // Storyboard 2.1's toolbar carries the Bluetooth icon, which Control rightly offers only where Web
  // Bluetooth exists; this Chromium has none, so offer a quiet radio (no printer is advertised
  // through it, so the page the tests measure is unchanged). The no-Bluetooth path is covered by
  // printers-toolbar-9882.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'bluetooth', {
      configurable: true,
      value: {
        addEventListener: () => {},
        getAvailability: async () => true,
        getDevices: async () => []
      }
    })
  })
  await page.goto(path)
  await ready(page)
  await expect(page.locator('[data-tid^="printer-tile-"]').first()).toBeVisible({ timeout: 30_000 })
}

async function expectStrip (page: Page) {
  // Frame 2.1: the 48 px chip band under the header; All selected (600), the rest 500.
  const strip = await box(page.getByTestId('printers-strip'))
  near(strip.height, SB.stripH)
  const title = await box(page.getByTestId('page-title'))
  const all = page.getByTestId('strip-all')
  const allBox = await box(all)
  near(allBox.x, title.x)
  near(allBox.y - strip.y, SB.stripTopPad)
  near(allBox.height, SB.chipH)
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await expect(all).toHaveCSS('font-weight', '600')
  await expect(all).toHaveText(/^All · \d+$/)
  const chips = await page.locator('[data-tid^="strip-"]').all()
  expect(chips.length).toBeGreaterThan(1)
  let prev: { x: number, width: number } | null = null
  for (const chip of chips) {
    const b = await box(chip)
    near(b.height, SB.chipH)
    expect(b.y).toBe(allBox.y)
    if (prev) near(b.x - (prev.x + prev.width), SB.chipGap)
    prev = b
    if ((await chip.getAttribute('data-tid')) !== 'strip-all') {
      await expect(chip).toHaveCSS('font-weight', '500')
    }
  }
}

async function expectToolbar (page: Page) {
  const title = await box(page.getByTestId('page-title'))
  await expectStrip(page)
  const seg = await box(page.locator('.phead .seg'))
  const bt = await box(page.getByTestId('connect-bluetooth'))
  const margin = phone(page) ? SB.marginPhone : SB.margin1440
  near(title.x, margin)
  near(title.height, SB.headTitleH)
  await expect(page.getByTestId('page-title')).toHaveText('Printers')
  await expect(page.getByTestId('page-title')).toHaveCSS('font-size', `${SB.headTitleFont}px`)
  await expect(page.getByTestId('page-title')).toHaveCSS('font-weight', '700')
  // Left to right: title, Grid / List, Bluetooth; on one line, centred on the title, 14 px apart.
  expect(seg.x).toBeGreaterThan(title.x + title.width)
  expect(bt.x).toBeGreaterThan(seg.x + seg.width)
  near(seg.x - (title.x + title.width), SB.headGap)
  near(bt.x - (seg.x + seg.width), SB.headGap)
  near(seg.height, SB.segH)
  near(bt.width, SB.btSize)
  near(bt.height, SB.btSize)
  const mid = (b: { y: number, height: number }) => b.y + b.height / 2
  expect(Math.abs(mid(seg) - mid(title))).toBeLessThanOrEqual(1)
  expect(Math.abs(mid(bt) - mid(title))).toBeLessThanOrEqual(1)
  // There is no summary line, Scan or Add printer (KAN-10113), and no search field (KAN-10432).
  await expect(page.getByTestId('printers-summary')).toHaveCount(0)
  await expect(page.getByTestId('scan-printers')).toHaveCount(0)
  await expect(page.getByTestId('add-printer')).toHaveCount(0)
  await expect(page.getByTestId('printers-search')).toHaveCount(0)
  await expect(page.getByRole('searchbox', { name: 'Search printers' })).toHaveCount(0)
  await expect(page.getByTestId('view-bench')).toHaveCount(0)
}

async function expectCard (page: Page, card: Locator) {
  await card.scrollIntoViewIfNeeded()
  if (!phone(page)) await card.hover()
  const c = await box(card)
  const rel = async (l: Locator) => { const b = await box(l); return { x: b.x - c.x, y: b.y - c.y, w: b.width, h: b.height, r: b.x + b.width - (c.x + c.width) } }
  const margin = phone(page) ? SB.marginPhone : SB.margin1440
  const vw = page.viewportSize()!.width
  // Outer margin: the page title, the card and the grid share one left edge.
  const title = await box(page.getByTestId('page-title'))
  near(title.x, margin)
  // The first column shares the title's left edge; the others follow at one card width and one gap.
  const column = Math.round((c.x - title.x) / (c.width + SB.gridGap))
  near(c.x, title.x + column * (c.width + SB.gridGap), 1)
  if (column === 0) expect(c.x).toBe(title.x)
  if (phone(page)) near(c.width, vw - 2 * margin)
  else near(c.width, SB.cardWidth1440)
  await expect(card).toHaveCSS('border-top-left-radius', `${SB.cardRadius}px`)

  const media = await rel(card.locator('.hcard__media'))
  near(media.x, SB.well.x); near(media.y, SB.well.y); near(media.h, SB.well.h)
  near(media.w, c.width - 2 * SB.well.x)
  await expect(card.locator('.hcard__media')).toHaveCSS('border-top-left-radius', `${SB.well.radius}px`)

  const name = await rel(card.locator('h3'))
  const pill = await rel(card.getByTestId('card-state-pill'))
  const detail = await rel(card.getByTestId('card-detail'))
  near(name.x, SB.bodyInset)
  near(pill.y + pill.h / 2, SB.nameTop + SB.nameRow / 2)
  near(name.y + name.h / 2, SB.nameTop + SB.nameRow / 2)
  near(pill.r, -SB.bodyInset)
  near(detail.x, SB.bodyInset)
  near(detail.y, SB.detailTop)
  near(detail.h, SB.detailRow)
  expect(name.x).toBe(detail.x)

  // The route icons share the detail line (Jack, D-321): same vertical centre within 1 px, right edge on the
  // pill's (frame 2.1), 22 px circles, and clear of the detail text's box, which truncates before them.
  const routes = await rel(card.locator('.hcard__routes'))
  expect(Math.abs(routes.y + routes.h / 2 - (detail.y + detail.h / 2))).toBeLessThanOrEqual(1)
  near(routes.r, -SB.bodyInset)
  near(routes.h, SB.routeIcon)
  expect(routes.x).toBeGreaterThanOrEqual(detail.x + detail.w)
  const last = (await card.getByTestId('shared-by').count()) ? await rel(card.locator('.hcard__shared')) : routes
  near(c.height - (last.y + last.h), SB.bottomPad)
  const icons = await card.locator('.hcard__routes .route-ic').all()
  for (const icon of icons) near((await box(icon)).height, SB.routeIcon)

  // The ⋯ shows on hover (always on a phone), 12 px from the top right corner.
  const more = card.getByRole('button', { name: /More actions/ })
  const m = await rel(more)
  near(m.y, SB.more.top); near(-m.r, SB.more.right); near(m.w, SB.more.size)
  const timer = card.locator('.hcard__timer')
  if (await timer.count()) near((await rel(timer)).y, SB.timer.top)
}

test.describe('Printers home against the storyboard', () => {
  test('2.1 signed out: header toolbar and card', async ({ page }) => {
    await usePrinter(page)
    await open(page)
    await expectToolbar(page)
    const grid = page.locator('.printers__grid--card').filter({ has: page.locator('article') }).first()
    await expect(grid).toHaveCSS('column-gap', `${SB.gridGap}px`)
    await expectCard(page, page.locator('article[data-tid^="printer-tile-"]').first())
    if (!phone(page)) {
      const cards = await page.locator('.printers__grid--card article[data-tid^="printer-tile-"]').all()
      expect(cards.length).toBeGreaterThan(0)
      // Five columns of 265.6 px, the ghost card last in the row, 16 px apart
      // and the same size as a printer card (storyboard 2.1: 292x334 beside a
      // 292x334 card at the frame's width; here the app's card height).
      const ghost = await box(page.getByTestId('printer-ghost-card'))
      const first = await box(cards[0])
      near(ghost.x - (first.x + first.width), SB.gridGap)
      expect(ghost.y).toBe(first.y)
      near(ghost.width, first.width)
      near(ghost.height, first.height)
    }
  })

  test('the phone card picture fills its well', async ({ page }) => {
    await usePrinter(page)
    await open(page)
    const well = page.locator('article[data-tid^="printer-tile-"] .hcard__media').first()
    const picture = well.locator('img')
    await picture.scrollIntoViewIfNeeded()
    await expect.poll(() => picture.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(picture).toHaveCSS('object-fit', phone(page) ? 'cover' : 'contain')
    if (phone(page)) {
      const wellBox = await box(well)
      const pictureBox = await box(picture)
      near(pictureBox.x, wellBox.x)
      near(pictureBox.y, wellBox.y)
      near(pictureBox.width, wellBox.width)
      near(pictureBox.height, wellBox.height)
    }
  })

  test.describe('signed in', () => {
    test.use({ signedIn: true })

    test('2.1 signed in and 2.18 mixed grid: every card shares the geometry', async ({ page }) => {
      await usePrinter(page)
      await accountPrinters(page)
      await open(page)
      await expectToolbar(page)
      const cards = await page.locator('article[data-tid^="printer-tile-"]').all()
      expect(cards.length).toBeGreaterThan(2)
      for (const card of cards) await expectCard(page, card)
    })

    test('2.10 list rows are 60 px with the thumbnail 10 px in', async ({ page }) => {
      await usePrinter(page)
      await accountPrinters(page)
      await open(page, '/?view=list')
      await expectToolbar(page)
      const row = page.locator('.printers__grid--row [data-tid^="printer-tile-"]').first()
      await expect(row).toBeVisible()
      const r = await box(row)
      near(r.height, SB.rowH)
      const thumb = await box(row.locator('.printer-thumb, [class*="thumb"]').first())
      near(thumb.width, SB.rowThumb)
      near(thumb.x - r.x, SB.rowThumbX)
      near(thumb.y + thumb.height / 2, r.y + r.height / 2)
      near(r.x, phone(page) ? SB.marginPhone : SB.margin1440)
    })
  })
})
