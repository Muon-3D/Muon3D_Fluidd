/**
 * KAN-9889 (with 9888): the hanging contours sit under the bar, edge to edge and in the flow; the bar itself
 * is opaque (KAN-13411) and has no theme switch. The page shows the still first and fetches the live scene when idle. KAN-10434 removes the
 * banner from printer-framed pages. The mounted scene is asserted by its attributes (the pinned hanging contours:
 * family=banner, scene=contours, step=show, crop=viewport), not by pixels. On All printers the four cards lie over the
 * banner, which takes no room of its own there.
 */
import type { Page } from '@playwright/test'
import { PRINTER_PAGE_PATHS } from '../../src/router/printerPagePaths'
import { test, expect, ready, PRINTER } from '../fixtures'
import { usePrinter, PRESETS } from './printer'
import { chooseTheme } from './choose-theme'

test.use({ serviceWorkers: 'block' })

/** The page's own colour, dark or light, with nothing showing through (KAN-13411). */
const OPAQUE = /^rgb\((20, 20, 20|242, 242, 247)\)$/

const banner = (page: Page) => page.getByTestId('control-banner')
const still = (page: Page) => page.getByTestId('control-banner-still')
const scene = (page: Page) => page.locator('muon-scene.control-banner__live')

/** The live scene the banner mounts once idle: the hanging contours, pinned by attribute. */
async function expectHangingContoursScene (page: Page) {
  await expect(scene(page)).toHaveCount(1, { timeout: 15_000 })
  await expect(scene(page)).toHaveAttribute('family', 'banner')
  await expect(scene(page)).toHaveAttribute('scene', 'contours')
  await expect(scene(page)).toHaveAttribute('step', 'show')
  await expect(scene(page)).toHaveAttribute('crop', 'viewport')
}

async function sitsBehindTheBar (page: Page, cardsOver = false) {
  await expect(banner(page)).toBeVisible()
  const header = page.locator('.app-header')
  await expect(header).toHaveCSS('background-color', OPAQUE)
  await expect(header).not.toHaveCSS('border-bottom-color', 'rgba(0, 0, 0, 0)')
  const bar = (await header.boundingBox())!
  const box = (await banner(page).boundingBox())!
  const view = page.viewportSize()!
  expect(Math.abs(box.y - bar.y)).toBeLessThanOrEqual(1)
  // Edge to edge of the page: a printer's rail, when there is one, keeps its own column.
  const main = (await page.locator('.muon-main').boundingBox())!
  const rail = await page.locator('.muon-main').evaluate(el => parseFloat(getComputedStyle(el).paddingLeft))
  expect(Math.abs(box.x - (main.x + rail))).toBeLessThanOrEqual(1)
  expect(box.x + box.width).toBeGreaterThanOrEqual(view.width - 20)
  expect(box.y + box.height - (bar.y + bar.height)).toBeGreaterThanOrEqual(60)
  await expect(banner(page)).toHaveCSS('pointer-events', 'none')
  // The fade is a mask over the whole banner, not an overlay.
  expect(await banner(page).evaluate(el => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage)).toContain('linear-gradient')
  const content = (await page.locator('.muon-content').first().boundingBox())!
  if (cardsOver) expect(Math.abs(content.y - (bar.y + bar.height))).toBeLessThanOrEqual(1)
  else expect(content.y).toBeGreaterThanOrEqual(box.y + box.height - 1)
  await expectHangingContoursScene(page)
}

test.describe('pages with the banner', () => {
  test('All printers', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('print-cards')).toBeVisible()
    await sitsBehindTheBar(page, true)
    await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
  })

  for (const width of [320, 360, 390, 600, 768, 1024, 1440, 1920]) {
    test(`All printers at ${width} px: the cards lie over the banner, which ends just under them`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'the widths are set here')
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')
      await ready(page)
      await expect(page.getByTestId('print-cards')).toBeVisible()
      const header = (await page.locator('.app-header').boundingBox())!
      const box = (await banner(page).boundingBox())!
      const cards = await page.locator('.print-card').evaluateAll(all => all.map(card => {
        const r = card.getBoundingClientRect()
        return {
          top: r.top,
          bottom: r.bottom,
          pressed: [[r.width / 2, r.height / 2], [r.width / 2, 3], [r.width / 2, r.height - 3]]
            .every(([x, y]) => card.contains(document.elementFromPoint(r.left + x, r.top + y))),
          ground: getComputedStyle(card).backgroundColor
        }
      }))
      const top = Math.min(...cards.map(c => c.top))
      const bottom = Math.max(...cards.map(c => c.bottom))
      // The usual distance below the bar, with no empty band above the cards.
      expect(Math.round(top - (header.y + header.height))).toBe(16)
      expect(box.y + box.height).toBeGreaterThanOrEqual(bottom)
      expect(box.y + box.height - bottom).toBeLessThanOrEqual(32)
      expect(cards.map(c => c.pressed)).toEqual([true, true, true, true])
      for (const card of cards) expect(card.ground).toMatch(/^rgb\(/)
    })
  }

  test('the same opaque colour and border at the top, while scrolled and back at the top', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    const header = page.locator('.app-header')
    const look = () => header.evaluate(el => {
      const { backgroundColor, borderBottomColor, backdropFilter } = getComputedStyle(el)
      return { backgroundColor, borderBottomColor, backdropFilter }
    })
    await expect(header).toHaveCSS('background-color', OPAQUE)
    const initial = await look()
    await page.evaluate(() => { document.body.style.minHeight = `${window.innerHeight * 3}px` })
    for (const y of [200, 0]) {
      await page.evaluate(y => window.scrollTo(0, y), y)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
      expect(await look()).toEqual(initial)
    }
  })

  test('the account pages', async ({ page }) => {
    await page.goto('/account/appearance')
    await ready(page)
    await sitsBehindTheBar(page)
  })

  test('the top bar remains clickable over the banner', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expect(banner(page)).toBeVisible()
    await page.getByTestId('command-bar-open').click()
    await expect(page.getByTestId('command-bar')).toBeVisible()
  })
})

test.describe('the still and the theme', () => {
  test('the still follows the theme and the page keeps its grey background', async ({ page }) => {
    await page.goto('/account/appearance')
    await ready(page)
    await expect(still(page)).toHaveAttribute('src', /stills\/contours\/banner-show-dark\.webp$/)
    const darkBg = await banner(page).evaluate(el => getComputedStyle(el).backgroundColor)
    expect(darkBg).toBe('rgb(20, 20, 20)')

    await chooseTheme(page, 'light')
    await expect(still(page)).toHaveAttribute('src', /stills\/contours\/banner-show-light\.webp$/)
    expect(await banner(page).evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(242, 242, 247)')
  })

  test('the still and the scene files load from the app', async ({ page, request, baseURL }) => {
    await page.goto('/')
    await ready(page)
    for (const file of ['element.js', 'stills/contours/banner-show-dark.webp', 'stills/contours/banner-show-light.webp']) {
      const res = await request.get(`${baseURL}/vendor/muon3d-scenes/${file}`)
      expect(res.status(), file).toBe(200)
    }
  })
})

test.describe('motion', () => {
  test('the page scene wraps its outer dots beyond the ends of the fans', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expectHangingContoursScene(page)
    // Sample the same module and element that supply the live shader, including on CI without a GPU.
    const paths = await scene(page).evaluate(async el => {
      const { default: contours, debug } = await import(/* @vite-ignore */ '/vendor/muon3d-scenes/scene-contours.js' as string)
      const frame = { el, seedInt: 42, width: el.clientWidth, height: el.clientHeight, family: 'banner' }
      return Object.keys(contours.uniforms).filter(key => key.startsWith('u_tr')).flatMap(key => {
        const read = (t: number) => contours.uniforms[key]({ ...frame, t })
        if (!read(0)[3]) return []
        const before = read(9.999)
        const after = read(10)
        return [{ outer: before[0] === debug.OUTER_RING, wraps: before[1] > 1 && after[1] < 0 }]
      })
    })
    expect(paths).toHaveLength(3)
    expect(paths.every(path => path.outer)).toBe(true)
    expect(paths.some(path => path.wraps)).toBe(true)
  })

  test('under reduced motion the live scene holds still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await ready(page)
    await expect(banner(page)).toBeVisible()
    await expect(page.locator('muon-scene.control-banner__live')).toHaveCount(1, { timeout: 15_000 })
    // 'reduced' draws one frame; the scene never reaches the 'live' (animating) state.
    await page.waitForTimeout(1500)
    expect(await page.locator('muon-scene.control-banner__live').getAttribute('data-state')).not.toBe('live')
  })
})

test('the banner does not make the page scroll sideways', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  await expect(banner(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test.describe('the banner is left out where it does not belong', () => {
  test(`no banner on hosted ${PRINTER} Overview`, async ({ page, open }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await open('/')
    await expect(page.getByTestId('overview-page')).toBeVisible()
    await expect(banner(page)).toHaveCount(0)
  })

  // Where an address ends up, if not at itself. This build has Design switched off, so /design is the Overview (KAN-14840).
  const moved: Record<string, string> = { '/settings/macros/0': '/settings#macros', '/design': '' }
  for (const path of [...PRINTER_PAGE_PATHS, '/print', '/library/example', '/settings/macros/0']) {
    test(`no banner on hosted ${PRINTER}${path}`, async ({ page, open }) => {
      await usePrinter(page, PRESETS.idleHomed())
      await open(`${PRINTER}${path}`)
      await expect(page).toHaveURL(`${PRINTER}${moved[path] ?? path}`)
      await expect(banner(page)).toHaveCount(0)
    })
  }

  for (const path of ['/sign-in', '/setup']) {
    test(`not on ${path}`, async ({ page }) => {
      await page.goto(path)
      await ready(page)
      await expect(banner(page)).toHaveCount(0)
      await expect(page.locator('muon-scene')).toHaveCount(0)
    })
  }

  test.describe('on a printer\'s own origin', () => {
    test.use({ printerHosted: true })

    for (const [path, pageId] of [['/jobs', 'jobs-page'], ['/settings', 'settings-page']]) {
      test(`no banner on ${PRINTER}${path}`, async ({ page, open }) => {
        await usePrinter(page, PRESETS.idleHomed())
        await open(path)
        await expect(page.getByTestId(pageId)).toBeVisible()
        await expect(banner(page)).toHaveCount(0)
      })
    }

    test('no banner, no scene element and no scene bytes', async ({ page }) => {
      const scenes: string[] = []
      page.on('request', request => {
        if (request.url().includes('vendor/muon3d-scenes/')) scenes.push(request.url())
      })
      await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await page.goto('/')
      await ready(page)
      await expect(banner(page)).toHaveCount(0)
      await expect(page.locator('muon-scene')).toHaveCount(0)
      await page.waitForLoadState('networkidle')
      expect(scenes).toEqual([])
    })
  })
})
