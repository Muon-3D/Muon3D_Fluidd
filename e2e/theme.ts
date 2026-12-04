/**
 * Sets the theme the way the app's own settings do, before the page loads (E05 SPEC 1.5). Control reads
 * `localStorage['muon3d.appearance']` (src/services/settings/appearance.ts), the same mechanism
 * e2e/control/theme-and-layout-6104-6106.spec.ts relies on, so a spec does not depend on any theme control.
 *
 *   await useAppearance(page, 'light')
 *   await page.goto('/')
 *
 * Init scripts run in the order they were added, so a later call wins on the next load of the same page.
 */
import type { Page } from '@playwright/test'

export type Theme = 'light' | 'dark'

export async function useAppearance (page: Page, theme: Theme) {
  await page.addInitScript((value: string) => {
    try { localStorage.setItem('muon3d.appearance', value) } catch { /* about:blank */ }
  }, JSON.stringify({ mode: theme }))
}
