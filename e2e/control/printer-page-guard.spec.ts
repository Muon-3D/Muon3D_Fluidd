/**
 * E05-T01, the printer-page guard (E05 SPEC 17.1, D-12, R-089, R-035). The printer's own page (the Overview of the
 * mock printer, idle) must not move or gain a label while the Control home, menus and search are built around it.
 * The fixture holds, per project and theme, the 1 px-rounded boxes of the app bar, the rail (desktop), the tab bar
 * (phone), the content container and the first-level children of the page root, and the digit-free visible text lines
 * of the page root, rail and tab bar (not the app bar, whose cloud chrome changes under E05). It was recorded on
 * develop before any E05 change.
 *
 *   UPDATE_GEOMETRY=1 npx playwright test -c e2e/playwright.config.ts e2e/control/printer-page-guard.spec.ts --workers=1
 *
 * rewrites e2e/control/fixtures/printer-page-geometry.json (one worker: both projects write the one file). Only a
 * ticket allowed to change the printer page may do that; none is, besides E07's error card, which draws on failure only.
 * With no recorded part for a project and theme, the test fails and keeps what it saw as printer-page-observed-*.json in
 * its result folder and attachments (the fixture must be recorded where it is compared: Linux CI, not a laptop).
 * Not a screenshot test: no pixels are compared, so fonts and anti-aliasing cannot fail it.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import type { Page, TestInfo } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { useAppearance, type Theme } from '../theme'
import { usePrinter, PRESETS } from './printer'

const FIXTURE = new URL('./fixtures/printer-page-geometry.json', import.meta.url)
const FIXTURE_NAME = 'e2e/control/fixtures/printer-page-geometry.json'
const UPDATE = process.env.UPDATE_GEOMETRY === '1'
const THEMES: Theme[] = ['light', 'dark']
const TOLERANCE = 1

interface Box { x: number; y: number; width: number; height: number }
interface Snapshot { boxes: Record<string, Box | null>; text: Record<string, string[]> }
type Fixture = Record<string, Record<string, Partial<Snapshot>>>

// The regions: key, selector. Absent on this project (the rail on a phone, the tab bar on desktop) records null.
const REGIONS: Array<[string, string]> = [
  ['app-bar', '.app-header'],
  ['app-rail', '.app-rail'],
  ['tab-bar', '.app-tab-bar__tabs'],
  ['v-main-content', '.muon-main .muon-content'],
  ['page-root', '[data-tid="overview-page"]']
]
const PAGE_ROOT = '[data-tid="overview-page"]'

/** Boxes and digit-free text lines of the open page. */
async function measure (page: Page): Promise<Snapshot> {
  return await page.evaluate(({ regions, root }) => {
    const round = (r: DOMRect) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }
    const boxes: Record<string, ReturnType<typeof round> | null> = {}
    const text: Record<string, string[]> = {}
    const lines = (el: Element) => [...new Set(((el as HTMLElement).innerText || '').split('\n').map(l => l.trim().toLowerCase()).filter(l => l && !/\d/.test(l)))].sort()
    for (const [key, selector] of regions) {
      const el = document.querySelector(selector)
      boxes[key] = el && visible(el) ? round(el.getBoundingClientRect()) : null
      // Keep app-bar's box, but skip its text: cloud top-bar chrome changes under E05 (SPEC 1.1.3, section 2).
      if (el && visible(el) && (key === 'app-rail' || key === 'tab-bar')) text[key] = lines(el)
    }
    const pageRoot = document.querySelector(root)
    if (pageRoot) {
      text['page-root'] = lines(pageRoot)
      const seen: Record<string, number> = {}
      for (const child of Array.from(pageRoot.children)) {
        if (!visible(child)) continue
        const base = child.getAttribute('data-tid') || `${child.tagName.toLowerCase()}.${(child.className || '').toString().split(/\s+/)[0] || 'anon'}`
        seen[base] = (seen[base] ?? 0) + 1
        boxes[`page-root > ${base}${seen[base] > 1 ? `#${seen[base]}` : ''}`] = round(child.getBoundingClientRect())
      }
    }
    return { boxes, text }
  }, { regions: REGIONS, root: PAGE_ROOT })
}

/** Opens the idle printer page in a theme and measures it once it holds still (fonts loaded, nothing moving). */
async function capture (page: Page, theme: Theme): Promise<Snapshot> {
  await useAppearance(page, theme)
  await page.goto(`${PRINTER}/`)
  await ready(page)
  await expect(page.locator(PAGE_ROOT)).toBeVisible()
  await expect(page.locator('.v-application').first()).toHaveClass(new RegExp(`theme--${theme}`))
  await page.evaluate(() => document.fonts.ready)
  // The Overview draws its widgets as they scroll into view, so its height and text differ between two loads that
  // stopped at different places. Walk the whole page first, then measure from the top: every widget is drawn.
  await page.evaluate(async () => {
    const scroller = document.scrollingElement as HTMLElement
    for (let y = 0; y < scroller.scrollHeight; y += 300) {
      window.scrollTo(0, y)
      await new Promise(resolve => setTimeout(resolve, 60))
    }
    window.scrollTo(0, 0)
  })
  await page.waitForLoadState('networkidle')
  let previous = JSON.stringify(await measure(page))
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(250)
    const now = JSON.stringify(await measure(page))
    if (now === previous) break
    previous = now
  }
  return JSON.parse(previous)
}

function readFixture (): Fixture {
  try { return JSON.parse(readFileSync(FIXTURE, 'utf8')) as Fixture } catch { return {} }
}

/** Merges one project/theme part into the fixture file (UPDATE_GEOMETRY=1, one worker). */
function record (project: string, theme: Theme, part: Partial<Snapshot>) {
  const all = readFixture()
  all[project] ??= {}
  all[project][theme] = { ...all[project][theme], ...part }
  const sorted = Object.fromEntries(Object.keys(all).sort().map(p => [p, Object.fromEntries(Object.keys(all[p]).sort().map(t => [t, all[p][t]]))]))
  writeFileSync(FIXTURE, JSON.stringify(sorted, null, 2) + '\n')
}

/**
 * What the page looked like, kept with the test result (the CI artifact of a failed run) in the fixture's own shape, so a
 * missing or outdated fixture is regenerated from the run on the platform the fixture is compared on (Linux CI).
 */
async function keepObserved (testInfo: TestInfo, kind: 'boxes' | 'text', theme: Theme, part: Partial<Snapshot>) {
  const body = JSON.stringify({ [testInfo.project.name]: { [theme]: part } }, null, 2) + '\n'
  const name = `printer-page-observed-${kind}-${testInfo.project.name}-${theme}.json`
  writeFileSync(testInfo.outputPath(name), body)
  await testInfo.attach(name, { body, contentType: 'application/json' })
}

/** The recorded part, or null (after keeping what was seen) when the fixture has none for this project and theme. */
async function expected (testInfo: TestInfo, kind: 'boxes' | 'text', theme: Theme, seen: Partial<Snapshot>): Promise<Partial<Snapshot> | null> {
  const part = readFixture()[testInfo.project.name]?.[theme]
  if (part?.[kind]) return part
  await keepObserved(testInfo, kind, theme, seen)
  return null
}

test.beforeEach(async ({ page }) => {
  // Hold still at the idle status: the shared mock's ticks would move numbers (and so widths) under the guard.
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
})

/**
 * The only dimension not compared: the height of the regions that grow with the page's content (the scrolling column).
 * Measured on CI, two loads of the same idle page differ there by about 26 px (Overview widgets settle at different
 * heights), so comparing it would flake. Their x, y and width are compared, and every other region (app bar, rail, tab
 * bar, the page header) keeps all four numbers.
 */
const CONTENT_HEIGHT = new Set(['v-main-content', 'page-root', 'page-root > overview-grid'])

// One page per theme and test: a second load on the same page of this app is slow to settle on a CI runner.
for (const theme of THEMES) {
  test.describe(theme, () => {
    test('printer page geometry is unchanged', async ({ page }, testInfo) => {
      const project = testInfo.project.name
      const { boxes } = await capture(page, theme)
      if (UPDATE) { record(project, theme, { boxes }); return }
      const recorded = await expected(testInfo, 'boxes', theme, { boxes })
      expect(recorded, `${project}/${theme}: no recorded boxes in ${FIXTURE_NAME} (see the attached printer-page-observed-*.json)`).not.toBeNull()
      const want = recorded?.boxes ?? {}
      // The same regions, present or absent alike.
      expect(Object.keys(boxes).sort(), `${project}/${theme}: regions on the page`).toEqual(Object.keys(want).sort())
      const moved: string[] = []
      for (const [key, box] of Object.entries(boxes)) {
        const was = want[key]
        if (!box || !was) { if (box !== was) moved.push(`${key}: ${JSON.stringify(was)} -> ${JSON.stringify(box)}`); continue }
        for (const side of ['x', 'y', 'width', 'height'] as const) {
          if (side === 'height' && CONTENT_HEIGHT.has(key)) continue
          if (Math.abs(box[side] - was[side]) > TOLERANCE) moved.push(`${key}.${side}: ${was[side]} -> ${box[side]}`)
        }
      }
      if (moved.length) await keepObserved(testInfo, 'boxes', theme, { boxes })
      expect(moved, `${project}/${theme}: printer page regions moved by more than ${TOLERANCE} px`).toEqual([])
    })

    test('printer page text is unchanged', async ({ page }, testInfo) => {
      const project = testInfo.project.name
      const { text } = await capture(page, theme)
      if (UPDATE) { record(project, theme, { text }); return }
      const recorded = await expected(testInfo, 'text', theme, { text })
      expect(recorded, `${project}/${theme}: no recorded text in ${FIXTURE_NAME} (see the attached printer-page-observed-*.json)`).not.toBeNull()
      if (JSON.stringify(text) !== JSON.stringify(recorded?.text)) await keepObserved(testInfo, 'text', theme, { text })
      expect(text, `${project}/${theme}: visible text lines without digits`).toEqual(recorded?.text)
    })
  })
}
