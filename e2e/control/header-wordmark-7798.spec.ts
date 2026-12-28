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

async function look (page: Page, hosted: boolean) {
  return page.evaluate(hosted => {
    const probe = document.createElement('i')
    probe.style.color = hosted ? 'var(--mh-ink)' : 'var(--m3d-text)'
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
      wordmark: read(hosted ? '.suite__mark' : '[data-tid="header-wordmark"]'),
      product: read(hosted ? '.suite__product' : '[data-tid="header-product"]')
    }
  }, hosted)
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
        await expect(page.getByTestId(hosted ? 'suite-selector' : 'header-brand')).toBeVisible()
        // Dark is the default; the account menu's Theme pill makes it light.
        if (theme === 'light') await chooseTheme(page, 'light')
        await expect(page.locator('.v-application')).toHaveClass(new RegExp(`theme--${theme}`))
      })

      for (const glass of [true, false]) {
        test(`the wordmark uses the expected colour and size with no tracking (glass ${glass ? 'on' : 'off'})`, async ({ page, isMobile }) => {
          if (!glass) await page.evaluate(() => document.documentElement.removeAttribute('data-m3d-style'))
          else await expect(page.locator('html')).toHaveAttribute('data-m3d-style', 'glass')
          const { text, wordmark, product } = await look(page, hosted)
          if (isMobile) {
            // At 390 px, signed out, there is room for one half only: the product's name (KAN-13411).
            expect(wordmark.hidden).toBe(true)
            expect(product.size).toBe(hosted ? '13px' : '16px')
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
        const mid = await page.evaluate(hosted => {
          const centre = (el: Element | null) => { if (!el) return null; const b = el.getBoundingClientRect(); return b.top + b.height / 2 }
          const names = hosted ? '.suite__lockup' : '[data-tid="header-wordmark"], [data-tid="header-product"]'
          const text = [...document.querySelectorAll(names)].filter(el => getComputedStyle(el).display !== 'none')
          const tops = text.map(el => el.getBoundingClientRect().top)
          const bottoms = text.map(el => el.getBoundingClientRect().bottom)
          return {
            lockup: (Math.min(...tops) + Math.max(...bottoms)) / 2,
            bar: centre(document.querySelector('.app-header .v-toolbar__content')),
            search: centre(document.querySelector('[data-tid="command-bar-open"]'))
          }
        }, hosted)
        expect(Math.abs(mid.lockup - mid.bar!)).toBeLessThanOrEqual(2)
        expect(mid.search).not.toBeNull()
        expect(Math.abs(mid.lockup - mid.search!)).toBeLessThanOrEqual(2)
      })

      if (hosted) {
        test('MUON3D and Control use the suite lock-up', async ({ page, isMobile }) => {
          const { wordmark, product } = await look(page, true)
          await expect(page.getByTestId('suite-selector')).toHaveText(/MUON3D\s+Control/)
          await expect(page.getByTestId('header-brand')).toHaveCount(0)
          // On a phone (390 px, signed out) only one fits: CONTROL stands alone (KAN-13411).
          await expect(page.locator('.suite__product')).toBeVisible()
          await expect(page.locator('.suite__mark')).toBeVisible({ visible: !isMobile })
          expect(product.size).toBe(isMobile ? '13px' : '18px')
          if (!isMobile) {
            expect(product.size).toBe(wordmark.size)
            expect(product.family).toBe(wordmark.family)
            expect(product.height).toBe(wordmark.height)
            expect(Math.abs(product.bottom - wordmark.bottom)).toBeLessThanOrEqual(1)
          }
        })
      } else {
        test('MUON3D and Control share a baseline', async ({ page, isMobile }) => {
          const { wordmark, product } = await look(page, false)
          if (isMobile) {
            // No room for both beside the phone bar's icons: CONTROL stands alone there (KAN-13411).
            await expect(page.getByTestId('header-product')).toBeVisible()
            await expect(page.getByTestId('header-wordmark')).toBeHidden()
          } else {
            await expect(page.getByTestId('header-product')).toHaveText('Control')
            // KAN-9443: CONTROL is a little smaller than MUON3D, in the same face, on the same baseline; 16 px,
            // with its line between them (KAN-13411).
            expect(product.size).toBe('16px')
            await expect(page.locator('.app-header__brand-rule')).toBeVisible()
            expect(product.family).toBe(wordmark.family)
            expect(Math.abs(product.bottom - wordmark.bottom)).toBeLessThanOrEqual(1)
          }
        })
      }
    })
  }
}

test('the brand lock-up does not overflow the bar', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/')
  await ready(page)
  const fits = await page.evaluate(() => {
    const shown = ['header-product', 'header-wordmark'].map(tid => document.querySelector(`[data-tid="${tid}"]`) as HTMLElement).find(el => getComputedStyle(el).display !== 'none') as HTMLElement
    const brand = shown.getBoundingClientRect()
    const actions = (document.querySelector('.app-header__actions') as HTMLElement).getBoundingClientRect()
    return brand.right <= actions.left + 1 && document.documentElement.scrollWidth <= window.innerWidth
  })
  expect(fits).toBe(true)
})

/** KAN-7821: the brand link's name holds its visible text (WCAG 2.5.3), and it is the current page only on `/`. */
test('on All printers the brand link names MUON3D Control and is the current page', async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/')
  await ready(page)
  const brand = page.getByTestId('header-brand')
  await expect(brand).toHaveAttribute('aria-label', 'MUON3D Control, all printers')
  await expect(brand).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('banner').getByRole('link', { name: 'MUON3D Control, all printers', exact: true })).toBeVisible()
})

test('on a printer the header keeps the lock-up, the brand goes to All printers and is not the current page', async ({ page }, info) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto(PRINTER)
  await ready(page)
  const brand = page.getByTestId('header-brand')
  if (info.project.name === 'phone') {
    // On a phone the printer's own page puts the printer switch where the brand sits; nothing claims to be the current page.
    await expect(brand).toHaveCount(0)
    await expect(page.locator('.app-header [aria-current="page"]')).toHaveCount(0)
    return
  }
  await expect(brand).toBeVisible()
  await expect(brand).toHaveAttribute('aria-label', 'MUON3D Control, all printers')
  await expect(brand).toHaveAttribute('href', '/')
  await expect(brand).not.toHaveAttribute('aria-current', /.*/)
  await expect(page.getByTestId('header-wordmark')).toHaveText('MUON3D')
  await expect(page.getByTestId('header-product')).toHaveText('Control')
  await expect(page.locator('.app-header').getByText('Printers', { exact: true })).toHaveCount(0)
})
