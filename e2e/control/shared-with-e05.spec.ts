/**
 * Frame 2.18 (also 2.16, 2.20): "Shared with N" with an avatar stack on the OWNER's printer card, and nowhere else.
 * The people come from GET /v1/printers/:id/shares through the sharing adapter, after the card is drawn.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { useAppearance } from '../theme'

test.use({ serviceWorkers: 'block', signedIn: true })

test.beforeEach(async ({ page }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
})

const cards = (page: Page) => page.locator('article[data-tid^="printer-tile-"]')
const card = (page: Page, name: string) => cards(page).filter({ hasText: name })

const person = (n: number) => ({ id: `s${n}`, printer_id: 'owned-m1', email: `person${n}@example.test`, name: ['Alex', 'Sam', 'Pat', 'Lee', 'Kim', 'Dee'][n - 1], role: 'operator', ends_at: null, created_at: 1 })

const OWNED = { id: 'owned-m1', name: 'Workshop M1', model: 'M1', state: 'idle', shared: false, online: true, role: 'operator' }
const SHARED_TO_ME = {
  id: 'theirs-m1',
  name: 'Studio M1',
  model: 'M1',
  state: 'idle',
  shared: true,
  online: true,
  role: 'operator',
  share_id: 'share-you',
  sharer: { account_id: 'alex', display_name: 'Alex Example' }
}

async function home (page: Page, name: string) {
  await page.goto('/')
  await ready(page)
  await expect(card(page, name)).toBeVisible({ timeout: 30_000 })
}

test('2.18 the owner\'s card shows "Shared with 2" and one avatar each', async ({ page, account }, info) => {
  account.printers.push(OWNED)
  account.shares['owned-m1'] = [person(1), person(2)]
  for (const theme of ['dark', 'light'] as const) {
    await useAppearance(page, theme)
    await home(page, 'Workshop M1')
    const row = card(page, 'Workshop M1').getByTestId('shared-with')
    await expect(row.getByTestId('shared-with-label')).toHaveText('Shared with 2')
    await expect(row.getByTestId('shared-with-avatar')).toHaveText(['A', 'S'])
    await expect(row.getByTestId('shared-with-more')).toHaveCount(0)
    await info.attach(`shared-with-${theme}.png`, { body: await page.screenshot(), contentType: 'image/png' })
  }
})

test('2.18 more than four people: four avatars and +k', async ({ page, account }) => {
  account.printers.push(OWNED)
  account.shares['owned-m1'] = [1, 2, 3, 4, 5, 6].map(person)
  await home(page, 'Workshop M1')
  const row = card(page, 'Workshop M1').getByTestId('shared-with')
  await expect(row.getByTestId('shared-with-label')).toHaveText('Shared with 6')
  await expect(row.getByTestId('shared-with-avatar')).toHaveCount(4)
  await expect(row.getByTestId('shared-with-more')).toHaveText('+2')
})

test('2.18 a printer shared with you shows no row and is never asked about', async ({ page, account }) => {
  account.printers.push(OWNED, SHARED_TO_ME)
  account.shares['owned-m1'] = [person(1), person(2)]
  account.shares['theirs-m1'] = [person(3)]
  const asked: string[] = []
  page.on('request', request => { if (/\/v1\/printers\/[^/]+\/shares$/.test(request.url())) asked.push(request.url()) })
  await home(page, 'Studio M1')
  await expect(card(page, 'Workshop M1').getByTestId('shared-with')).toBeVisible()
  await expect(card(page, 'Studio M1').getByTestId('shared-by')).toBeVisible()
  await expect(card(page, 'Studio M1').getByTestId('shared-with')).toHaveCount(0)
  expect(asked.every(url => url.includes('/owned-m1/'))).toBe(true)
})

test('2.18 no row when nobody is shared with', async ({ page, account }) => {
  account.printers.push(OWNED)
  const read = page.waitForResponse(/\/v1\/printers\/owned-m1\/shares$/)
  await home(page, 'Workshop M1')
  await read
  await expect(page.getByTestId('shared-with')).toHaveCount(0)
})

test('2.18 no row when the console has no shares route', async ({ page, account }) => {
  account.printers.push(OWNED)
  await page.route(/\/v1\/printers\/owned-m1\/shares$/, route => route.fulfill({
    status: 404,
    contentType: 'text/html',
    headers: { 'access-control-allow-origin': '*' },
    body: 'Not Found'
  }))
  const read = page.waitForResponse(/\/v1\/printers\/owned-m1\/shares$/)
  await home(page, 'Workshop M1')
  await read
  await expect(page.getByTestId('shared-with')).toHaveCount(0)
})

test('2.18 the card draws before the people are read', async ({ page, account }) => {
  account.printers.push(OWNED)
  account.shares['owned-m1'] = [person(1)]
  let release: () => void = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(/\/v1\/printers\/owned-m1\/shares$/, async route => {
    await held
    await route.fallback()
  })
  await home(page, 'Workshop M1')
  await expect(page.getByTestId('shared-with')).toHaveCount(0)
  release()
  await expect(card(page, 'Workshop M1').getByTestId('shared-with-label')).toHaveText('Shared with 1')
})

test('List opens sharing for the selected owner printer without opening its dashboard', async ({ page, account }) => {
  account.printers.push(OWNED, SHARED_TO_ME)
  account.shares[OWNED.id] = [person(1)]
  await home(page, OWNED.name)
  await page.getByTestId('view-list').click()
  const row = page.getByRole('row').filter({ hasText: OWNED.name })
  await row.getByRole('button', { name: `Options for ${OWNED.name}` }).click()
  await page.locator('.v-list-item').getByText('Share…', { exact: true }).click()
  await expect(page.getByTestId('share-title')).toHaveText(`Share ${OWNED.name}`)
  await expect(page.getByTestId('share-person-s1')).toContainText('Alex')
  await expect(page).toHaveURL(/view=list/)
})
