import type { Page } from '@playwright/test'
import { test, expect, ready, waitForPrinterDiscovery } from '../fixtures'
import { useAppearance, type Theme } from '../theme'
import { usePrinter } from './printer'

test.use({ serviceWorkers: 'block', signedIn: true })

test.beforeEach(async ({ page }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
})

const cards = (page: Page) => page.locator('article[data-tid^="printer-tile-"]')
const boxwood = (page: Page) => cards(page).filter({ hasText: 'Boxwood' })
const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 600

async function home (page: Page, query = '') {
  await page.goto(`/${query}`)
  await ready(page)
  await expect(boxwood(page)).toBeVisible({ timeout: 30_000 })
}

for (const theme of ['light', 'dark'] as Theme[]) {
  test(`a printing card has the route icons on its detail line, right-aligned, and no heat or progress line (${theme})`, async ({ page }) => {
    await usePrinter(page)
    await useAppearance(page, theme)
    await home(page)
    await waitForPrinterDiscovery(page)
    const card = boxwood(page)

    // Gone: heat stripes and the hanging progress line with its percent.
    await expect(page.getByTestId('heat-stripes')).toHaveCount(0)
    await expect(page.getByTestId('hanging-progress')).toHaveCount(0)

    // Kept: state pill, detail line, timer pill.
    await expect(card.getByTestId('card-state-pill')).toBeVisible()
    await expect(card.getByTestId('card-detail')).toBeVisible()
    await expect(card.getByTestId('timer-pill')).toBeVisible()

    // Jack, D-321: the route icons share the detail line, right-aligned at its right edge (storyboard
    // 2.1: .v7a-rts 72 x 22 at the detail line's right), not a row of their own at the bottom. The
    // detail text truncates before them, and they are the last line: 16 px from the card's bottom.
    const icons = card.locator('[data-tid^="route-icons-"]')
    await expect(icons).toBeVisible()
    const detail = (await card.getByTestId('card-detail').boundingBox())!
    const row = (await icons.boundingBox())!
    const box = (await card.boundingBox())!
    const centre = (b: { y: number, height: number }) => b.y + b.height / 2
    expect(Math.abs(centre(row) - centre(detail))).toBeLessThanOrEqual(1)
    expect(row.x).toBeGreaterThanOrEqual(detail.x + detail.width)
    expect(Math.abs(box.x + box.width - 14 - (row.x + row.width))).toBeLessThanOrEqual(2)
    expect(Math.abs(box.y + box.height - (row.y + row.height) - 16)).toBeLessThanOrEqual(2)
    // Not over the picture.
    const media = (await card.locator('.hcard__media').boundingBox())!
    expect(row.y).toBeGreaterThanOrEqual(media.y + media.height - 1)

    // The tooltip still works.
    const route = icons.locator('[data-tid^="route-icon-"]').first()
    if (phone(page)) await route.tap()
    else await route.hover()
    await expect(page.getByRole('tooltip')).toBeVisible()

    // Clicking a route icon does not open the card.
    const before = page.url()
    await route.click()
    await expect(page).toHaveURL(before)
  })
}

test('the list view has no heat or progress line either', async ({ page }) => {
  await usePrinter(page)
  await page.goto('/?view=list')
  await ready(page)
  await expect(page.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('heat-stripes')).toHaveCount(0)
  await expect(page.getByTestId('hanging-progress')).toHaveCount(0)
})
