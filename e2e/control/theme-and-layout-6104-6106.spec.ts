/**
 * KAN-6104, 6105, 6106 (Jack, 24 Nov): the Bluetooth icon is readable on its
 * button in both themes; the light/dark switch left the bar for the account
 * menu (KAN-9888); the theme lives in Account settings and the
 * layout in the printer's settings. Desktop and phone both run every test.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { CONSOLE, serveConsoleHere } from '../fakes/console'
import { OPEN_PRINTER, useNearbyPrinters } from '../fakes/blePair'
import { usePrinter, PRESETS } from './printer'
import { chooseTheme } from './choose-theme'
import { headerStop } from './stop-press'

const app = (page: Page) => page.locator('.v-application').first()
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('muon3d.appearance'))
const storedJson = async (page: Page) => JSON.parse((await stored(page)) ?? '{}')

/** The printer's own saved settings for this page only: what a printer that chose a theme before the move holds. */
async function savedSettings (page: Page, value: Record<string, unknown>) {
  await page.route('**/server/database/item?namespace=fluidd', route => route.fulfill({
    json: { result: { namespace: 'fluidd', value: { uiSettings: value } } }
  }))
}

test.describe('the light/dark choice is in the account menu, not the bar (KAN-6105, KAN-9888)', () => {
  const here = async (page: Page) => {
    await page.goto('/account/appearance')
    await ready(page)
  }

  test('the bar has no theme switch, on any page, on a computer or a phone', async ({ page, open }) => {
    await here(page)
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
    await usePrinter(page, PRESETS.idleHomed())
    await open('/')
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
  })

  test('the account menu flips the theme, and it is still flipped after a reload', async ({ page }) => {
    await here(page)
    await expect(app(page)).toHaveClass(/theme--dark/)

    await chooseTheme(page, 'light')
    await expect(app(page)).toHaveClass(/theme--light/)

    await page.reload()
    await ready(page)
    await expect(app(page)).toHaveClass(/theme--light/)

    await chooseTheme(page, 'dark')
    await expect(app(page)).toHaveClass(/theme--dark/)
  })

  test('the menu choice is what Account > Appearance shows', async ({ page }) => {
    await here(page)
    const mode = page.getByTestId('setting-theme-mode')
    await expect(mode.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')
    await chooseTheme(page, 'light')
    await expect(app(page)).toHaveClass(/theme--light/)
    await expect(mode.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true')
  })

  test('with a printer open, every button in the bar is whole on screen, and none sits on STOP', async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await open('/')
    const viewport = page.viewportSize()!
    const estop = headerStop(page)
    await expect(estop).toBeVisible()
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

  test('Account settings has Appearance, and a choice made there is kept after a reload', async ({ page, open, account }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await open('/account/appearance')
    const appearance = page.getByTestId('account-appearance')
    await expect(appearance).toBeVisible()
    await expect(appearance.getByRole('radio', { name: 'Teal' })).toHaveAttribute('aria-checked', 'true')

    await appearance.getByRole('radio', { name: 'Blue' }).click()
    await appearance.getByTestId('setting-theme-mode').getByRole('radio', { name: 'Light' }).click()
    await expect(app(page)).toHaveClass(/theme--light/)
    await expect.poll(() => account.uiPreferences).toEqual({ color: '#7aa7ff', mode: 'light' })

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
})

test.describe('Guest appearance', () => {
  test.use({ signedIn: false })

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

  /**
   * The glyph's and the button fill's colours: which is lighter, and the WCAG ratio between them.
   * The fill is the accent at 16% over the page (storyboard 2.1's .v7a-near: var(--k-tint) with a
   * var(--k-accent) glyph), so the translucent fill is composited over its ancestors' backgrounds
   * before the ratio is read. Colours come back as rgb() or color(srgb ...) depending on the browser.
   */
  async function contrast (page: Page) {
    return page.getByTestId('connect-bluetooth').evaluate(button => {
      const parse = (css: string): number[] => {
        const nums = (css.match(/[\d.]+/g) ?? []).map(Number)
        if (css.startsWith('color(srgb')) return [nums[0] * 255, nums[1] * 255, nums[2] * 255, nums[3] ?? 1]
        return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0, nums[3] ?? 1]
      }
      const over = (fg: number[], bg: number[]) => [fg[0] * fg[3] + bg[0] * (1 - fg[3]), fg[1] * fg[3] + bg[1] * (1 - fg[3]), fg[2] * fg[3] + bg[2] * (1 - fg[3]), 1]
      const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
      const lum = (rgb: number[]) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
      // The effective page colour behind the button: ancestors composited farthest-first until opaque.
      const stack: number[][] = []
      let node: HTMLElement | null = button.parentElement
      while (node) {
        const bg = parse(getComputedStyle(node).backgroundColor)
        if (bg[3] > 0) stack.push(bg)
        if (bg[3] === 1) break
        node = node.parentElement
      }
      let backdrop = stack.length && stack[stack.length - 1][3] === 1 ? stack.pop()! : [255, 255, 255, 1]
      for (const layer of stack.reverse()) backdrop = over(layer, backdrop)
      const glyph = button.querySelector('svg.frame-icon')!
      const fill = lum(over(parse(getComputedStyle(button).backgroundColor), backdrop))
      const ink = lum(parse(getComputedStyle(glyph).color))
      return { glyphLighter: ink > fill, ratio: (Math.max(fill, ink) + 0.05) / (Math.min(fill, ink) + 0.05) }
    })
  }

  test('a light glyph on the tinted fill in dark, a dark glyph on the pale tint in light', async ({ page }) => {
    await useNearbyPrinters(page, OPEN_PRINTER)
    await page.route(`${CONSOLE}/v1/printers`, route =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ printers: [cloudPrinter(OPEN_PRINTER.id, 'Alder')] }) }))
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('connect-bluetooth')).toBeEnabled()

    await expect(app(page)).toHaveClass(/theme--dark/)
    // Storyboard 2.1's tinted circle: the accent glyph is the lighter of the pair in the dark.
    await expect.poll(async () => (await contrast(page)).glyphLighter).toBe(true)
    // The colours ease in: wait for the ratio, not one reading of it.
    await expect.poll(async () => (await contrast(page)).ratio).toBeGreaterThanOrEqual(4.5)

    // Light is chosen in Account > Appearance, which is the same on every origin (the menu's Theme pill is not
    // on every page's menu).
    await page.goto('/account/appearance')
    await ready(page)
    await page.getByTestId('setting-theme-mode').getByRole('radio', { name: 'Light' }).click()
    await expect(app(page)).toHaveClass(/theme--light/)
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('connect-bluetooth')).toBeEnabled()
    await expect(app(page)).toHaveClass(/theme--light/)
    // In the light the same accent glyph is darker than its pale tint (storyboard 2.1 light).
    await expect.poll(async () => (await contrast(page)).glyphLighter).toBe(false)
    await expect.poll(async () => (await contrast(page)).ratio).toBeGreaterThanOrEqual(3)
  })
})
