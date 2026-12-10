/**
 * KAN-9484 PR A: the header chrome of storyboard v3 frames 2.7 (signed in), 2.8 (signed out) and 2.9 (avatar menu).
 * On Control's own pages the bar is the lock-up, the search box, then Sign in plus the ⋯ menu (signed out) or the
 * avatar (signed in). No notices bell, no light/dark toggle (the theme lives in the menu), no Library link or
 * places nav (the Library is the menu's external link).
 * Screenshots for the PR: E2E_SUITE_SCREENSHOTS=1, light and dark.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { useAppearance, type Theme } from '../theme'
import { expectNoA11yViolations } from '../a11y'

test.use({ serviceWorkers: 'block' })

async function visit (page: Page) {
  await page.goto('/', { waitUntil: 'commit' })
  await ready(page)
  await expect(page.getByTestId('suite-selector')).toBeVisible()
}

/** What the bar must not show on Control's own pages, in any frame. */
async function expectNoOldChrome (page: Page) {
  const bar = page.locator('.app-header')
  await expect(page.getByTestId('notices-bell')).toHaveCount(0)
  await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
  for (const id of ['header-library', 'header-places', 'header-place-library', 'header-brand']) {
    await expect(page.getByTestId(id)).toHaveCount(0)
  }
  expect(await bar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}

async function shot (page: Page, info: { outputPath: (name: string) => string }, frame: string) {
  if (!process.env.E2E_SUITE_SCREENSHOTS) return
  for (const theme of ['light', 'dark'] as const satisfies readonly Theme[]) {
    await useAppearance(page, theme)
    await page.reload()
    await ready(page)
    await page.screenshot({ path: info.outputPath(`${theme}-${frame}.png`), animations: 'disabled' })
  }
}

test.describe('2.8 signed out', () => {
  test.use({ signedIn: false })

  test('the bar is search, a filled Sign in and the ⋯ menu: no bell, no toggle, no Library link', async ({ page, isMobile }, info) => {
    await visit(page)
    await expectNoOldChrome(page)
    await expect(page.getByTestId('command-bar-open')).toHaveAccessibleName('Search printers, files and actions')
    if (!isMobile) await expect(page.locator('.app-header__cmd-text')).toHaveText('Search printers, files and actions')
    const signIn = page.getByTestId('topbar-sign-in')
    await expect(signIn).toBeVisible()
    // Filled: a solid accent background, not the outlined pill.
    const fill = await signIn.evaluate(el => getComputedStyle(el).backgroundColor)
    expect(fill).not.toBe('rgba(0, 0, 0, 0)')
    await expect(page.getByTestId('account')).toHaveCount(0)
    await expect(page.getByTestId('topbar-more')).toBeVisible()
    await shot(page, info, '2.8-header')
  })

  for (const theme of ['light', 'dark'] as const satisfies readonly Theme[]) {
    test(`the filled Sign in meets WCAG AA contrast, resting and hovered (${theme})`, async ({ page }) => {
      await useAppearance(page, theme)
      await visit(page)
      const signIn = page.getByTestId('topbar-sign-in')
      await expect(signIn).toBeVisible()
      await expectNoA11yViolations(page, { include: '[data-tid="topbar-sign-in"]' })
      await signIn.hover()
      await expectNoA11yViolations(page, { include: '[data-tid="topbar-sign-in"]' })
    })
  }

  test('the ⋯ button opens a menu and closes on Escape', async ({ page }) => {
    await visit(page)
    await page.getByTestId('topbar-more').click()
    await expect(page.getByTestId('signed-out-menu')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('signed-out-menu')).toBeHidden()
  })

  test('Sign in still opens the sign-in dialog', async ({ page }) => {
    await visit(page)
    await page.getByTestId('topbar-sign-in').click()
    await expect(page.getByRole('dialog')).toBeVisible()
  })
})

test.describe('2.7 and 2.9 signed in', () => {
  test.use({ signedIn: true })

  test('the bar is search and the avatar: no bell, no toggle, no ⋯, no Sign in', async ({ page }, info) => {
    await visit(page)
    await expectNoOldChrome(page)
    await expect(page.getByTestId('account')).toBeVisible()
    await expect(page.getByTestId('topbar-sign-in')).toHaveCount(0)
    await expect(page.getByTestId('topbar-more')).toHaveCount(0)
    await expect(page.getByTestId('command-bar-open')).toHaveAccessibleName('Search printers, files and actions')
    await shot(page, info, '2.9-header')
  })

  test('the avatar opens the account menu', async ({ page }) => {
    await visit(page)
    await page.getByTestId('account').click()
    await expect(page.getByRole('menu', { name: 'Account' })).toBeVisible()
  })
})

test.describe("CONTROL is exactly MUON3D's size (Jack, 9 Dec)", () => {
  test.use({ signedIn: true })

  for (const width of [1280, 400]) {
    test(`at ${width} px the two words have the same font size and the same box height`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await visit(page)
      const mark = page.locator('.suite__mark')
      const product = page.locator('.suite__product')
      await expect(product).toBeVisible()
      const read = (el: import('@playwright/test').Locator) => el.evaluate(node => {
        const box = node.getBoundingClientRect()
        const style = getComputedStyle(node)
        return { height: box.height, size: style.fontSize, family: style.fontFamily, caps: style.textTransform }
      })
      const [m, p] = [await read(mark), await read(product)]
      expect(p.size).toBe(m.size)
      expect(p.family).toBe(m.family)
      expect(p.caps).toBe('uppercase')
      expect(Math.abs(p.height - m.height)).toBeLessThanOrEqual(0.5)
    })
  }

  test('below 380 px CONTROL is hidden', async ({ page }) => {
    await page.setViewportSize({ width: 379, height: 844 })
    await visit(page)
    await expect(page.locator('.suite__product')).toBeHidden()
  })
})

test.describe('the banner behind the top bar (frames 2.8 and 2.9)', () => {
  test.use({ signedIn: true })

  test('is the top of the page: it scrolls away with it, and the bar keeps its own copy', async ({ page }) => {
    await visit(page)
    await page.evaluate(() => { document.body.style.minHeight = '3000px' })
    const tops = () => page.evaluate(() => ({
      page: document.querySelector('[data-tid="app-banner"]')!.getBoundingClientRect().top,
      bar: document.querySelector('[data-tid="app-banner-bar"]')!.getBoundingClientRect().top
    }))
    expect(await tops()).toEqual({ page: 0, bar: 0 })
    await page.evaluate(() => window.scrollTo(0, 300))
    await expect.poll(async () => (await tops()).page).toBeLessThan(-250)
    expect((await tops()).bar).toBe(0)
  })

  test('is on All printers, the Library and a printer page, behind the bar and not in the way', async ({ page, open }) => {
    for (const path of ['/', '/library', 'settings'] as const) {
      if (path === '/') await visit(page)
      else if (path === 'settings') await open('/settings')
      else { await page.goto(path); await ready(page) }
      const banner = page.getByTestId('app-banner')
      // The page banner is only on the printers home; every page's bar keeps its own copy.
      await expect(page.getByTestId('app-banner-bar')).toHaveCount(1)
      await expect(banner).toHaveCount(path === '/' ? 1 : 0)
      if (path === '/') {
        await expect(banner.locator('.app-banner__art')).toBeAttached()
        expect(await banner.locator('.app-banner__art').evaluate(el => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage)).toContain('banner-contour')
        const probe = await banner.evaluate(el => {
          const box = el.getBoundingClientRect()
          const style = getComputedStyle(el)
          return { top: box.top, width: box.width, vw: document.documentElement.clientWidth, events: style.pointerEvents, hidden: el.getAttribute('aria-hidden') }
        })
        expect(probe.top).toBe(0)
        expect(probe.width).toBe(probe.vw)
        expect(probe.events).toBe('none')
        expect(probe.hidden).toBe('true')
      }
      // Only the printers home lets the banner show through the content area; every other page keeps the opaque page colour.
      const main = await page.locator('.muon-main').evaluate(el => ({
        own: getComputedStyle(el).backgroundColor,
        page: getComputedStyle(el.closest('.muon-shell')!).backgroundColor
      }))
      if (path === '/') expect(main.own).toBe('rgba(0, 0, 0, 0)')
      else expect(main.own).toBe(main.page)
      // And it is covered, not just painted over: with the page's own content hidden and the banner made hit-testable, the
      // top element at a point under the banner's art is the banner on the home, and the content area (not the banner) elsewhere.
      const hit = await page.evaluate(() => {
        const art = document.querySelector<HTMLElement>('[data-tid="app-banner"]')
        const content = [...document.querySelectorAll<HTMLElement>('.muon-main *')]
        if (art) art.style.pointerEvents = 'auto'
        document.querySelectorAll<HTMLElement>('.muon-main > *, .muon-main .muon-content').forEach(el => { el.style.visibility = 'hidden' })
        const el = document.elementFromPoint(document.documentElement.clientWidth / 2, 140)
        const out = { inBanner: !!el?.closest('[data-tid="app-banner"]'), inMain: !!el?.closest('.muon-main'), n: content.length }
        if (art) art.style.pointerEvents = ''
        return out
      })
      if (path === '/') expect(hit.inBanner).toBe(true)
      else expect({ inBanner: hit.inBanner, inMain: hit.inMain }).toEqual({ inBanner: false, inMain: true })
      // The bar and the page stay usable over it.
      await expect(page.locator('.app-header')).toBeVisible()
      if (path !== 'settings') await expect(page.getByTestId('command-bar-open')).toBeVisible()
    }
  })
})
