/**
 * Storyboard alignment train 1 (I-1036, I-1038): the account menu against frames 2.8 (the ⋯ menu, signed out) and
 * 2.9 (the avatar menu, signed in), measured at 1440 and 390. The signed-in menu now puts My account above Theme.
 *
 * The numbers are the storyboard's own, read from its frames (CSS px, relative to the menu's outer box):
 * the menu is 320 wide with 14 px corners and 6 px padding; the header card is 308 wide with a 64 px banner;
 * rows are 32 px, the Theme row 46 px with a 144 x 30 pill. Positions and sizes carry +-2 px;
 * alignment (shared left edges) is exact.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { chooseTheme } from './choose-theme'

test.use({ serviceWorkers: 'block' })

const TOL = 2

// Frame 2.8 and 2.9: the menu.
const MENU = { width: 320, radius: 14, padding: 6 }
// Frame 2.9: the signed-in header card (card at 6,6; coordinates are menu-relative).
const CARD_IN = { x: 6, y: 6, w: 308, h: 121.3, bannerH: 64, avatar: { x: 18, y: 52, size: 52 }, name: { x: 80, y: 82, h: 18 }, email: { x: 80, y: 102 }, manage: { x: 6, y: 135.3, h: 32 }, groupsTop: 131.3 }
// Frame 2.8: the signed-out header card.
const CARD_OUT = { x: 6, y: 6, w: 308, h: 178, bannerH: 64, text: { x: 18, y: 78, h: 54 }, button: { y: 140, h: 32, w: 136, xs: [18, 166] }, groupsTop: 188 }
// Both frames: the Theme row and pill, the rows and Settings (offsets from the first group's top).
const THEME = { rowH: 46, rowOffset: 4, pill: { x: 166, y: 5, w: 144, h: 30 } }
const ROW_H = 32
// The Library row has two lines (its name and what is there) and is the first row below the card (KAN-14841).
const LIBRARY_ROW_H = 44
const ALL_STAFF_TIDS = ['account-admin', 'account-fleet', 'account-observability'] as const

type Box = { x: number, y: number, w: number, h: number }

async function visit (page: Page, path = '/') {
  await page.goto(path, { waitUntil: 'commit' })
  await ready(page)
}

const visible = (page: Page, tid: string) => page.locator(`[data-tid="${tid}"]:visible`).first()

/** A box relative to the menu's outer box. */
async function rel (menu: Locator, target: Locator): Promise<Box> {
  const m = (await menu.boundingBox())!
  const b = (await target.first().boundingBox())!
  return { x: b.x - m.x, y: b.y - m.y, w: b.width, h: b.height }
}

function near (actual: number, expected: number, label: string, tol = TOL) {
  expect(Math.abs(actual - expected), `${label}: ${actual.toFixed(1)} vs storyboard ${expected}`).toBeLessThanOrEqual(tol)
}

async function openSignedOut (page: Page) {
  await visit(page)
  await visible(page, 'topbar-more').click()
  await expect(page.getByTestId('signed-out-menu')).toBeVisible()
}

async function openSignedIn (page: Page) {
  await visit(page, '/settings/appearance')
  await visible(page, 'account').click()
  await expect(page.getByTestId('account-card').first()).toBeVisible()
}

/** The menu's outer box (the Vuetify content layer), whichever menu is open. */
const menuBox = (page: Page) => page.locator('.muon-account__menu:visible').first()

async function checkMenuShell (page: Page) {
  const menu = menuBox(page)
  // The menu scales in when it opens: wait for it to settle before measuring.
  await expect.poll(async () => Math.abs((await menu.boundingBox())!.width - MENU.width), { message: 'menu width settles at 320' }).toBeLessThanOrEqual(TOL)
  const box = (await menu.boundingBox())!
  near(box.width, MENU.width, 'menu width')
  expect(await menu.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBe(MENU.radius)
  expect(await page.locator('.muon-account__menu:visible .acct-menu').first().evaluate(el => parseFloat(getComputedStyle(el).paddingLeft))).toBe(MENU.padding)
  const view = page.viewportSize()!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(view.width)
  return menu
}

/** The banner scene is in the header card: the still for the theme, then the live scene. */
async function checkBanner (page: Page, card: Locator, menu: Locator, bannerH: number) {
  const banner = card.getByTestId('menu-banner')
  await expect(banner).toBeVisible()
  const b = await rel(menu, banner)
  const c = await rel(menu, card)
  near(b.h, bannerH, 'banner height')
  near(b.w, c.w, 'banner spans the card')
  expect(b.x, 'banner left edge is the card\'s').toBeCloseTo(c.x, 0)
  expect(b.y, 'banner top edge is the card\'s').toBeCloseTo(c.y, 0)
  await expect(banner.locator('muon-scene[family="banner"]')).toHaveCount(1)
  await expect(banner.getByTestId('menu-banner-still')).toHaveAttribute('src', /stills\/contours\/banner-show-(dark|light)\.webp$/)
}

async function checkThemeAndGroups (page: Page, menu: Locator, groupsTop: number) {
  const settings = menu.getByTestId('account-settings')
  const first = await rel(menu, menu.locator('.mh-rows .mh-row').first())
  near(first.y, groupsTop + THEME.rowOffset, 'first row top')
  const signed = await menu.getByTestId('account-profile').isVisible()
  if (!signed) await settings.click()
  const previous = await rel(menu, signed ? menu.locator('.mh-rows hr').first() : settings)
  const row = menu.getByTestId('menu-theme').first()
  const r = await rel(menu, row)
  near(r.y, previous.y + previous.h + (signed ? 5 : 0), 'theme follows the account links or the guest Settings row')
  near(r.h, THEME.rowH, 'theme row height')
  const pill = await rel(menu, menu.locator('.mh-choices').first())
  near(pill.x, THEME.pill.x, 'theme pill left')
  near(pill.y, r.y + THEME.pill.y, 'theme pill top')
  near(pill.w, THEME.pill.w, 'theme pill width')
  near(pill.h, THEME.pill.h, 'theme pill height')

  const items = menu.locator('.mh-rows .mh-row')
  const count = await items.count()
  expect(count).toBeGreaterThan(2)
  await expect(items.first()).toHaveAttribute('data-tid', 'account-library')
  for (let i = 0; i < count; i++) near((await rel(menu, items.nth(i))).h, i ? ROW_H : LIBRARY_ROW_H, `row ${i} height`)
  const iconXs = new Set<number>()
  for (let i = 0; i < count; i++) iconXs.add(Math.round((await rel(menu, items.nth(i).locator('svg').first())).x))
  expect([...iconXs], 'row icons share one left edge').toHaveLength(1)
}

test.describe('2.8 the ⋯ menu, signed out', () => {
  test('the header card: banner scene, text and the two buttons', async ({ page }) => {
    await openSignedOut(page)
    const menu = await checkMenuShell(page)
    const card = page.getByTestId('signin-card')
    const c = await rel(menu, card)
    near(c.x, CARD_OUT.x, 'card left')
    near(c.y, CARD_OUT.y, 'card top')
    near(c.w, CARD_OUT.w, 'card width')
    near(c.h, CARD_OUT.h, 'card height')
    expect(await card.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBe(14)
    await checkBanner(page, card, menu, CARD_OUT.bannerH)
    const text = await rel(menu, card.locator('.acct-signin__text'))
    near(text.x, CARD_OUT.text.x, 'text left')
    near(text.y, CARD_OUT.text.y, 'text top')
    near(text.h, CARD_OUT.text.h, 'text height')
    const buttons = [await rel(menu, card.getByTestId('menu-sign-in')), await rel(menu, card.getByTestId('menu-create-account'))]
    buttons.forEach((b, i) => {
      near(b.x, CARD_OUT.button.xs[i], `button ${i} left`)
      near(b.y, CARD_OUT.button.y, `button ${i} top`)
      near(b.w, CARD_OUT.button.w, `button ${i} width`)
      near(b.h, CARD_OUT.button.h, `button ${i} height`)
    })
    expect(buttons[0].y, 'the two buttons share a top edge').toBeCloseTo(buttons[1].y, 0)
    await expect(page.getByTestId('account-staff-group')).toHaveCount(0)
    for (const tid of ALL_STAFF_TIDS) await expect(page.getByTestId(tid)).toHaveCount(0)
  })

  test('Theme, the rows and the group spacing', async ({ page }) => {
    await openSignedOut(page)
    const menu = await checkMenuShell(page)
    await checkThemeAndGroups(page, menu, CARD_OUT.groupsTop)
  })

  test('the banner follows the theme, and the menu stays open while it changes', async ({ page }) => {
    await openSignedOut(page)
    const menu = page.getByTestId('signed-out-menu')
    await page.getByTestId('account-settings').click()
    const still = page.getByTestId('signin-card').getByTestId('menu-banner-still')
    for (const [mode, file] of [['light', 'light'], ['dark', 'dark']] as const) {
      await page.getByTestId(`menu-theme-${mode}`).click()
      await expect(menu).toBeVisible()
      await expect(page.getByTestId(`menu-theme-${mode}`)).toHaveAttribute('aria-checked', 'true')
      await expect(still).toHaveAttribute('src', new RegExp(`banner-show-${file}\\.webp$`))
    }
    await page.getByTestId('menu-theme-auto').click()
    await expect(menu).toBeVisible()
  })
})

test.describe('2.9 the avatar menu, signed in', () => {
  test.use({ signedIn: true })
  test.beforeEach(async ({ page, account, baseURL }) => {
    account.staffRole = null
    await serveConsoleHere(page, account, new URL(baseURL!).origin)
  })

  test('the header card: banner scene, picture, name, email and My account', async ({ page }) => {
    await openSignedIn(page)
    const menu = await checkMenuShell(page)
    const card = page.getByTestId('account-card')
    const c = await rel(menu, card)
    near(c.x, CARD_IN.x, 'card left')
    near(c.y, CARD_IN.y, 'card top')
    near(c.w, CARD_IN.w, 'card width')
    near(c.h, CARD_IN.h, 'card height')
    expect(await card.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBe(14)
    await checkBanner(page, card, menu, CARD_IN.bannerH)
    const avatar = await rel(menu, card.getByTestId('account-card-avatar'))
    near(avatar.x, CARD_IN.avatar.x, 'picture left')
    near(avatar.y, CARD_IN.avatar.y, 'picture top (over the banner edge)')
    near(avatar.w, CARD_IN.avatar.size, 'picture width')
    near(avatar.h, CARD_IN.avatar.size, 'picture height')
    const name = await rel(menu, card.getByTestId('account-card-name'))
    const email = await rel(menu, card.getByTestId('account-card-email'))
    await expect(card.getByTestId('account-open')).toBeHidden()
    const library = await rel(menu, menu.getByTestId('account-library'))
    const manage = await rel(menu, menu.getByTestId('account-profile'))
    near(name.x, CARD_IN.name.x, 'name left')
    near(name.y, CARD_IN.name.y, 'name top')
    near(name.h, CARD_IN.name.h, 'name line height')
    near(email.x, CARD_IN.email.x, 'email left')
    near(email.y, CARD_IN.email.y, 'email top')
    near(manage.x, CARD_IN.manage.x, 'Manage left')
    near(library.y, CARD_IN.manage.y, 'Library top')
    near(library.h, LIBRARY_ROW_H, 'Library height')
    near(manage.y, CARD_IN.manage.y + LIBRARY_ROW_H, 'Manage top')
    near(manage.h, CARD_IN.manage.h, 'Manage height')
    // Exact alignment: name and email share a left edge, the first link's icon lines up with the picture, and the picture sits over the banner edge.
    expect(email.x, 'name and email share a left edge').toBeCloseTo(name.x, 0)
    const glyph = await rel(menu, menu.getByTestId('account-profile').locator('svg').first())
    expect(glyph.x, 'My account lines up with the picture').toBeCloseTo(avatar.x, 0)
    expect(avatar.y, 'the picture overlaps the banner').toBeLessThan(c.y + CARD_IN.bannerH)
    expect(name.y, 'name above email above Manage').toBeLessThan(email.y)
    expect(email.y).toBeLessThan(manage.y)
  })

  test('Theme, the rows and the group spacing', async ({ page }) => {
    await openSignedIn(page)
    const menu = await checkMenuShell(page)
    await checkThemeAndGroups(page, menu, CARD_IN.groupsTop)
  })

  test('the banner follows the theme, and the menu stays open while it changes', async ({ page }) => {
    await openSignedIn(page)
    const menu = page.locator('.muon-account__menu:visible').first()
    await page.getByTestId('account-settings').click()
    const still = page.getByTestId('account-card').getByTestId('menu-banner-still')
    for (const mode of ['light', 'dark', 'auto'] as const) {
      await page.getByTestId(`menu-theme-${mode}`).click()
      await expect(menu).toBeVisible()
      await expect(page.getByTestId(`menu-theme-${mode}`)).toBeFocused()
    }
    await page.getByTestId('menu-theme-light').click()
    await expect(still).toHaveAttribute('src', /banner-show-light\.webp$/)
    await page.getByTestId('menu-theme-dark').click()
    await expect(still).toHaveAttribute('src', /banner-show-dark\.webp$/)
    await expect(menu).toBeVisible()
  })

  test('the page theme can still be chosen with the menu closed again', async ({ page }) => {
    await openSignedIn(page)
    await page.getByTestId('account-settings').click()
    await page.getByTestId('menu-theme-light').click()
    await page.keyboard.press('Escape')
    await chooseTheme(page, 'dark')
    await expect(page.locator('.v-application')).toHaveClass(/theme--dark/)
  })
})
