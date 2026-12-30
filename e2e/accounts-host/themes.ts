import { expect, test, type Page } from '@playwright/test'
import { expectNoA11yViolations } from '../a11y'
import type { Scheme as ResolvedTheme, Mode as ThemeMode } from '../../src/services/suite/theme'

const THEMES = ['dark', 'light'] as const

export async function setTheme (page: Page, mode: ThemeMode) {
  await page.addInitScript(theme => localStorage.setItem('muon3d.theme', theme), mode)
}

export async function expectTheme (page: Page, theme: ResolvedTheme) {
  const body = page.locator('body')
  const html = page.locator('html')
  await expect(body).toHaveClass(/\bv-application\b/)
  await expect(body).toHaveClass(new RegExp(`\\btheme--${theme}\\b`))
  await expect(body).not.toHaveClass(new RegExp(`\\btheme--${theme === 'dark' ? 'light' : 'dark'}\\b`))
  await expect(html).toHaveAttribute('data-theme', theme)
  await expect(html).toHaveAttribute('data-m3d-style', 'glass')
  // Dark is Jack's page grey (I-857, stepped down in I-862), shared with Control.
  const backgrounds = theme === 'dark' ? ['#141414'] : ['#f2f2f7']
  await expect.poll(() => page.evaluate(() =>
    getComputedStyle(document.body).getPropertyValue('--m3d-bg').trim()
  )).toMatch(new RegExp(`^(?:${backgrounds.join('|')})$`))
}

/** Register the same page cases in both themes and audit each rendered page. */
export function forEachTheme (fn: (theme: ResolvedTheme) => void) {
  for (const theme of THEMES) {
    test.describe(theme, () => {
      test.beforeEach(async ({ page }) => {
        await setTheme(page, theme)
      })
      test.afterEach(async ({ page }, info) => {
        if (info.status === 'passed') {
          await expectTheme(page, theme)
          // Let finite animations and transitions (the 6.1 handoff fade) end first: axe measures
          // contrast on a half-faded page otherwise. Infinite ones (spinners) are left running.
          // The out-in screen transition starts its enter animation after the leave ends, so loop
          // until none remain (bounded at 3 s, then carry on).
          await page.evaluate(async () => {
            const finite = () => document.getAnimations()
              .filter(a => a.effect?.getComputedTiming().iterations !== Infinity)
            const deadline = performance.now() + 3000
            while (performance.now() < deadline) {
              const running = finite()
              if (running.length === 0) break
              await Promise.race([
                Promise.all(running.map(a => a.finished.catch(() => undefined))),
                new Promise(resolve => setTimeout(resolve, Math.max(0, deadline - performance.now())))
              ])
              await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)))
            }
          })
          await expectNoA11yViolations(page)
        }
      })
      fn(theme)
    })
  }
}
