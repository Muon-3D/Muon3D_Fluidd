import type { Locator, Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance, type Theme } from '../theme'
import { usePrinter, PRESETS } from './printer'

// The fixture rewrites config.json on every visit, including the theme reload.
test.use({ serviceWorkers: 'block' })

const selector = (page: Page) => page.getByTestId('suite-selector')
const chevron = (page: Page) => selector(page).locator('.suite__chevron')
const menu = (page: Page) => page.getByTestId('suite-menu')
const headerIds = ['header-brand', 'header-places', 'header-library', 'header-place-library']

async function visit (page: Page, path = '/') {
  await page.goto(path, { waitUntil: 'commit' })
  await ready(page)
}

async function serveSlicer (page: Page) {
  await page.route('**/slicer/embed.html*', route => route.fulfill({
    contentType: 'text/html',
    body: '<meta name="muon3d-embed-hosts" content="self"><title>Muon3D Slicer</title>'
  }))
}

/** The bar fits at this width: no page or bar overflow, nothing overlapping the lock-up, every control in view. */
async function barFit (page: Page) {
  await page.evaluate(() => document.fonts.ready)
  return page.evaluate(() => {
    const bar = document.querySelector('.app-header')!
    const lock = document.querySelector('.suite')!.getBoundingClientRect()
    const next = [...document.querySelectorAll('.app-header__actions > *')]
      .map(el => el.getBoundingClientRect())
      .filter(r => r.width > 0)
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      bar: bar.scrollWidth - bar.clientWidth,
      gap: Math.min(...next.map(r => r.left)) - lock.right,
      right: Math.max(...next.map(r => r.right))
    }
  })
}

function expectFit (fit: Awaited<ReturnType<typeof barFit>>, width: number) {
  expect(fit.overflow).toBeLessThanOrEqual(0)
  expect(fit.bar).toBeLessThanOrEqual(0)
  expect(fit.gap).toBeGreaterThanOrEqual(0)
  expect(fit.right).toBeLessThanOrEqual(width)
}

async function lockup (page: Page) {
  return selector(page).evaluate(async button => {
    await document.fonts.ready
    const glyphs = (name: string) => {
      const el = button.querySelector<HTMLElement>(`.suite__${name}`)!
      const style = getComputedStyle(el)
      const range = document.createRange()
      range.selectNodeContents(el)
      const text = range.getBoundingClientRect()
      const canvas = document.createElement('canvas').getContext('2d')!
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const metrics = canvas.measureText(el.textContent!)
      const baseline = text.top + metrics.fontBoundingBoxAscent
      return {
        size: style.fontSize,
        weight: style.fontWeight,
        family: style.fontFamily,
        transform: style.textTransform,
        colour: style.color,
        spacing: style.letterSpacing,
        left: text.left,
        right: text.right,
        baseline,
        capHeight: canvas.measureText('H').actualBoundingBoxAscent,
        centre: baseline + (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2
      }
    }
    const mark = glyphs('mark')
    const product = glyphs('product')
    const rule = button.querySelector('.suite__rule')!.getBoundingClientRect()
    const arrow = button.querySelector('.suite__chevron')!.getBoundingClientRect()
    return { mark, product, ruleHeight: rule.height, before: rule.left - mark.right, after: product.left - rule.right, arrowCentre: arrow.top + arrow.height / 2 }
  })
}

test.describe('cloud printer header', () => {
  test.beforeEach(async ({ page }) => {
    await serveSlicer(page)
    await visit(page, `${PRINTER}/jobs`)
  })

  test('2.1b Control goes home from a printer page', async ({ page }) => {
    await expect(page.getByTestId('printer-switch')).toBeVisible()
    await selector(page).click()
    await page.getByTestId('suite-item-control').click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: 'All printers', exact: true })).toBeVisible()
  })

  test('the phone printer header keeps its controls visible and tappable', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Phone header controls')
    const switcher = page.getByTestId('printer-switch')
    const quickActions = page.getByTestId('quick-actions')
    const bell = page.getByTestId('notices-bell')
    const badge = bell.getByTestId('notices-count')
    const header = page.locator('.app-header')
    const suite = selector(page)
    await expect(suite).toHaveAccessibleName('Muon3D Control: switch product')

    for (const width of [412, 390, 360, 320]) {
      await test.step(`${width} px`, async () => {
        await page.setViewportSize({ width, height: 844 })
        await switcher.tap({ trial: true, timeout: 10_000 })
        await quickActions.tap({ trial: true, timeout: 10_000 })
        await page.getByTestId('estop').tap({ trial: true, timeout: 10_000 })

        const suiteBox = (await suite.boundingBox())!
        expect(suiteBox.width).toBeGreaterThanOrEqual(24)
        expect(suiteBox.height).toBeGreaterThanOrEqual(24)

        const bellBox = (await bell.boundingBox())!
        const headerBox = (await header.boundingBox())!
        const actionsBox = (await header.locator('.app-header__actions').boundingBox())!
        expect(bellBox.x).toBeGreaterThanOrEqual(Math.max(0, headerBox.x, actionsBox.x))
        expect(bellBox.y).toBeGreaterThanOrEqual(Math.max(0, headerBox.y))
        expect(bellBox.x + bellBox.width, 'notices bell right edge').toBeLessThanOrEqual(
          Math.min(width, headerBox.x + headerBox.width, actionsBox.x + actionsBox.width)
        )
        expect(bellBox.y + bellBox.height).toBeLessThanOrEqual(Math.min(844, headerBox.y + headerBox.height))
        await expect(badge).toBeVisible()
        const badgeBox = (await badge.boundingBox())!
        expect(badgeBox.x, 'unread badge left edge').toBeGreaterThanOrEqual(0)
        expect(badgeBox.y, 'unread badge top edge').toBeGreaterThanOrEqual(0)
        expect(badgeBox.x + badgeBox.width, 'unread badge right edge').toBeLessThanOrEqual(width)
        expect(badgeBox.y + badgeBox.height, 'unread badge bottom edge').toBeLessThanOrEqual(844)
        await bell.tap({ trial: true, timeout: 10_000 })
      })
    }
  })
})

test.describe('cloud', () => {
  test.beforeEach(async ({ page }) => {
    await serveSlicer(page)
    await visit(page)
  })

  test('2.1 the selector is plain text at rest', async ({ page, isMobile }) => {
    await expect(selector(page)).toHaveText(/MUON3D\s*Control/)
    await expect(selector(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(chevron(page)).toHaveCSS('opacity', isMobile ? '0.6' : '0')
  })

  test('2.1a hover shows the card', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Touch devices show the chevron at rest')
    const fill = await selector(page).evaluate(el => {
      const probe = document.createElement('span')
      probe.style.backgroundColor = 'var(--m3d-fill)'
      el.append(probe)
      const colour = getComputedStyle(probe).backgroundColor
      probe.remove()
      return colour
    })
    const before = (await selector(page).boundingBox())!
    await selector(page).hover()
    await expect(selector(page)).toHaveCSS('background-color', fill)
    await expect(chevron(page)).toHaveCSS('opacity', '0.8')
    const after = (await selector(page).boundingBox())!
    expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(0.5)
  })

  // Signed out at 380-399 px, Sign-in is shown, so CONTROL and its rule are hidden (below 400 px while Sign-in shows).
  for (const width of [380, 390, 399]) {
    test(`the signed-out bar fits at ${width} px with CONTROL hidden beside Sign-in`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await visit(page)
      await expect(page.getByTestId('topbar-sign-in')).toBeVisible()
      await expect(selector(page).locator('.suite__product')).toBeHidden()
      expectFit(await barFit(page), width)
    })
  }

  // Signed out, Sign-in sits beside CONTROL from 400 px up.
  for (const width of [400, 414, 430]) {
    test(`the signed-out bar fits at ${width} px: no overflow, nothing overlaps the lock-up`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await visit(page)
      await expect(page.getByTestId('topbar-sign-in')).toBeVisible()
      await expect(selector(page).locator('.suite__product')).toBeVisible()
      expectFit(await barFit(page), width)
    })
  }

  test('2.1 the lock-up', async ({ page, isMobile }) => {
    const { mark, product, ruleHeight, before, after } = await lockup(page)
    expect(mark.size).toBe(isMobile ? '15px' : '18px')
    expect(['0px', 'normal']).toContain(mark.spacing)
    if (isMobile) {
      // Below 400 px CONTROL (wide Krona One caps) is hidden with its rule, so the bar fits; MUON3D stands alone.
      await expect(page.locator('.suite__product')).toBeHidden()
      await expect(page.locator('.suite__rule')).toBeHidden()
      return
    }
    expect(product.size).toBe('16px')
    // KAN-9262: CONTROL is caps in the MUON3D display font (Krona One, one weight), in the accent.
    expect(product.weight).toBe('400')
    expect(product.transform).toBe('uppercase')
    expect(product.family).toMatch(/^["']?Krona One["']?(?:,|$)/)
    expect(product.family).toBe(mark.family)
    expect(Math.abs(mark.baseline - product.baseline)).toBeLessThanOrEqual(1)
    expect(Math.abs(mark.capHeight - product.capHeight)).toBeLessThanOrEqual(1)
    expect(Math.abs(ruleHeight - 0.77 * parseFloat(mark.size))).toBeLessThanOrEqual(1)
    expect(Math.abs(before - 11)).toBeLessThanOrEqual(1)
    expect(Math.abs(after - 10)).toBeLessThanOrEqual(1)
  })

  test('R-145 the chevron is centred', async ({ page, isMobile }) => {
    async function centred () {
      await expect.poll(async () => {
        const { mark, arrowCentre } = await lockup(page)
        return Math.abs(mark.centre - arrowCentre)
      }).toBeLessThanOrEqual(1)
    }
    await centred()
    if (!isMobile) {
      await selector(page).hover()
      await centred()
    }
    await selector(page).click()
    await expect(menu(page)).toBeVisible()
    await centred()
  })

  test('2.1b click opens four products', async ({ page, isMobile }, info) => {
    if (!isMobile) await page.waitForLoadState('networkidle')
    await selector(page).click()
    await expect(menu(page)).toBeVisible()
    const rows = menu(page).getByRole('menuitem')
    expect(await rows.evaluateAll(items => items.map(item => item.getAttribute('data-tid')))).toEqual(
      ['control', 'slicer', 'library', 'app'].map(id => `suite-item-${id}`)
    )
    await expect(rows.first()).toHaveAttribute('aria-current', 'page')
    await expect(rows.first()).toBeFocused()
    await expect(page.getByTestId('suite-item-library')).toHaveAccessibleName(/opens in a new tab$/)
    await expect(page.getByTestId('suite-item-slicer')).toHaveAccessibleName(/opens in a new tab$/)
    const { width, scroll, client } = await menu(page).evaluate(el => ({
      width: el.offsetWidth, scroll: el.scrollWidth, client: el.clientWidth
    }))
    expect(width).toBeLessThanOrEqual(360)
    expect(scroll).toBeLessThanOrEqual(client + 1)
    const copy = await rows.locator('.suite-menu__name, .suite-menu__description').evaluateAll(async elements => {
      await document.fonts.ready
      return elements.map(el => ({ text: el.textContent, scroll: el.scrollWidth, client: el.clientWidth }))
    })
    expect(copy).toHaveLength(8)
    for (const { text, scroll, client } of copy) {
      expect(scroll, `Menu text fits: ${text}`).toBeLessThanOrEqual(client + 1)
    }
    if (!isMobile) {
      const measure = () => page.evaluate(() => performance.getEntriesByName('e05:suite-menu-open', 'measure').at(-1)?.duration)
      await expect.poll(measure).toBeDefined()
      const duration = (await measure())!
      info.annotations.push({ type: 'suite menu open', description: `${duration.toFixed(2)} ms` })
      console.log(`Suite menu open: ${duration.toFixed(2)} ms`)
      expect(duration).toBeLessThan(100)
    }
    await page.getByTestId('suite-item-app').focus()
    const qr = page.locator('.suite-menu__qr canvas')
    if (isMobile) await expect(qr).toHaveCount(0)
    else await expect(qr).toBeVisible()
    await page.mouse.click(12, 400)
    await expect(menu(page)).toBeHidden()
  })

  // Frame 2.1b (audit line 8): the menu is 298x252, rows 54, heading weight 500, description
  // 12.5px, and the external marker is the ↗ text glyph at x=272 (menu-relative). Heights are
  // exact (name 18 + description 17 under the 36 px tile); width and the glyph's left edge
  // carry the rendered font's +-2 px.
  test('2.1b menu sizes and the ↗ glyph', async ({ page }) => {
    await selector(page).click()
    await expect(menu(page)).toBeVisible()
    await expect(menu(page)).toHaveCSS('opacity', '1')
    // The enter transition scales the menu in: measure only once it has settled at full height.
    await expect.poll(async () => Math.abs((await menu(page).boundingBox())!.height - 252)).toBeLessThanOrEqual(1)

    const box = (await menu(page).boundingBox())!
    const near = (actual: number, expected: number, label: string, tol = 1) => {
      expect(Math.abs(actual - expected), `${label}: ${actual.toFixed(1)} vs storyboard ${expected}`).toBeLessThanOrEqual(tol)
    }
    const rel = async (target: Locator) => {
      const b = (await target.boundingBox())!
      return { x: b.x - box.x, y: b.y - box.y, w: b.width, h: b.height, right: b.x + b.width - box.x }
    }
    near(box.width, 298, 'menu width', 2)
    near(box.height, 252, 'menu height')

    const heading = menu(page).locator('.suite-menu__heading')
    await expect(heading).toHaveCSS('font-weight', '500')
    await expect(heading).toHaveCSS('font-size', '11px')
    await expect(heading).toHaveCSS('line-height', '14px')
    const head = await rel(heading)
    near(head.x, 16, 'heading left')
    near(head.y, 12, 'heading top')
    near(head.h, 14, 'heading height')

    const rows = menu(page).getByRole('menuitem')
    expect(await rows.count()).toBe(4)
    for (let i = 0; i < 4; i++) {
      const row = await rel(rows.nth(i))
      near(row.x, 6, `row ${i} left`)
      near(row.y, 30 + i * 54, `row ${i} top`)
      near(row.w, box.width - 12, `row ${i} width`)
      near(row.h, 54, `row ${i} height`)
      const tile = await rel(rows.nth(i).locator('.suite-menu__tile'))
      near(tile.x, 16, `row ${i} tile left`)
      near(tile.y, row.y + 9, `row ${i} tile top`)
      near(tile.w, 36, `row ${i} tile width`)
      near(tile.h, 36, `row ${i} tile height`)
      const copy = await rel(rows.nth(i).locator('.suite-menu__copy'))
      near(copy.x, 64, `row ${i} copy left`)
      await expect(rows.nth(i).locator('.suite-menu__name')).toHaveCSS('font-size', '14px')
      await expect(rows.nth(i).locator('.suite-menu__name')).toHaveCSS('line-height', '18px')
      await expect(rows.nth(i).locator('.suite-menu__description')).toHaveCSS('font-size', '12.5px')
      await expect(rows.nth(i).locator('.suite-menu__description')).toHaveCSS('line-height', '17px')
    }

    const check = await rel(page.getByTestId('suite-item-control').locator('.suite-menu__check'))
    near(check.w, 16, 'check width')
    near(check.h, 16, 'check height')
    near(check.right, box.width - 16, 'check right edge')

    for (const id of ['slicer', 'library']) {
      const glyph = page.getByTestId(`suite-item-${id}`).locator('.suite-menu__external')
      await expect(glyph).toHaveText('↗')
      await expect(glyph.locator('svg')).toHaveCount(0)
      await expect(glyph).toHaveCSS('font-size', '13px')
      const arrow = await rel(glyph)
      near(arrow.x, 272, `${id} external glyph left`, 2)
      near(arrow.right, box.width - 16, `${id} external glyph right edge`)
    }
    for (const id of ['control', 'app']) {
      await expect(page.getByTestId(`suite-item-${id}`).locator('.suite-menu__external')).toHaveCount(0)
    }
  })

  test('2.1b Library opens a new tab', async ({ page, context }) => {
    await context.route('https://library.muon3d.com/**', route => route.fulfill({ contentType: 'text/html', body: '' }))
    const current = page.url()
    await selector(page).click()
    const popup = page.waitForEvent('popup')
    await page.getByTestId('suite-item-library').click()
    await expect(await popup).toHaveURL(/^https:\/\/library\.muon3d\.com\/?$/)
    await expect(page).toHaveURL(current)
    await expect(menu(page)).toBeHidden()
  })

  test('2.1b Slicer opens a new tab', async ({ page, context }) => {
    await context.route('https://slicer.muon3d.com/**', route => route.fulfill({ contentType: 'text/html', body: '' }))
    const current = page.url()
    await selector(page).click()
    const popup = page.waitForEvent('popup')
    await page.getByTestId('suite-item-slicer').click()
    await expect(await popup).toHaveURL(/^https:\/\/slicer\.muon3d\.com\/?$/)
    await expect(page).toHaveURL(current)
    await expect(menu(page)).toBeHidden()
  })

  test('2.1b keyboard', async ({ page }) => {
    await selector(page).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('suite-item-control')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId('suite-item-library')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toBeHidden()
    await expect(selector(page)).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(page.getByTestId('suite-item-app')).toBeFocused()
    await page.keyboard.press('Home')
    await expect(page.getByTestId('suite-item-control')).toBeFocused()
    await page.keyboard.press('End')
    await expect(page.getByTestId('suite-item-app')).toBeFocused()
    await page.keyboard.press('s')
    await expect(page.getByTestId('suite-item-slicer')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(menu(page)).toBeHidden()
    await expect(page.getByTestId('command-bar-open')).toBeFocused()
  })

  test('R-043 no Library in the bar', async ({ page }) => {
    for (const id of headerIds) await expect(page.getByTestId(id)).toHaveCount(0)
  })

  test('2.1 the top bar existing controls', async ({ page }) => {
    await expect(selector(page)).toHaveCount(1)
    await expect(page.getByTestId('command-bar-open')).toHaveCount(1)
    await expect(page.getByTestId('topbar-sign-in')).toHaveCount(1)
    await expect(page.getByTestId('account')).toHaveCount(0)
    for (const id of headerIds) await expect(page.getByTestId(id)).toHaveCount(0)
  })

  test('phone', async ({ page, isMobile }) => {
    await expect(selector(page)).toBeVisible()
    await expect(page.locator('.app-header .v-toolbar__content')).toHaveCSS('height', isMobile ? '56px' : '64px')
    if (isMobile) {
      await expect(chevron(page)).toHaveCSS('opacity', '0.6')
      await expect(page.getByTestId('topbar-sign-in')).toBeInViewport({ ratio: 1 })
      for (const width of [390, 375, 360, 320]) {
        await page.setViewportSize({ width, height: 844 })
        for (const id of ['command-bar-open', 'notices-bell', 'topbar-sign-in']) {
          await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 })
        }
      }
      await page.setViewportSize({ width: 360, height: 844 })
      await page.getByTestId('command-bar-open').click()
      await expect(page.getByTestId('command-bar')).toBeVisible()
    }
    await expect(page.getByTestId('header-places')).toHaveCount(0)
  })
})

test('2.1b Slicer opens a new tab from a printer page', async ({ page, context }) => {
  await context.route('https://slicer.muon3d.com/**', route => route.fulfill({ contentType: 'text/html', body: '' }))
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await visit(page, `${PRINTER}/jobs`)
  const current = page.url()
  await selector(page).click()
  const popup = page.waitForEvent('popup')
  await page.getByTestId('suite-item-slicer').click()
  await expect(await popup).toHaveURL(/^https:\/\/slicer\.muon3d\.com\/?$/)
  await expect(page).toHaveURL(current)
  await expect(menu(page)).toBeHidden()
})

test.describe('signed in', () => {
  test.use({ signedIn: true })

  for (const width of [384, 399]) {
    test(`the cloud home shows the full lock-up at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await visit(page)
      await expect(page.getByRole('heading', { name: 'All printers', exact: true })).toBeVisible()
      await expect(page.getByTestId('account')).toBeVisible()
      const suite = selector(page)
      await expect(suite.locator('.suite__mark')).toBeVisible()
      const product = suite.locator('.suite__product')
      await expect(product).toHaveText('Control')
      await expect.soft(product).toBeVisible()
      await expect.soft(suite.locator('.suite__rule')).toBeVisible()
    })
  }

  // KAN-9262: CONTROL is Krona One caps, much wider than the Inter it was sized for.
  for (const width of [320, 340, 359, 360, 380, 399]) {
    test(`the signed-in bar fits at ${width} px: no overflow, nothing overlaps the lock-up`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await visit(page)
      await expect(page.getByTestId('account')).toBeVisible()
      // Below 380 px the bar has no room for CONTROL's wide caps: it is hidden with its rule, and MUON3D stands alone.
      await expect(selector(page).locator('.suite__product')).toBeVisible({ visible: width >= 380 })
      expectFit(await barFit(page), width)
    })
  }

  test('2.1 the top bar existing controls include the avatar', async ({ page }) => {
    await visit(page)
    await expect(page.getByTestId('account')).toHaveCount(1)
    await expect(page.getByTestId('topbar-sign-in')).toHaveCount(0)
    await expect(page.getByTestId('command-bar-open')).toHaveCount(1)
    await expect(selector(page)).toHaveCount(1)
    for (const id of headerIds) await expect(page.getByTestId(id)).toHaveCount(0)
  })
})

test.describe('printerHosted', () => {
  test.use({ printerHosted: true })
  test('2.1 the top bar existing controls include the printer-origin brand', async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await visit(page)
    await expect(page.getByTestId('header-brand')).toBeVisible()
    await expect(selector(page)).toHaveCount(0)
  })
})

test.describe('themes', () => {
  test('light and dark', async ({ page, isMobile }, info) => {
    async function capture (theme: Theme, frame: string) {
      if (!process.env.E2E_SUITE_SCREENSHOTS) return
      await page.screenshot({ path: info.outputPath(`${theme}-${frame}.png`), animations: 'disabled' })
    }

    const backgrounds: string[] = []
    for (const theme of ['light', 'dark'] as const satisfies readonly Theme[]) {
      await page.goto('about:blank')
      await useAppearance(page, theme)
      await visit(page)
      const app = page.locator('.v-application').first()
      await expect(app).toHaveClass(new RegExp(`theme--${theme}`))
      await expect(app).not.toHaveClass(new RegExp(`theme--${theme === 'light' ? 'dark' : 'light'}`))
      const background = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3d-bg').trim())
      expect(background).not.toBe('')
      backgrounds.push(background)
      await expect(selector(page)).toBeVisible()
      // CONTROL follows the chosen accent: as is on dark, darkened for contrast on light.
      const { product, ink } = await page.evaluate(() => {
        const probe = document.createElement('span')
        probe.style.color = 'var(--m3d-accent)'
        document.body.append(probe)
        const ink = getComputedStyle(probe).color
        probe.remove()
        return { product: getComputedStyle(document.querySelector('.suite__product')!).color, ink }
      })
      if (theme === 'dark') expect(product).toBe(ink)
      else expect(product).not.toBe(ink)
      await capture(theme, '2.1')
      if (!isMobile) {
        await selector(page).hover()
        await expect(chevron(page)).toHaveCSS('opacity', '0.8')
        await capture(theme, '2.1a')
      }
      await selector(page).click()
      await expect(menu(page)).toBeVisible()
      // The menu fades in: check its contrast only once it is fully opaque.
      await expect(menu(page)).toHaveCSS('opacity', '1')
      await capture(theme, '2.1b')
      await expectNoA11yViolations(page, { include: '.suite-switcher' })
    }
    expect(backgrounds[0]).not.toBe(backgrounds[1])
  })
})
