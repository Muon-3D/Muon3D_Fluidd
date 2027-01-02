/**
 * KAN-7798 (Harry, Jack, 2 Dec): the header's MUON3D is the text colour at 18px with no tracking, even in the glass
 * look (whose .muon-wordmark rule is muted, .75rem, .24em); MUON3D and Control read as one lock-up on one baseline;
 * and All printers (`/`) has no "Printers" title in the bar.
 *
 * Run on the printer-served origin (Control at the printer's own address: the e2e vite on localhost, which no
 * blacklist names) and on a hosted one (which now has the E05 suite lock-up), in dark and light,
 * glass on and off. Desktop and phone are the two projects.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'
import { chooseTheme } from './choose-theme'

test.use({ printerHosted: true, serviceWorkers: 'block' })

const HOSTED_HOST = 'control.e2e.test'
const HOSTED = `https://${HOSTED_HOST}`
const MOCK = `http://localhost:${MOCK_PORT}`

async function hostedPage (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}` })
    if (url.pathname !== '/config.json') return route.fulfill({ response })
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), HOSTED_HOST, 'localhost', '127.0.0.1']
    config.endpoints = [MOCK]
    return route.fulfill({ response, json: config })
  })
}

async function look (page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('i')
    probe.style.color = 'var(--mh-ink)'
    const header = document.querySelector('.app-header') as HTMLElement
    header.appendChild(probe)
    const text = getComputedStyle(probe).color
    probe.remove()
    const read = (selector: string) => {
      const el = document.querySelector(selector) as HTMLElement
      if (getComputedStyle(el).display === 'none') return { color: '', size: '', spacing: '', family: '', bottom: 0, height: 0, hidden: true }
      const style = getComputedStyle(el)
      const box = el.getBoundingClientRect()
      return { color: style.color, size: style.fontSize, spacing: style.letterSpacing, family: style.fontFamily, bottom: box.bottom, height: box.height }
    }
    return {
      text,
      wordmark: read('.suite__mark'),
      product: read('.suite__product')
    }
  })
}

for (const origin of ['printer-served', 'hosted'] as const) {
  const hosted = origin === 'hosted'
  for (const theme of ['dark', 'light'] as const) {
    test.describe(`${origin}, ${theme}`, () => {
      if (hosted) {
        test.use({ printerHosted: false })
        test.afterEach(async ({ page }) => {
          // Vite can still be fetching prefetched routes after the last assertion.
          await page.unrouteAll({ behavior: 'ignoreErrors' })
        })
      }

      test.beforeEach(async ({ page }) => {
        await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
        if (hosted) {
          await hostedPage(page)
          await page.goto(`${HOSTED}/`)
        } else {
          await page.goto('/')
        }
        await ready(page)
        await expect(page.getByTestId('suite-selector')).toBeVisible()
        // Dark is the default; the account menu's Theme pill makes it light.
        if (theme === 'light') await chooseTheme(page, 'light')
        await expect(page.locator('.v-application')).toHaveClass(new RegExp(`theme--${theme}`))
      })

      for (const glass of [true, false]) {
        test(`the wordmark uses the expected colour and size with no tracking (glass ${glass ? 'on' : 'off'})`, async ({ page, isMobile }) => {
          if (!glass) await page.evaluate(() => document.documentElement.removeAttribute('data-m3d-style'))
          else await expect(page.locator('html')).toHaveAttribute('data-m3d-style', 'glass')
          const { text, wordmark, product } = await look(page)
          if (isMobile) {
            // At 390 px, signed out, there is room for one half only: the product's name (KAN-13411).
            expect(wordmark.hidden).toBe(true)
            expect(product.size).toBe('13px')
            expect(['normal', '0px']).toContain(product.spacing)
            return
          }
          expect(wordmark.color).toBe(text)
          expect(wordmark.size).toBe('18px')
          expect(['normal', '0px']).toContain(wordmark.spacing)
        })
      }

      test('no Printers title in the header on All printers', async ({ page }) => {
        await expect(page.locator('.app-header').getByText('Printers', { exact: true })).toHaveCount(0)
        await expect(page.getByTestId('header-place-printers')).toHaveCount(0)
      })

      test('the lock-up is centred in the bar, in line with the nav', async ({ page }) => {
        const mid = await page.evaluate(() => {
          const centre = (el: Element | null) => { if (!el) return null; const b = el.getBoundingClientRect(); return b.top + b.height / 2 }
          const names = '.suite__lockup'
          const text = [...document.querySelectorAll(names)].filter(el => getComputedStyle(el).display !== 'none')
          const tops = text.map(el => el.getBoundingClientRect().top)
          const bottoms = text.map(el => el.getBoundingClientRect().bottom)
          return {
            lockup: (Math.min(...tops) + Math.max(...bottoms)) / 2,
            bar: centre(document.querySelector('.app-header .v-toolbar__content')),
            search: centre(document.querySelector('[data-tid="command-bar-open"]'))
          }
        })
        expect(Math.abs(mid.lockup - mid.bar!)).toBeLessThanOrEqual(2)
        expect(mid.search).not.toBeNull()
        expect(Math.abs(mid.lockup - mid.search!)).toBeLessThanOrEqual(2)
      })

      test('MUON3D and Control use the suite lock-up', async ({ page, isMobile }) => {
        const { wordmark, product } = await look(page)
        await expect(page.getByTestId('suite-selector')).toHaveText(/MUON3D\s+Print/)
        await expect(page.getByTestId('header-brand')).toHaveCount(0)
        // On a phone (390 px, signed out) only one fits: CONTROL stands alone (KAN-13411).
        await expect(page.locator('.suite__product')).toBeVisible()
        await expect(page.locator('.suite__mark')).toBeVisible({ visible: !isMobile })
        expect(product.size).toBe(isMobile ? '13px' : '18px')
        if (!isMobile) {
          await expect(page.locator('.suite__rule')).toBeVisible()
          expect(product.size).toBe(wordmark.size)
          expect(product.family).toBe(wordmark.family)
          expect(product.height).toBe(wordmark.height)
          expect(Math.abs(product.bottom - wordmark.bottom)).toBeLessThanOrEqual(1)
        }
      })
    })
  }
}

test('the brand lock-up does not overflow the bar', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/')
  await ready(page)
  const fits = await page.evaluate(() => {
    const shown = [...document.querySelectorAll<HTMLElement>('.suite__product, .suite__mark')].find(el => getComputedStyle(el).display !== 'none') as HTMLElement
    const brand = shown.getBoundingClientRect()
    const actions = (document.querySelector('.app-header__actions') as HTMLElement).getBoundingClientRect()
    return brand.right <= actions.left + 1 && document.documentElement.scrollWidth <= window.innerWidth
  })
  expect(fits).toBe(true)
})

test('on All printers the product button names both words and marks Control current in its menu', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/')
  await ready(page)
  const brand = page.getByRole('banner').getByRole('button', { name: 'Muon3D Print: switch product', exact: true })
  await expect(brand).toHaveText(/MUON3D\s+Print/)
  await brand.click()
  await expect(page.getByTestId('suite-item-control')).toHaveAttribute('aria-current', 'page')
})

test('on a printer the product button keeps the lock-up and Control goes to All printers', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto(PRINTER)
  await ready(page)
  const brand = page.getByTestId('suite-selector')
  await expect(brand).toBeVisible()
  await expect(brand).toHaveAccessibleName('Muon3D Print: switch product')
  await expect(brand).not.toHaveAttribute('aria-current', /.*/)
  await expect(brand.locator('.suite__mark')).toHaveText('MUON3D')
  await expect(brand.locator('.suite__product')).toHaveText('Print')
  await expect(page.getByTestId('printer-switch')).toBeVisible()
  await expect(page.locator('.app-header').getByText('Printers', { exact: true })).toHaveCount(0)
  await brand.click()
  await page.getByTestId('suite-item-control').click()
  await expect(page).toHaveURL(new URL('/', page.url()).href)
  await expect(page.getByRole('heading', { name: 'All printers', exact: true })).toBeVisible()
})

// KAN-14819: on the computer's bar the name is never cut short.
for (const width of [960, 1024, 1280]) {
  test(`on a printer page at ${width} px the name is drawn whole`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'the widths are set here')
    await page.setViewportSize({ width, height: 800 })
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await page.goto(PRINTER)
    await ready(page)
    const name = page.locator('.app-header .suite__product')
    await expect(name).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    // The printer's switch keeps its arrow clear of the search: the search is what gives way.
    expect(await page.evaluate(() => {
      const search = document.querySelector('[data-tid="command-bar-open"]')!.getBoundingClientRect()
      const parts = [...document.querySelectorAll('.app-header [data-tid="printer-switch"], .app-header [data-tid="printer-switch"] *')]
      return Math.max(...parts.map(el => el.getBoundingClientRect().right)) - search.left
    })).toBeLessThanOrEqual(0)
  })
}

// KAN-14819: the name is short enough to stay on a printer's page held sideways.
test('on a printer page held sideways the name stays, drawn whole beside the stop', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the widths are set here')
  await page.setViewportSize({ width: 748, height: 390 })
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto(PRINTER)
  await ready(page)
  const name = page.locator('.app-header .suite__product')
  await expect(name).toHaveText('Print')
  await expect(name).toBeVisible()
  await expect(page.locator('.app-header .suite__mark')).toBeHidden()
  await page.evaluate(() => document.fonts.ready)
  expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  const stop = page.locator('[data-tid="header-stop"], [data-stop-menu]')
  await expect(stop).toBeVisible()
  expect(await stop.evaluate(el => {
    const r = el.getBoundingClientRect()
    return [4, r.width / 2, r.width - 4].every(x => el.contains(document.elementFromPoint(r.x + x, r.y + r.height / 2)))
  })).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})
