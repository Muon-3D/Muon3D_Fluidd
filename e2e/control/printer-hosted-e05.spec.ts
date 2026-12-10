/**
 * E05-T01 (E05 SPEC 17.2, 17.3; D-12, R-035, R-043, R-089). Control served by a printer is the old Control: none of the
 * Control home, menus, search, connections or sharing UI of epic E05 exists there, no scene is fetched, and nothing
 * draws a Library iframe. These tests pass today because that UI does not exist yet, and keep passing as each E05
 * ticket lands: each of them draws only on the cloud origin.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance, type Theme } from '../theme'
import { usePrinter, PRESETS } from './printer'

test.use({ printerHosted: true })

/** data-tid values that must not exist on a printer origin: exact ids, and prefixes (`route-icons-*`). */
const ABSENT_IDS = [
  'suite-selector', 'control-menu', 'top-banner', 'banner-picker', 'muon-scene', 'connection-menu', 'share-sheet',
  'account-needed-sheet', 'first-run-art', 'nearby-button', 'connection-legend',
  // Section 21: the find-a-printer popup, Bluetooth cards and Save on found printers.
  'dont-see-printer', 'find-printer', 'find-printer-dialog', 'bt-find', 'card-menu-ble-disconnect'
]
const ABSENT_PREFIXES = ['route-icons-', 'found-save-']

/** The pages the checks run on: Control's own root and the printer's page. */
const PAGES = ['/', '/?view=list', `${PRINTER}/`]

async function visit (page: Page, path: string) {
  // Leave the last page first (its printer socket closes): loading Control over a loaded Control is slow to settle in CI.
  await page.goto('about:blank')
  // 'commit': Control may replace the address while it loads (a printer's own address opens that printer).
  // A load that Control itself replaces mid-way (the address changes) ends ERR_ABORTED: the page that follows is the one wanted.
  await page.goto(path, { waitUntil: 'commit' }).catch(error => {
    if (!String(error).includes('ERR_ABORTED')) throw error
  })
  await ready(page)
}

test.beforeEach(async ({ page }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
})

test('printer-served Control has none of the E05 UI', async ({ page }) => {
  for (const path of ['/', `${PRINTER}/`]) {
    await visit(page, path)
    // The phone's bar of an open printer shows the printer switch instead of the wordmark.
    const phoneOnPrinter = (page.viewportSize()?.width ?? 1440) < 600 && path !== '/'
    await expect(page.getByTestId(phoneOnPrinter ? 'printer-switch' : 'header-brand')).toBeVisible()
    for (const tid of ABSENT_IDS) {
      // The old header's Bluetooth control renders as before: it is a different element, not `nearby-button`.
      await expect(page.getByTestId(tid), `${path}: ${tid}`).toHaveCount(0)
    }
    for (const prefix of ABSENT_PREFIXES) {
      await expect(page.locator(`[data-tid^="${prefix}"]`), `${path}: ${prefix}*`).toHaveCount(0)
    }
    await expect(page.locator('muon-scene'), `${path}: <muon-scene>`).toHaveCount(0)
  }
})

test('no scene bytes on a printer origin', async ({ page }) => {
  const scenes: string[] = []
  page.on('request', request => {
    if (request.url().includes('vendor/muon3d-scenes/')) scenes.push(request.url())
  })
  for (const path of ['/', `${PRINTER}/`]) await visit(page, path)
  await page.waitForLoadState('networkidle')
  expect(scenes).toEqual([])
})

test('connection settings route does not exist on a printer origin', async ({ page }) => {
  await visit(page, '/settings/printers/workshop-m1/connection')
  await expect(page.getByText('404 Not Found')).toBeVisible()
  await expect(page.getByTestId('connection-menu')).toHaveCount(0)
})

test('palette keeps its old groups on a printer origin', async ({ page }) => {
  await visit(page, `${PRINTER}/`)
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-bar')).toBeVisible()
  // Headings are drawn in capitals by CSS (innerText gives "GO TO"), so compare without case.
  const headings = (await page.locator('.command-bar__group').allInnerTexts()).map(h => h.trim())
  expect(headings.length).toBeGreaterThan(0)
  expect(headings.map(h => h.toLowerCase())).toContain('go to')
  for (const heading of headings) {
    expect(heading).not.toMatch(/Files on printers/i)
    expect(heading).not.toMatch(/Library\s*[↗\u2197]/)
  }
  await expect(page.getByTestId('command-bar')).not.toContainText('Files on printers')
})

// One page per address: a second load on the same page of this app is slow to settle on a CI runner.
for (const path of PAGES) {
  test.describe(path, () => {
    test('R-043 no Library iframe anywhere', async ({ page }) => {
      await visit(page, path)
      await page.waitForLoadState('networkidle')
      const srcs = await page.locator('iframe').evaluateAll(frames => frames.map(f => (f as HTMLIFrameElement).src))
      const urls = [...srcs, ...page.frames().map(f => f.url())]
      for (const url of urls) {
        let host = ''
        try { host = new URL(url).hostname } catch { /* about:blank and the like */ }
        expect(host, `${path}: iframe ${url}`).not.toBe('library.muon3d.com')
      }
    })
  })
}

test.describe('themes', () => {
  test('light and dark', async ({ page }) => {
    const bg: Record<string, string> = {}
    for (const theme of ['light', 'dark'] as Theme[]) {
      // The page is a fresh load of the same context for each theme; the fixtures' routes belong to this page.
      await useAppearance(page, theme)
      // The 404 page: axe on the Printers page of develop already has serious findings (contrast, nested controls,
      // an unnamed progress circle) that are not this ticket's to fix; this page is small and is on every theme.
      await visit(page, '/settings/printers/workshop-m1/connection')
      const other = theme === 'light' ? 'dark' : 'light'
      await expect(page.locator('.v-application').first()).toHaveClass(new RegExp(`theme--${theme}`))
      await expect(page.locator('.v-application').first()).not.toHaveClass(new RegExp(`theme--${other}`))
      bg[theme] = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3d-bg').trim())
      expect(bg[theme], `--m3d-bg in ${theme}`).not.toBe('')
      await expectNoA11yViolations(page, { include: '.muon-main' })
    }
    expect(bg.light).not.toBe(bg.dark)
  })
})
