/**
 * KAN-9263: the header icons fit with the notices bell always present,
 * even when signed out with no configured printer. The phone bar uses tighter gaps.
 */
import { test, expect, ready } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const cases = [
  { name: 'printer-served, signed out', printerHosted: true, signedIn: false, configuredPrinter: true },
  { name: 'printer-served, signed in', printerHosted: true, signedIn: true, configuredPrinter: true },
  { name: 'hosted with a printer, signed out', printerHosted: false, signedIn: false, configuredPrinter: true },
  { name: 'hosted with a printer, signed in', printerHosted: false, signedIn: true, configuredPrinter: true },
  { name: 'hosted, signed out, no printer', printerHosted: false, signedIn: false, configuredPrinter: false }
]

for (const c of cases) {
  test.describe(c.name, () => {
    test.use({ printerHosted: c.printerHosted, signedIn: c.signedIn, configuredPrinter: c.configuredPrinter, serviceWorkers: 'block' })

    test('the bar has no theme switch (it is in the account menu), and its icons fit', async ({ page, isMobile }) => {
      if (c.printerHosted) await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      await page.goto('/')
      await ready(page)
      // The theme lives in the account menu (KAN-9888): nothing for it in the bar.
      await expect(page.getByTestId('theme-toggle')).toHaveCount(0)
      if (!c.configuredPrinter) await expect(page.getByTestId('printers-welcome')).toBeVisible()
      const bell = page.getByTestId('notices-bell')
      await expect(bell).toHaveCount(1)
      await expect(bell).toBeVisible()
      const bar = await page.evaluate(() => {
        const actions = document.querySelector('.app-header__actions') as HTMLElement
        const signIn = actions.querySelector('.muon-account__sign-in')
        return {
          signInMargin: signIn ? getComputedStyle(signIn).marginLeft : null,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })
      const why = JSON.stringify(bar)
      expect(bar.overflow, why).toBeLessThanOrEqual(0)
      if (!isMobile && !c.signedIn) expect(bar.signInMargin, why).toBe('4px')
    })
  })
}

test.describe('the longer search text at 1200 px', () => {
  test.use({ signedIn: true, serviceWorkers: 'block' })

  test('is not cut off', async ({ page, isMobile }, info) => {
    test.skip(isMobile, 'desktop width')
    await page.setViewportSize({ width: 1200, height: 800 })
    await page.goto('/')
    await ready(page)
    const text = page.locator('.app-header__cmd-text')
    await expect(text).toHaveText('Search printers, files and actions')
    const cut = await text.evaluate(el => el.scrollWidth - el.clientWidth)
    expect(cut).toBeLessThanOrEqual(0)
    if (process.env.E2E_SUITE_SCREENSHOTS) {
      await page.screenshot({ path: info.outputPath('search-1200.png'), clip: { x: 0, y: 0, width: 1200, height: 80 }, animations: 'disabled' })
    }
  })
})
