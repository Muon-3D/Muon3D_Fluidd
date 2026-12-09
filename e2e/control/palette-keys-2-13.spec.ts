import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

// KAN-9484 (Storyboard v3, frame 2.13): the palette's keys and look. Desktop and phone projects both run it.
test.use({ serviceWorkers: 'block' })

async function openPalette (page: Page, isMobile: boolean) {
  await page.goto('/', { waitUntil: 'commit' })
  await ready(page)
  if (isMobile) await page.getByTestId('command-bar-open').first().click()
  else await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-bar')).toBeVisible()
  await expect(page.locator('.command-bar input')).toBeFocused()
}

const active = (page: Page) => page.locator('.command-bar input').getAttribute('aria-activedescendant')

test('typing "clip" groups results, with the Library searching what was typed', async ({ page, isMobile }, info) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page, isMobile)
  await page.locator('.command-bar input').fill('clip')
  const library = page.getByTestId('command-library')
  await expect(library).toContainText('Search the Library for \u201cclip\u201d')
  await expect(library).toContainText('library.muon3d.com')
  await expect(page.locator('.command-bar__row--on')).toHaveCount(1)
  await page.screenshot({ path: info.outputPath(`palette-2-13-clip-${info.project.name}.png`) })
  await info.attach(`palette-2-13-clip-${info.project.name}`, { path: info.outputPath(`palette-2-13-clip-${info.project.name}.png`), contentType: 'image/png' })
})

test('arrow keys move the highlight, wrap, and aria-activedescendant follows', async ({ page, isMobile }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page, isMobile)
  const input = page.locator('.command-bar input')
  const rows = page.locator('.command-bar__row')
  const n = await rows.count()
  expect(n).toBeGreaterThan(2)
  const first = await active(page)
  await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true')
  expect(await rows.nth(0).getAttribute('id')).toBe(first)
  await input.press('ArrowDown')
  await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true')
  expect(await rows.nth(1).getAttribute('id')).toBe(await active(page))
  await input.press('ArrowUp')
  await input.press('ArrowUp')
  await expect(rows.nth(n - 1)).toHaveAttribute('aria-selected', 'true')
  await input.press('ArrowDown')
  await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true')
  await expect(input).toBeFocused()
})

test('Enter opens the highlighted result and closes the palette', async ({ page, isMobile }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page, isMobile)
  await page.locator('.command-bar input').fill('theme: light')
  await expect(page.getByTestId('command-theme-light')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('command-bar')).toBeHidden()
})

test('Escape closes it', async ({ page, isMobile }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page, isMobile)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('command-bar')).toBeHidden()
})

test('Ctrl Enter on the Library result opens it in a new tab, here stays put', async ({ page, context, isMobile }) => {
  await context.route('https://library.muon3d.com/**', route => route.fulfill({ contentType: 'text/html', body: '' }))
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page, isMobile)
  const here = page.url()
  await page.locator('.command-bar input').fill('clip')
  await page.getByTestId('command-library').hover()
  await expect(page.getByTestId('command-library')).toHaveAttribute('aria-selected', 'true')
  const popup = page.waitForEvent('popup')
  await page.keyboard.press('Control+Enter')
  await expect(await popup).toHaveURL(/^https:\/\/library\.muon3d\.com\/search\?q=clip$/)
  await expect(page).toHaveURL(here)
})

test('the footer shows the keys and the Try hint (desktop only)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has no keyboard footer')
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page, isMobile)
  const foot = page.locator('.command-bar__foot')
  await expect(foot).toContainText('move')
  await expect(foot).toContainText('open')
  await expect(foot).toContainText('new tab')
  await expect(foot).toContainText('Try \u201cpause\u201d, \u201cadd\u201d or \u201ctheme: dark\u201d')
})

// The palette is modal (KAN-9484): keys stay inside it, Escape closes it, and focus goes back to where it came from.
test('Tab and Shift+Tab stay inside the palette', async ({ page, isMobile }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await openPalette(page, isMobile)
  const inside = () => page.evaluate(() => !!document.activeElement?.closest('[data-tid="command-bar"]'))
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    expect(await inside()).toBe(true)
  }
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Shift+Tab')
    expect(await inside()).toBe(true)
  }
})

test('on close, focus goes back to the control that opened it', async ({ page, isMobile }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/', { waitUntil: 'commit' })
  await ready(page)
  const opener = page.getByTestId('command-bar-open').first()
  await opener.focus()
  if (isMobile) await opener.click()
  else await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-bar')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('command-bar')).toBeHidden()
  // Vuetify's dialog hands focus back to what had it when it opened.
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-tid'))).toBe('command-bar-open')
})
