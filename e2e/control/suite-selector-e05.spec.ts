import type { Page } from '@playwright/test'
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
        await page.locator('[data-tid="header-stop"]').tap({ trial: true, timeout: 10_000 })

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
    await expect(selector(page)).toHaveText(/MUON3D\s+Control/)
    await expect(selector(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(chevron(page)).toHaveCSS('opacity', isMobile ? '0.6' : '0')
  })

  test('2.1a hover shows the card', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Touch devices show the chevron at rest')
    const fill = await selector(page).evaluate(el => {
      const probe = document.createElement('span')
      probe.style.backgroundColor = 'var(--mh-fill)'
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

  // Signed out at 380-399 px, Sign-in is shown, so only CONTROL fits: MUON3D and the rule are hidden (KAN-13411).
  for (const width of [380, 390, 399]) {
    test(`the signed-out bar fits at ${width} px with CONTROL alone beside Sign-in`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await visit(page)
      await expect(page.getByTestId('topbar-sign-in')).toBeVisible()
      await expect(selector(page).locator('.suite__product')).toBeVisible()
      await expect(selector(page).locator('.suite__mark')).toBeHidden()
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
    if (isMobile) {
      // Below 400 px with Sign-in only one of the two fits: CONTROL stands alone, no wider than MUON3D was (KAN-13411).
      await expect(page.locator('.suite__mark')).toBeHidden()
      await expect(page.locator('.suite__rule')).toBeHidden()
      expect(product.size).toBe('13px')
      expect(['0px', 'normal']).toContain(product.spacing)
      return
    }
    expect(mark.size).toBe('18px')
    expect(['0px', 'normal']).toContain(mark.spacing)
    expect(product.size).toBe('18px')
    // KAN-9262: CONTROL is caps in the MUON3D display font (Krona One, one weight), in the accent.
    expect(product.weight).toBe('400')
    expect(product.transform).toBe('uppercase')
    expect(product.family).toMatch(/^["']?Krona One["']?(?:,|$)/)
    expect(product.family).toBe(mark.family)
    expect(Math.abs(mark.baseline - product.baseline)).toBeLessThanOrEqual(1)
    expect(Math.abs(product.capHeight - mark.capHeight)).toBeLessThanOrEqual(1)
    expect(Math.abs(ruleHeight - 0.77 * parseFloat(mark.size))).toBeLessThanOrEqual(1)
    expect(Math.abs(before - 11)).toBeLessThanOrEqual(1)
    expect(Math.abs(after - 10)).toBeLessThanOrEqual(1)
  })

  test('R-145 the chevron is centred', async ({ page, isMobile }) => {
    async function centred () {
      await expect.poll(async () => {
        const { mark, product, arrowCentre } = await lockup(page)
        return Math.abs((isMobile ? product : mark).centre - arrowCentre)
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

  test('2.1b click opens the public products', async ({ page, isMobile }, info) => {
    if (!isMobile) await page.waitForLoadState('networkidle')
    await selector(page).click()
    await expect(menu(page)).toBeVisible()
    const rows = menu(page).getByRole('menuitem')
    expect(await rows.evaluateAll(items => items.map(item => item.getAttribute('data-tid')))).toEqual(
      ['control', 'discover', 'design', 'slicer', 'app', 'store'].map(id => `suite-item-${id}`)
    )
    await expect(rows.first()).toHaveAttribute('aria-current', 'page')
    await expect(rows.first()).toBeFocused()
    await expect(page.getByTestId('suite-item-discover')).toHaveAccessibleName('Discover Models to print')
    const { width, scroll, client } = await menu(page).evaluate(el => {
      if (!(el instanceof HTMLElement)) throw new Error('Expected the product menu container')
      return { width: el.offsetWidth, scroll: el.scrollWidth, client: el.clientWidth }
    })
    expect(width).toBeLessThanOrEqual(360)
    expect(scroll).toBeLessThanOrEqual(client + 1)
    const copy = await rows.locator('.suite-menu__name, .suite-menu__description').evaluateAll(async elements => {
      await document.fonts.ready
      return elements.map(el => ({ text: el.textContent, scroll: el.scrollWidth, client: el.clientWidth }))
    })
    expect(copy).toHaveLength(12)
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
    await expect(page.getByTestId('suite-item-app')).toHaveAccessibleName('Phone app Your printers on iPhone and Android')
    await expect(page.getByTestId('suite-item-library')).toHaveCount(0)
    await expect(page.getByTestId('suite-item-store')).toHaveAttribute('href', 'https://muon3d.com/')
    await page.mouse.click(12, 500)
    await expect(menu(page)).toBeHidden()
  })

  test('2.1b Discover opens in this tab', async ({ page, context }) => {
    await context.route('https://library.muon3d.com/**', route => route.fulfill({ contentType: 'text/html', body: '' }))
    await selector(page).click()
    await page.getByTestId('suite-item-discover').click()
    await expect(page).toHaveURL(/^https:\/\/library\.muon3d\.com\/discover$/)
    expect(context.pages()).toHaveLength(1)
  })

  test('Slicer follows its own site in this tab', async ({ page, context }) => {
    const url = 'https://slicer.muon3d.com/'
    await context.route(url, route => route.fulfill({ contentType: 'text/html', body: '' }))
    await selector(page).click()
    await expect(page.getByTestId('suite-item-slicer')).toHaveAttribute('href', url)
    await page.getByTestId('suite-item-slicer').click()
    await expect(page).toHaveURL(url)
    expect(context.pages()).toHaveLength(1)
  })

  test('a direct Slice link still embeds the slicer within Control', async ({ page }) => {
    await visit(page, '/slice')
    await expect(page).toHaveURL(/\/slice$/)
    await expect(selector(page)).toHaveAccessibleName('Muon3D Control: switch product')
    await expect(page.getByTestId('slice-view').locator('iframe[title="Muon3D Slicer"]')).toBeVisible()
  })

  test('2.1b keyboard', async ({ page }) => {
    await selector(page).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('suite-item-control')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId('suite-item-discover')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toBeHidden()
    await expect(selector(page)).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(page.getByTestId('suite-item-store')).toBeFocused()
    await page.keyboard.press('Home')
    await expect(page.getByTestId('suite-item-control')).toBeFocused()
    await page.keyboard.press('End')
    await expect(page.getByTestId('suite-item-store')).toBeFocused()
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

  // KAN-13411: between a phone and a computer the bar still says which product this is.
  for (const [width, mark] of [[600, false], [767, false], [768, true], [959, true]] as const) {
    test(`the bar names the product at ${width} px, ${mark ? 'beside' : 'without'} MUON3D`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await visit(page)
      await expect(page.getByTestId('account')).toBeVisible()
      await expect(selector(page).locator('.suite__product')).toBeVisible()
      await expect(selector(page).locator('.suite__mark')).toBeVisible({ visible: mark })
      expectFit(await barFit(page), width)
    })
  }

  test('the product menu is solid and starts where the bar ends, also below a safe area', async ({ page }) => {
    await visit(page)
    const bar = page.locator('.app-header')
    const height = (await bar.boundingBox())!.height
    for (const inset of [0, 44]) {
      await page.evaluate(inset => document.documentElement.style.setProperty('--muon-safe-top', `${inset}px`), inset)
      await expect(bar).toHaveCSS('height', `${height + inset}px`)
      await expect(page.locator('.muon-main')).toHaveCSS('padding-top', `${height + inset}px`)
      await selector(page).click()
      await expect(menu(page)).toHaveCSS('opacity', '1')
      await expect(menu(page)).toHaveCSS('background-color', /^rgb\(/)
      await expect(menu(page)).toHaveCSS('backdrop-filter', 'none')
      expect(Math.abs((await menu(page).boundingBox())!.y - height - inset)).toBeLessThanOrEqual(1)
      await page.keyboard.press('Escape')
      await expect(menu(page)).toBeHidden()
    }
  })

  // KAN-9262: CONTROL is Krona One caps, much wider than the Inter it was sized for.
  for (const width of [320, 340, 359, 360, 380, 399]) {
    test(`the signed-in bar fits at ${width} px: no overflow, nothing overlaps the lock-up`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await visit(page)
      await expect(page.getByTestId('account')).toBeVisible()
      // Below 380 px the bar has no room for both: MUON3D is hidden with the rule, and CONTROL stands alone (KAN-13411).
      await expect(selector(page).locator('.suite__product')).toBeVisible()
      await expect(selector(page).locator('.suite__mark')).toBeVisible({ visible: width >= 380 })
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
  test('offline Discover opens separately and leaves the printer and header stop in place', async ({ page, context }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await visit(page, `${PRINTER}/jobs`)
    const stop = page.getByTestId('header-stop')
    await stop.click({ trial: true })
    const original = page.url()
    await context.route('https://library.muon3d.com/**', route => route.abort('internetdisconnected'))
    await context.setOffline(true)
    try {
      await selector(page).click()
      const library = page.getByTestId('suite-item-discover')
      await expect(menu(page).getByText('These need the internet.', { exact: true })).toBeVisible()
      await expect(library).toHaveAttribute('target', '_blank')
      const [tab] = await Promise.all([context.waitForEvent('page'), library.click()])
      await expect(page).toHaveURL(original)
      await expect(selector(page)).toHaveAccessibleName('Muon3D Control: switch product')
      await expect(menu(page)).toHaveCount(0)
      await expect(page.getByText('These need the internet.', { exact: true })).toHaveCount(0)
      await stop.click({ trial: true })
      await tab.close()
    } finally {
      await context.setOffline(false)
    }
  })

  test('2.1 the product menu opens without internet on the printer origin', async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await visit(page)
    await expect(page.getByTestId('header-brand')).toHaveCount(0)
    await expect(selector(page)).toBeVisible()
    await page.context().setOffline(true)
    try {
      await selector(page).click()
      await expect(menu(page)).toBeVisible()
      await expect(menu(page).getByRole('menuitem')).toHaveCount(6)
      await expect(menu(page).getByText('These need the internet.', { exact: true })).toBeVisible()
      await expect(page.getByTestId('suite-item-control')).toHaveAttribute('aria-current', 'page')
      for (const id of ['discover', 'design', 'slicer', 'store']) {
        await expect(menu(page).locator(`a[data-tid="suite-item-${id}"]`)).toHaveAttribute('href', /^https:\/\//)
      }
      for (const id of ['fleet', 'admin', 'observability']) await expect(page.getByTestId(`suite-item-${id}`)).toHaveCount(0)
    } finally {
      await page.context().setOffline(false)
    }
    await expect(menu(page)).toBeVisible()
    await expect(menu(page)).not.toContainText('These need the internet.')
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
      // The product word uses the same contrast pair as the other sites.
      const { product, ink } = await page.evaluate(() => {
        const probe = document.createElement('span')
        probe.style.color = 'var(--mh-accent)'
        document.body.append(probe)
        const ink = getComputedStyle(probe).color
        probe.remove()
        return { product: getComputedStyle(document.querySelector('.suite__product')!).color, ink }
      })
      expect(product).toBe(ink)
      expect(product).toBe(theme === 'dark' ? 'rgb(128, 214, 209)' : 'rgb(36, 104, 100)')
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
