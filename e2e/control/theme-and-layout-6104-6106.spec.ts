/**
 * KAN-6104, 6105, 6106 (Jack, 24 Nov): the Bluetooth icon is readable on its
 * button in both themes; light and dark flip, on a phone too; the theme lives
 * in Account settings and the layout in the printer's settings. KAN-9888: the
 * header switch is gone (storyboard 2.1/2.1f have none) — Theme is in the
 * account menu. Desktop and phone both run every test.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { CONSOLE, serveConsoleHere } from '../fakes/console'
import { OPEN_PRINTER, useNearbyPrinters } from '../fakes/blePair'
import { usePrinter, PRESETS } from './printer'
import { useAppearance } from '../theme'

const app = (page: Page) => page.locator('.v-application').first()
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('muon3d.appearance'))
const storedJson = async (page: Page) => JSON.parse((await stored(page)) ?? '{}')

/** The printer's own saved settings for this page only: what a printer that chose a theme before the move holds. */
async function savedSettings (page: Page, value: Record<string, unknown>) {
  await page.route('**/server/database/item?namespace=fluidd', route => route.fulfill({
    json: { result: { namespace: 'fluidd', value: { uiSettings: value } } }
  }))
}

test.describe('the light/dark switch, in the account menu (KAN-6105, KAN-9888)', () => {
  // Signed out here: the ⋯ button (topbar-more) opens the menu that holds Theme.
  const toggleHere = async (page: Page) => {
    await page.goto('/account/appearance')
    await ready(page)
  }
  const openMenu = async (page: Page) => {
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
    await page.locator('[data-tid="topbar-more"]:visible').first().click()
    await expect(page.getByTestId('signed-out-menu')).toBeVisible()
    await expect(page.getByTestId('menu-theme')).toBeVisible()
  }
  const closeMenu = async (page: Page) => {
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('signed-out-menu')).toBeHidden()
  }
  /** Choose in the menu, close it (the redraw closes it anyway), reopen and read the saved choice back. */
  const chooseTheme = async (page: Page, mode: 'light' | 'dark') => {
    await openMenu(page)
    await page.getByTestId(`menu-theme-${mode}`).click()
    await expect(app(page)).toHaveClass(new RegExp(`theme--${mode}`))
    await closeMenu(page)
    await openMenu(page)
    await expect(page.getByTestId(`menu-theme-${mode}`)).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId(`menu-theme-${mode === 'light' ? 'dark' : 'light'}`)).toHaveAttribute('aria-checked', 'false')
    await closeMenu(page)
  }

  test('KAN-9888: no theme control in the header, desktop and phone; the account menu still changes it', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expect(page.locator('.app-header').getByTestId('theme-toggle')).toHaveCount(0)
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
    await expect(app(page)).toHaveClass(/theme--dark/)
    await chooseTheme(page, 'light')
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
  })

  test('flips the theme and is still flipped after a reload', async ({ page }) => {
    await toggleHere(page)
    await expect(app(page)).toHaveClass(/theme--dark/)
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)

    await chooseTheme(page, 'light')

    await page.reload()
    await ready(page)
    await expect(app(page)).toHaveClass(/theme--light/)
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
    await openMenu(page)
    await expect(page.getByTestId('menu-theme-light')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('menu-theme-dark')).toHaveAttribute('aria-checked', 'false')
    await closeMenu(page)

    await chooseTheme(page, 'dark')
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
  })

  test('the pill marks the choice it shows: Light left of Dark, the on button follows the theme', async ({ page }) => {
    await toggleHere(page)
    await openMenu(page)
    const light = page.getByTestId('menu-theme-light')
    const dark = page.getByTestId('menu-theme-dark')
    await expect(dark).toHaveAttribute('aria-checked', 'true')
    await expect(dark).toHaveClass(/ams__pill-btn--on/)
    await expect(light).not.toHaveClass(/ams__pill-btn--on/)
    const lightBox = (await light.boundingBox())!
    const darkBox = (await dark.boundingBox())!
    expect(lightBox.x).toBeLessThan(darkBox.x)
    await closeMenu(page)

    await chooseTheme(page, 'light')
    await openMenu(page)
    await expect(page.getByTestId('menu-theme-light')).toHaveClass(/ams__pill-btn--on/)
    await expect(page.getByTestId('menu-theme-dark')).not.toHaveClass(/ams__pill-btn--on/)
    await closeMenu(page)
  })

  test('the ⋯ that holds Theme sits at the right of the bar, inside the screen', async ({ page }) => {
    await toggleHere(page)
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
    const box = (await page.locator('[data-tid="topbar-more"]:visible').first().boundingBox())!
    const viewport = page.viewportSize()!
    expect(box.y).toBeLessThan(80)
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
    expect(box.x + box.width).toBeGreaterThan(viewport.width / 2)
  })

  test('has no motion when the person asks for none', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await toggleHere(page)
    await openMenu(page)
    const choice = page.getByTestId('menu-theme-light')
    await expect(choice).toBeVisible()
    expect(await choice.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s')
    await choice.click()
    await expect(app(page)).toHaveClass(/theme--light/)
    await closeMenu(page)
  })

  test('does the same as Account > Appearance, which shows it', async ({ page }) => {
    await toggleHere(page)
    const mode = page.getByTestId('setting-theme-mode')
    await expect(mode.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')
    await chooseTheme(page, 'light')
    await expect(mode.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true')
  })

  test('with a printer open: no theme control in the bar on a computer or a phone, and STOP and the bar buttons fit', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await open('/')
    const viewport = page.viewportSize()!
    const estop = page.getByTestId('estop').first()
    await expect(estop).toBeVisible()
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
    await expect(page.locator('.app-header').getByTestId('theme-toggle')).toHaveCount(0)
    // Every button in the bar is whole on screen, and none sits on another.
    const boxes: Array<{ x: number, y: number, width: number, height: number }> = []
    const buttons = page.locator('.app-header button:visible, .app-header a:visible')
    for (let i = 0; i < await buttons.count(); i++) {
      const box = await buttons.nth(i).boundingBox()
      if (!box) continue
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5)
      boxes.push(box)
    }
    const stop = (await estop.boundingBox())!
    for (const other of boxes) {
      if (Math.abs(other.x - stop.x) < 1 && Math.abs(other.y - stop.y) < 1) continue
      const apart = other.x + other.width <= stop.x + 0.5 || stop.x + stop.width <= other.x + 0.5 || other.y + other.height <= stop.y + 0.5 || stop.y + stop.height <= other.y + 0.5
      expect(apart).toBe(true)
    }
  })
})

test.describe('the theme is the account\'s, the layout the printer\'s (KAN-6106)', () => {
  test.use({ signedIn: true })

  test.beforeEach(async ({ page, account, baseURL }) => {
    await serveConsoleHere(page, account, new URL(baseURL!).origin)
  })

  test('Account settings has Appearance, and a choice made there is kept after a reload', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await open('/account/appearance')
    const appearance = page.getByTestId('account-appearance')
    await expect(appearance).toBeVisible()
    await expect(appearance.getByRole('radio', { name: 'Teal' })).toHaveAttribute('aria-checked', 'true')

    await appearance.getByRole('radio', { name: 'Blue' }).click()
    await appearance.getByTestId('setting-theme-mode').getByRole('radio', { name: 'Light' }).click()
    await expect(app(page)).toHaveClass(/theme--light/)
    await expect.poll(() => storedJson(page)).toEqual({ color: '#7aa7ff', mode: 'light' })

    await page.reload()
    await ready(page)
    await expect(app(page)).toHaveClass(/theme--light/)
    await expect(page.getByTestId('account-appearance').getByRole('radio', { name: 'Blue' })).toHaveAttribute('aria-checked', 'true')
  })

  test('the printer\'s General settings no longer hold the theme, and hold the layout', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await open('/settings#general')
    const general = page.getByTestId('general-settings')
    await expect(general).toBeVisible()
    await expect(general.getByRole('heading', { name: 'Layout', exact: true })).toBeVisible()
    await expect(page.getByTestId('layout-settings')).toBeVisible()
    await expect(general.getByRole('heading', { name: 'Look', exact: true })).toHaveCount(0)
    await expect(page.getByTestId('theme-settings')).toHaveCount(0)
    await expect(page.getByTestId('setting-theme-mode')).toHaveCount(0)
    await expect(general.getByText('Accent colour')).toHaveCount(0)
    await expect(general.getByText('Light or dark')).toHaveCount(0)
    // Nothing arranged yet: it says Default, and there is nothing to reset.
    await expect(page.getByTestId('layout-note-overview')).toHaveText('Default')
    await expect(page.getByTestId('layout-reset-overview')).toBeDisabled()
    await expect(page.getByTestId('layout-reset-control')).toBeDisabled()
    // Edit opens the page already editing.
    await page.getByTestId('layout-edit-control').click()
    await expect(page).toHaveURL(/\/control\?edit=1/)
    await expect(page.getByTestId('edit-status')).toContainText('Editing the Control layout.')
  })

  test('a theme a printer saved before the move is kept: shown, and handed to this browser', async ({ page, open }) => {
    await savedSettings(page, { theme: { color: '#7aa7ff', isDark: false, mode: 'light', logo: { src: 'logo_fluidd.svg' }, backgroundLogo: false, style: 'glass' } })
    await open(`${PRINTER}/account/appearance`)
    await expect(app(page)).toHaveClass(/theme--light/)
    await expect(page.getByTestId('account-appearance').getByRole('radio', { name: 'Blue' })).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => storedJson(page)).toEqual({ color: '#7aa7ff', mode: 'light' })
  })
})

test.describe('the Bluetooth icon (KAN-6104)', () => {
  test.use({ signedIn: true })

  function cloudPrinter (id: string, name: string) {
    const now = Math.floor(Date.now() / 1000)
    return { id, name, model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: now, online: true, online_since: 1_700_000_000, role: 'operator' }
  }

  /** The glyph's and the button fill's computed colours: which is lighter, and the WCAG ratio between them. */
  async function contrast (page: Page) {
    return page.getByTestId('connect-bluetooth').evaluate(button => {
      const parse = (css: string) => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
      const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
      const lum = (rgb: number[]) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
      const glyph = button.querySelector('.v-icon')!
      const fill = lum(parse(getComputedStyle(button).backgroundColor))
      const ink = lum(parse(getComputedStyle(glyph).color))
      return { glyphLighter: ink > fill, ratio: (Math.max(fill, ink) + 0.05) / (Math.min(fill, ink) + 0.05) }
    })
  }

  test('a dark glyph on the light fill in dark, a white glyph on the deep fill in light', async ({ page }) => {
    await useNearbyPrinters(page, OPEN_PRINTER)
    await page.route(`${CONSOLE}/v1/printers`, route =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ printers: [cloudPrinter(OPEN_PRINTER.id, 'Alder')] }) }))
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('connect-bluetooth')).toBeEnabled()

    await expect(app(page)).toHaveClass(/theme--dark/)
    await expect.poll(async () => (await contrast(page)).glyphLighter).toBe(false)
    // The colours ease in: wait for the ratio, not one reading of it.
    await expect.poll(async () => (await contrast(page)).ratio).toBeGreaterThanOrEqual(4.5)

    // KAN-9888: no header switch to click — and this signed-in, printer-served menu carries no Theme
    // pill — so seed the light appearance for the next load, as e2e/theme.ts does for other specs.
    await useAppearance(page, 'light')
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
    await expect(app(page)).toHaveClass(/theme--light/)
    await expect.poll(async () => (await contrast(page)).glyphLighter).toBe(true)
    await expect.poll(async () => (await contrast(page)).ratio).toBeGreaterThanOrEqual(3)
  })
})
