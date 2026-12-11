import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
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
  test(`a printing card has right-aligned route icons on the detail row and no heat or progress line (${theme})`, async ({ page }) => {
    await usePrinter(page)
    await useAppearance(page, theme)
    await home(page)
    const card = boxwood(page)

    // Gone: heat stripes and the hanging progress line with its percent.
    await expect(page.getByTestId('heat-stripes')).toHaveCount(0)
    await expect(page.getByTestId('hanging-progress')).toHaveCount(0)

    // Kept: state pill, detail line, timer pill.
    await expect(card.getByTestId('card-state-pill')).toBeVisible()
    await expect(card.getByTestId('card-detail')).toBeVisible()
    await expect(card.getByTestId('timer-pill')).toBeVisible()

    // The route icons share the detail row and align with the state pill.
    const icons = card.locator('[data-tid^="route-icons-"]')
    await expect(icons).toBeVisible()
    const detail = (await card.getByTestId('card-detail').boundingBox())!
    const row = (await icons.boundingBox())!
    const box = (await card.boundingBox())!
    const pill = (await card.getByTestId('card-state-pill').boundingBox())!
    expect(Math.abs(row.y + row.height / 2 - (detail.y + detail.height / 2))).toBeLessThanOrEqual(1)
    expect(row.x).toBeGreaterThanOrEqual(detail.x + detail.width - 1)
    expect(Math.abs(row.x + row.width - (pill.x + pill.width))).toBeLessThanOrEqual(1)
    expect(row.y + row.height).toBeLessThanOrEqual(box.y + box.height + 1)
    expect(box.y + box.height - (row.y + row.height)).toBeLessThan(24)
    // Not over the picture any more.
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
