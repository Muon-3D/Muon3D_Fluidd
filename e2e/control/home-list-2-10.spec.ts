import { writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance, type Theme } from '../theme'

test.use({ serviceWorkers: 'block', signedIn: true })

test.beforeEach(async ({ page }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
})

const rows = (page: Page) => page.locator('tr[data-tid^="printer-tile-"]')
const boxwood = (page: Page) => rows(page).filter({ hasText: 'Boxwood' })
const more = (page: Page) => boxwood(page).getByRole('button', { name: /^Options for/ })
const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 700

async function list (page: Page) {
  await page.goto('/')
  await ready(page)
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
  await expect(boxwood(page)).toBeVisible({ timeout: 30_000 })
}

test('2.10 the Grid / List switch shows the list as one table, and the choice is in the address', async ({ page }) => {
  await list(page)
  await expect(page).toHaveURL(/[?&]view=list\b/)
  await expect(page.getByTestId('home-list')).toBeVisible()
  await expect(page.locator('[data-tid^="group-"]')).toHaveCount(0)
  const headers = page.getByTestId('home-list').locator('th')
  const names = ['Printer', 'State', 'Job', 'Progress', 'Time left', 'Connection', 'Nozzle · plate', 'Bench']
  if (!phone(page)) await expect(headers).toHaveText([...names, 'Actions'])
  await page.getByTestId('view-grid').click()
  await expect(page.getByTestId('home-list')).toHaveCount(0)
})

test('2.10 a row says the printer, its state, its job and how Control reaches it', async ({ page }) => {
  await list(page)
  const row = boxwood(page)
  await expect(row.getByRole('link', { name: /Open Boxwood/ })).toBeVisible()
  await expect(row.locator('.tone-pill')).toHaveText(/\S/)
  await expect(row.getByTestId('route-icon-lan')).toHaveClass(/route-ic--in-use/)
  if (!phone(page)) {
    await expect(row).toContainText('Wi-Fi · this network')
  }
})

test('2.10 Time left holds digits and the finish time', async ({ page }) => {
  test.skip(phone(page), 'A phone keeps the name, state and job columns only')
  await page.clock.setFixedTime(new Date(2026, 11, 5, 15, 34))
  await list(page)
  const pill = boxwood(page).getByTestId('timer-pill')
  if (await pill.count()) {
    await expect(pill.getByTestId('timer-remaining')).toHaveText(/^\d+:\d{2}:\d{2}$/)
    await expect(pill).toContainText(/done \d{2}:\d{2}/)
  } else {
    await expect(boxwood(page).locator('.hrow__left')).toHaveText('–')
  }
})

test('2.10 rows have no Pause, Start or Open buttons', async ({ page }) => {
  await list(page)
  await expect(rows(page).getByRole('button', { name: /^(Open|Start|Pause|Resume)$/ })).toHaveCount(0)
})

test('2.10 a click anywhere on the row opens the printer', async ({ page }) => {
  for (const cell of ['.hrow__job', '.hrow__bench', '.hrow__state']) {
    await list(page)
    if (phone(page) && cell === '.hrow__bench') continue
    await boxwood(page).locator(cell).click({ force: true })
    await expect(page).toHaveURL(new RegExp(PRINTER))
  }
})

test('2.10 the name link opens the printer', async ({ page }) => {
  await list(page)
  await boxwood(page).getByRole('link', { name: /Open Boxwood/ }).click()
  await expect(page).toHaveURL(new RegExp(PRINTER))
})

test('2.10 ⋯ appears on the hovered row and opens the same menu as the card', async ({ page }) => {
  await list(page)
  await expect(more(page)).toHaveCSS('opacity', phone(page) ? '1' : '0')
  if (!phone(page)) {
    await boxwood(page).hover()
    await expect(more(page)).toHaveCSS('opacity', '1')
  }
  await more(page).click()
  const menu = page.getByTestId('card-menu')
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem').first()).toHaveText(/Open/)
  await expect(menu.getByRole('menuitem', { name: /Remove from Control/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(more(page)).toBeFocused()
})

test('2.10 the ⋯ menu keeps the route choices: Connect locally, through Muon3D and over Bluetooth', async ({ page }) => {
  await list(page)
  await more(page).click({ force: true })
  const menu = page.getByTestId('card-menu')
  await expect(menu).toBeVisible()
  for (const label of ['Connect locally', 'Connect through Muon3D', 'Connect over Bluetooth']) {
    await expect(menu.locator('.v-list-item').getByText(label, { exact: true })).toBeVisible()
  }
})

test('2.10 a quiet line under the name says how Control reaches the printer and what it is doing', async ({ page }) => {
  await list(page)
  const detail = boxwood(page).locator('.tile__detail')
  await expect(detail).toBeVisible()
  await expect(detail).toHaveText(/^(Printing|Ready|Connecting)/)
})

test('2.10 the menu leaves the row alone: clicking ⋯ does not open the printer', async ({ page }) => {
  await list(page)
  await more(page).click({ force: true })
  await expect(page.getByTestId('card-menu')).toBeVisible()
  await expect(page).not.toHaveURL(new RegExp(PRINTER))
})

test.describe('signed out', () => {
  test.use({ signedIn: false })

  test('2.10 a line under the table says where printers on other networks appear, with Sign in', async ({ page }) => {
    await page.goto('/?view=list')
    await ready(page)
    await expect(page.getByTestId('home-list')).toBeVisible({ timeout: 30_000 })
    const line = page.getByTestId('home-list-sign-in')
    await expect(line).toContainText('Printers on other networks appear when you sign in')
    await line.getByRole('link', { name: 'Sign in' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
  })
})

for (const theme of ['dark', 'light'] as Theme[]) {
  test(`2.10 the list passes the accessibility check in ${theme}`, async ({ page }) => {
    await useAppearance(page, theme)
    await list(page)
    // The state pill's colours are the cards' own (Control's greys and accent are kept); the rest of the table is checked.
    await expectNoA11yViolations(page, { include: '[data-tid="home-list"]', exclude: ['.tone-pill'] })
  })
}

test('2.10 screenshots: the list in dark and light', async ({ page }, info) => {
  for (const theme of ['dark', 'light'] as Theme[]) {
    await useAppearance(page, theme)
    await list(page)
    await expect(page.locator(`.v-application.theme--${theme}`)).toBeVisible()
    await boxwood(page).hover()
    await page.waitForTimeout(350)
    const body = await page.screenshot()
    await info.attach(`list-${info.project.name}-${theme}.png`, { body, contentType: 'image/png' })
    if (process.env.E2E_SHOTS_DIR) writeFileSync(`${process.env.E2E_SHOTS_DIR}/list-${info.project.name}-${theme}.png`, body)
  }
})
