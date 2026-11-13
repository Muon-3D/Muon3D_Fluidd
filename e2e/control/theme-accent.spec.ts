/**
 * The one light accent (D-112): #1e7f79 on every product, with white on it.
 * A pale swatch is darkened until it holds 4.5:1 on white. Dark keeps #80d6d1.
 * The settings database is useDatabase's, so nothing reaches the shared mock.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, useDatabase, PRESETS } from './printer'

const appTheme = (page: Page) => page.locator('.v-application').first()
const look = (page: Page) => page.getByTestId('theme-settings')
const mode = (page: Page) => page.getByTestId('setting-theme-mode')

async function setUp (page: Page) {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await useDatabase(page, printer)
}

/** --m3d-accent as the browser computes it, as "rgb(r, g, b)" (a probe element resolves any colour syntax). */
const accent = (page: Page) => page.evaluate(() => {
  const app = document.querySelector('.v-application') as HTMLElement
  const probe = document.createElement('span')
  probe.style.color = 'var(--m3d-accent)'
  app.appendChild(probe)
  const rgb = getComputedStyle(probe).color
  probe.remove()
  return rgb
})

/** A primary button's own colours, from the page. */
const primaryButton = (page: Page) => page.evaluate(() => {
  const app = document.querySelector('.v-application') as HTMLElement
  const btn = document.createElement('button')
  btn.className = 'v-btn primary'
  btn.textContent = 'x'
  app.appendChild(btn)
  const cs = getComputedStyle(btn)
  const out = { background: cs.backgroundColor, text: cs.color }
  btn.remove()
  return out
})

const contrastOnWhite = (page: Page, rgb: string) => page.evaluate(rgb => {
  const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  return 1.05 / (lum + 0.05)
}, rgb)

// Whatever happens, leave the theme as the rest of the suite expects it.
test.afterEach(async ({ page }) => {
  try {
    await mode(page).getByRole('radio', { name: 'Dark' }).click({ timeout: 2000 })
    await look(page).getByRole('radio', { name: 'Teal' }).click({ timeout: 2000 })
  } catch { /* the page is gone, or never got as far as Settings */ }
})

test('in Light with the default colour, the accent is #1e7f79 and the text on it is white', async ({ page, open }) => {
  await setUp(page)
  await open('/settings#general')
  await expect(look(page).getByRole('radio', { name: 'Teal' })).toHaveAttribute('aria-checked', 'true')
  await mode(page).getByRole('radio', { name: 'Light' }).click()
  await expect(appTheme(page)).toHaveClass(/theme--light/)

  await expect.poll(() => accent(page)).toBe('rgb(30, 127, 121)')
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--m3d-on-accent'))).toBe('#ffffff')
  const button = await primaryButton(page)
  expect(button.background).toBe('rgb(30, 127, 121)')
  expect(button.text).toBe('rgb(255, 255, 255)')
})

test('in Light, small accent text is the darker #19706b, which holds 4.5:1 on the page ground too', async ({ page, open }) => {
  await setUp(page)
  await open('/settings#general')
  await mode(page).getByRole('radio', { name: 'Light' }).click()
  await expect(appTheme(page)).toHaveClass(/theme--light/)
  const text = () => page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--m3d-accent-text)'
    document.querySelector('.v-application')!.appendChild(probe)
    const rgb = getComputedStyle(probe).color
    probe.remove()
    return rgb
  })
  await expect.poll(text).toBe('rgb(25, 112, 107)')
  // A real rule, not only the token: the glass style's switcher heading icon takes it.
  const link = await page.evaluate(() => {
    const heading = document.createElement('div')
    heading.className = 'muon-switcher__heading'
    const icon = document.createElement('i')
    icon.className = 'v-icon'
    heading.appendChild(icon)
    document.querySelector('.v-application')!.appendChild(heading)
    const rgb = getComputedStyle(icon).color
    heading.remove()
    return rgb
  })
  expect(link).toBe('rgb(25, 112, 107)')
})

test('after picking a pale swatch in Light, the accent still has 4.5:1 on white', async ({ page, open }) => {
  await setUp(page)
  await open('/settings#general')
  await mode(page).getByRole('radio', { name: 'Light' }).click()
  await expect(appTheme(page)).toHaveClass(/theme--light/)
  await look(page).getByRole('radio', { name: 'Orange' }).click()
  await expect(look(page).getByRole('radio', { name: 'Orange' })).toHaveAttribute('aria-checked', 'true')

  await expect.poll(() => accent(page)).not.toBe('rgb(30, 127, 121)')
  expect(await contrastOnWhite(page, await accent(page))).toBeGreaterThanOrEqual(4.5)
})

test('in Dark the accent is #80d6d1', async ({ page, open }) => {
  await setUp(page)
  await open('/settings#general')
  await mode(page).getByRole('radio', { name: 'Dark' }).click()
  await expect(appTheme(page)).toHaveClass(/theme--dark/)
  await expect.poll(() => accent(page)).toBe('rgb(128, 214, 209)')
})
