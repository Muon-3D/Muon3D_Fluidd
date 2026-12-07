/**
 * Jack, 7 Dec (KAN-9068): the four tiles under the printer view (Hotend, Bed,
 * Position, Print mode) are one width at every size. One row of four on a
 * computer; two by two on a tablet and a phone. Nothing inside them spills out.
 * Each size's row is attached as a picture to the report (the PR's evidence).
 */
import type { Page, TestInfo } from '@playwright/test'
import { test, expect } from '../fixtures'
import { overlay, usePrinter, PRESETS } from './printer'

const ROW = ['hotend', 'bed', 'position', 'mode']
type Box = { x: number, y: number, width: number, height: number }

// This test sets each size itself, so it runs once, in the desktop project.
test.skip(({ isMobile }) => isMobile, 'sizes are set per case')

async function start (page: Page) {
  await usePrinter(page, overlay(PRESETS.idleHomed(), { fan_modes: { mode: 'normal', modes: ['quiet', 'normal', 'turbo'] } }), { ticks: false, database: true })
}

const boxes = (page: Page) => Promise.all(ROW.map(async id => (await page.locator(`[data-cell="${id}"]`).boundingBox()) as Box))

/** Content wider than its tile (a clipped label, a scroll bar) in any of the four. */
const spills = (page: Page) => page.evaluate(ids => ids.filter(id => {
  const cell = document.querySelector(`[data-cell="${id}"]`) as HTMLElement | null
  if (!cell) return true
  return [cell, ...Array.from(cell.querySelectorAll<HTMLElement>('*'))].some(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible')
}), ROW)

async function picture (page: Page, info: TestInfo, name: string, b: Box[]) {
  const top = Math.min(...b.map(r => r.y)) - 8
  const bottom = Math.max(...b.map(r => r.y + r.height)) + 8
  const width = page.viewportSize()!.width
  await info.attach(`overview-row-${name}.png`, { body: await page.screenshot({ clip: { x: 0, y: Math.max(0, top), width, height: bottom - Math.max(0, top) } }), contentType: 'image/png' })
}

for (const [name, width, perRow] of [['desktop', 1440, 4], ['tablet', 900, 2], ['phone', 390, 2]] as const) {
  test(`the four top-row tiles are one width on a ${name} (${width} px), ${perRow} to a row`, async ({ page, open }, info) => {
    await page.setViewportSize({ width, height: 900 })
    await start(page)
    await open('/')
    for (const id of ROW) await expect(page.locator(`[data-cell="${id}"]`)).toBeVisible()
    await page.locator('[data-cell="hotend"]').scrollIntoViewIfNeeded()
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
    }
    expect(await spills(page)).toEqual([])
    await picture(page, info, name, b)
  })
}

test('a layout saved with the old uneven row shows the four at one width; a resized row is left alone', async ({ page, open }) => {
  const KEY = 'muon.overview.layout.v3.anonymous.boxwood-367a'
  const uneven = { version: 2, savedAt: 1, hidden: [], tiles: [{ id: 'stage', span: 7, rows: 2 }, { id: 'job', span: 5, rows: 1 }, { id: 'filament', span: 5, rows: 1 }, { id: 'hotend', span: 2, rows: 1 }, { id: 'bed', span: 2, rows: 1 }, { id: 'position', span: 3, rows: 1 }, { id: 'mode', span: 5, rows: 1 }] }
  await page.setViewportSize({ width: 1440, height: 900 })
  await start(page)
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(uneven)])
  await open('/')
  for (const id of ROW) await expect(page.locator(`[data-cell="${id}"]`)).toHaveAttribute('style', /--span: 3/)

  // Negative control: someone made Print mode wider on purpose; that stays.
  const mine = { ...uneven, tiles: uneven.tiles.map(t => t.id === 'mode' ? { ...t, span: 4 } : t) }
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(mine)])
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(mine)])
  await page.reload()
  await expect(page.locator('[data-cell="mode"]')).toHaveAttribute('style', /--span: 4/)
  await expect(page.locator('[data-cell="hotend"]')).toHaveAttribute('style', /--span: 2/)
})
