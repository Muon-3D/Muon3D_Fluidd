/**
 * Jack, 7 Dec (KAN-9068): the four tiles under the printer view (Hotend, Bed,
 * Position, Print mode) are one width at every size. One row of four on a
 * computer (1100 and 1440 px); two by two on a tablet (900 px); full width
 * each on a phone (390 px). Nothing inside them spills out.
 * Each size's row is attached as a picture to the report (the PR's evidence).
 */
import type { Page, TestInfo } from '@playwright/test'
import { test, expect } from '../fixtures'
import { overlay, usePrinter, PRESETS } from './printer'

const ROW = ['hotend', 'bed', 'position', 'mode']
const KEY = 'muon.overview.layout.v3.anonymous.boxwood-367a'
const UNEVEN = {
  version: 2,
  savedAt: 1,
  hidden: [],
  tiles: [
    { id: 'stage', span: 7, rows: 2 },
    { id: 'job', span: 5, rows: 1 },
    { id: 'filament', span: 5, rows: 1 },
    { id: 'hotend', span: 2, rows: 1 },
    { id: 'bed', span: 2, rows: 1 },
    { id: 'position', span: 3, rows: 1 },
    { id: 'mode', span: 5, rows: 1 }
  ]
}
type Box = { x: number, y: number, width: number, height: number }

// This test sets each size itself, so it runs once, in the desktop project.
test.skip(({ isMobile }) => isMobile, 'sizes are set per case')

async function start (page: Page) {
  await usePrinter(page, overlay(PRESETS.idleHomed(), { fan_modes: { mode: 'normal', modes: ['quiet', 'normal', 'turbo'] } }), { ticks: false, database: true })
}

const boxes = (page: Page) => Promise.all(ROW.map(async id => (await page.locator(`[data-cell="${id}"]`).boundingBox()) as Box))

/** Geometric spill check: every visible descendant stays inside its cell's bounds and does not overflow its own box (±1 px). */
const spills = (page: Page) => page.evaluate(ids => {
  const bad: string[] = []
  for (const id of ids) {
    const cell = document.querySelector(`[data-cell="${id}"]`) as HTMLElement | null
    if (!cell) { bad.push(`${id}:missing`); continue }
    const cr = cell.getBoundingClientRect()
    const nodes = [cell, ...Array.from(cell.querySelectorAll('*'))]
    for (const el of nodes) {
      if (el.closest('.sr-only, .d-sr-only, .overview__sr')) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden') continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) continue
      if (cs.position === 'absolute' && r.width <= 1 && r.height <= 1 && cs.overflow === 'hidden') continue
      const label = (el.getAttribute('class') || el.tagName).trim().split(/\s+/)[0]
      if (r.left < cr.left - 1 || r.right > cr.right + 1 || r.top < cr.top - 1 || r.bottom > cr.bottom + 1) {
        bad.push(`${id}:${label}(rect)`)
        break
      }
      if (el instanceof HTMLElement && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) {
        bad.push(`${id}:${label}(scroll ${el.scrollWidth}>${el.clientWidth})`)
        break
      }
    }
  }
  return bad
}, ROW)

async function picture (page: Page, info: TestInfo, name: string, b: Box[]) {
  const scrollY = await page.evaluate(() => window.scrollY)
  const top = Math.max(0, Math.min(...b.map(r => r.y)) + scrollY - 8)
  const bottom = Math.max(...b.map(r => r.y + r.height)) + scrollY + 8
  const width = page.viewportSize()!.width
  await info.attach(`overview-row-${name}.png`, {
    body: await page.screenshot({ fullPage: true, clip: { x: 0, y: top, width, height: bottom - top } }),
    contentType: 'image/png'
  })
}

for (const [name, width, perRow] of [['desktop-1100', 1100, 4], ['desktop-1440', 1440, 4], ['tablet', 900, 2], ['phone', 390, 1]] as const) {
  test(`the four top-row tiles are one width on ${name} (${width} px), ${perRow} to a row`, async ({ page, open }, info) => {
    await page.setViewportSize({ width, height: 900 })
    await start(page)
    await open('/')
    for (const id of ROW) await expect(page.locator(`[data-cell="${id}"]`)).toBeVisible()
    await page.locator('[data-cell="hotend"]').evaluate(el => el.scrollIntoView({ block: 'start' }))
    const b = await boxes(page)
    const widths = b.map(r => r.width)
    expect(Math.max(...widths) - Math.min(...widths), `widths ${widths.join(', ')}`).toBeLessThanOrEqual(1)
    // Rows: the same top for tiles that share a row; a new row below for the rest.
    const tops = [...new Set(b.map(r => Math.round(r.y)))]
    expect(tops).toHaveLength(ROW.length / perRow)
    if (perRow === 2) {
      expect(Math.round(b[0].y)).toBe(Math.round(b[1].y))
      expect(Math.round(b[2].y)).toBe(Math.round(b[3].y))
      expect(b[2].y).toBeGreaterThan(b[0].y)
    } else if (perRow === 1) {
      for (let i = 1; i < b.length; i++) expect(b[i].y).toBeGreaterThan(b[i - 1].y)
    }
    expect(await spills(page)).toEqual([])
    await picture(page, info, name, b)
  })
}

test('a layout saved with the old uneven row (2/2/3/5) shows the four at one width', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await start(page)
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(UNEVEN)])
  await open('/')
  for (const id of ROW) await expect(page.locator(`[data-cell="${id}"]`)).toHaveAttribute('style', /--span: 3/)
})

test('a saved row someone resized (Print mode M = 6) is left alone', async ({ page, open }) => {
  const mine = { ...UNEVEN, tiles: UNEVEN.tiles.map(t => t.id === 'mode' ? { ...t, span: 6 } : t) }
  await page.setViewportSize({ width: 1440, height: 900 })
  await start(page)
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(mine)])
  await open('/')
  await expect(page.locator('[data-cell="mode"]')).toHaveAttribute('style', /--span: 6/)
  for (const id of ['hotend', 'bed', 'position']) await expect(page.locator(`[data-cell="${id}"]`)).toHaveAttribute('style', /--span: 3/)
})
