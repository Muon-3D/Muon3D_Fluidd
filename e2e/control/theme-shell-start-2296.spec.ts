/**
 * KAN-2296: a browser whose saved theme is light drew the app shell dark until the printer's UI settings arrived,
 * then flipped to light. The shell now starts in the remembered theme (localStorage muon3d.theme) and holds it
 * while the printer's settings (Moonraker's `fluidd` database namespace) are held back.
 */
import type { Page } from '@playwright/test'
import { test, expect, PRINTER } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

async function holdSettings (page: Page) {
  let release = () => {}
  const until = new Promise<void>(resolve => { release = resolve })
  let asked = 0
  await page.route(/\/server\/database\/item\?namespace=fluidd(?:&|$)/, async route => {
    asked++
    await until
    await route.continue().catch(() => {})
  })
  return { release, asked: () => asked }
}

for (const theme of ['light', 'dark'] as const) {
  test(`the shell starts ${theme} and stays ${theme} while the printer's settings are held back`, async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed())
    await page.addInitScript(t => { try { localStorage.setItem('muon3d.theme', t) } catch {} }, theme)
    const held = await holdSettings(page)
    await page.goto(`${PRINTER}/`)
    const shell = page.locator('.v-application').first()
    await expect(shell).toBeVisible({ timeout: 60_000 })
    await expect.poll(held.asked).toBeGreaterThan(0)
    await expect(shell).toHaveClass(theme === 'light' ? /theme--light/ : /theme--dark/)
    await page.waitForTimeout(1000)
    await expect(shell).toHaveClass(theme === 'light' ? /theme--light/ : /theme--dark/)
    await expect(shell).not.toHaveClass(theme === 'light' ? /theme--dark/ : /theme--light/)
    held.release()
  })
}
