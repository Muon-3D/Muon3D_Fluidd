/**
 * KAN-13411: the top bar is the phone's in the frame the window narrows, the product's name is drawn from 320 px, and the
 * stop takes a press at its middle and at each edge. Every request is answered here: by the mocks, or by this run's own
 * servers; anything else is cut off and fails the test.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const local = (url: URL) => ['localhost', '127.0.0.1'].includes(url.hostname)
let outside: string[] = []

test.beforeEach(async ({ context, isMobile }) => {
  test.skip(isMobile, 'the widths are set here')
  outside = []
  // Page routes, the mocks', come before these.
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (local(url)) return route.fallback()
    outside.push(url.href)
    return route.abort()
  })
  await context.routeWebSocket(url => !local(url), socket => {
    outside.push(socket.url())
    socket.close()
  })
})

test.afterEach(() => {
  expect(outside).toEqual([])
})

/** Whether the product's name is drawn whole inside the bar. Read in the page, with nothing waited for. */
function nameDrawn (page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.app-header')!.getBoundingClientRect()
    const name = document.querySelector<HTMLElement>('.app-header .suite__product')!
    const r = name.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.left >= bar.left && r.right <= bar.right &&
      r.top >= bar.top && r.bottom <= bar.bottom && name.scrollWidth <= name.clientWidth
  })
}

test('narrowed from 1024 to 320 px, the next frame has the phone bar, the name and the whole stop', async ({ page, open }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/wifi')
  await expect(headerStop(page)).toBeVisible()
  await expect(page.locator('.app-header .suite__product')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  // Set up before the resize, and read in the page: the window's resize, the media queries and the next frame's
  // callbacks are one rendering step, so the reading comes in that very frame however slow the machine or the
  // test's own calls are. Vuetify's own timer starts at the resize and runs 200 ms.
  await page.evaluate(() => {
    window.addEventListener('resize', () => {
      const resizedAt = performance.now()
      requestAnimationFrame(() => {
        const bar = document.querySelector('.app-header')!
        const barBox = bar.getBoundingClientRect()
        const name = bar.querySelector<HTMLElement>('.suite__product')!
        const n = name.getBoundingClientRect()
        const stop = bar.querySelector('[data-tid="header-stop"]')!
        const s = stop.getBoundingClientRect()
        const x = s.left + s.width / 2
        const y = s.top + s.height / 2
        // The side rail and the page change in the same frame as the bar.
        const rail = document.querySelector('.app-rail')
        const content = document.querySelector('.muon-main .container')!
        ;(window as any).__resizeSeen = {
          phone: bar.classList.contains('app-header--phone'),
          height: barBox.height,
          name: n.width > 0 && n.left >= barBox.left && n.right <= barBox.right && name.scrollWidth <= name.clientWidth,
          hits: [[x, y], [s.left + 1, y], [s.right - 1, y], [x, s.top + 1], [x, s.bottom - 1]]
            .map(([px, py]) => stop.contains(document.elementFromPoint(px, py))),
          railGone: !rail || rail.getBoundingClientRect().width === 0,
          contentLeft: content.getBoundingClientRect().left,
          since: performance.now() - resizedAt
        }
      })
    }, { once: true })
  })

  await page.setViewportSize({ width: 320, height: 800 })
  const seen = await (await page.waitForFunction(() => (window as any).__resizeSeen)).jsonValue() as {
    phone: boolean, height: number, name: boolean, hits: boolean[], railGone: boolean, contentLeft: number, since: number
  }
  const { contentLeft, since, ...rest } = seen
  // The frame came before Vuetify's own 200 ms could have run, so what changed was changed by the media queries.
  expect(since).toBeLessThan(200)
  expect(rest).toEqual({ phone: true, height: 56, name: true, hits: [true, true, true, true, true], railGone: true })
  expect(contentLeft).toBeLessThan(24)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('signed out at 320 px with the stop in the menu, the name is drawn', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/settings/appearance')
  await ready(page)
  await expect(page.locator('.app-header [data-stop-menu]')).toBeVisible()
  await expect(page.getByTestId('topbar-sign-in')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await expect.poll(() => nameDrawn(page)).toBe(true)
  const menuInBar = await page.evaluate(() => {
    const bar = document.querySelector('.app-header')!.getBoundingClientRect()
    const menu = document.querySelector('.app-header [data-stop-menu]')!.getBoundingClientRect()
    return menu.left >= bar.left && menu.right <= bar.right && menu.top >= bar.top && menu.bottom <= bar.bottom
  })
  expect(menuInBar).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})
