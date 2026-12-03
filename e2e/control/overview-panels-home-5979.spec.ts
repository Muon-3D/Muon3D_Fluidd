/**
 * KAN-5979 / KAN-5980 (Jack, 24 Nov): the four Overview panels (Hotend, Bed, Position,
 * Print mode) are the same width; Position and Trackpad each have one Home all; the
 * trackpad's head follows the printer's live position.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { overlay, usePrinter, PRESETS } from './printer'

const PANELS = ['hotend', 'bed', 'position', 'mode']
const FAN_MODES = { mode: 'normal', modes: ['quiet', 'normal', 'turbo'] }

const start = (page: Page, position: [number, number, number] = [100, 100, 10]) =>
  usePrinter(page, overlay(PRESETS.idleHomed({ position }), { fan_modes: FAN_MODES }))

const box = async (page: Page, id: string) => (await page.locator(`[data-cell="${id}"]`).boundingBox())!
const trackpad = (page: Page) => page.locator('[data-tile="trackpad"]')

test.describe('the four Overview panels are equal', () => {
  test('desktop: the same width, within 1 px, in one row', async ({ page, open }) => {
    await start(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await open('/')
    for (const id of PANELS) await expect(page.locator(`[data-cell="${id}"]`)).toBeVisible()
    const boxes = await Promise.all(PANELS.map(id => box(page, id)))
    for (const b of boxes) expect(Math.abs(b.width - boxes[0].width)).toBeLessThanOrEqual(1)
    // Negative control: they really are side by side, not stacked.
    expect(new Set(boxes.map(b => Math.round(b.y))).size).toBe(1)
  })

  for (const width of [360, 320]) {
    test(`${width} px: they stack or wrap inside the screen, with no sideways scroll`, async ({ page, open }) => {
      await start(page)
      await page.setViewportSize({ width, height: 800 })
      await open('/')
      for (const id of PANELS) await expect(page.locator(`[data-cell="${id}"]`)).toBeVisible()
      const boxes = await Promise.all(PANELS.map(id => box(page, id)))
      for (const b of boxes) {
        expect(Math.abs(b.width - boxes[0].width)).toBeLessThanOrEqual(1)
        expect(b.x).toBeGreaterThanOrEqual(0)
        expect(b.x + b.width).toBeLessThanOrEqual(width + 1)
      }
      // Once the page has settled (the 3D view and the tiles load in after the first paint).
      await expect(page.locator('[data-cell="trackpad"]')).toBeAttached({ timeout: 45_000 })
      await expect(page.getByTestId('graph-range')).toBeVisible()
      // On failure the value names the widest culprits (right edge past the screen), so the report says what overflows.
      await expect.poll(() => page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement
        const over = scrollWidth - clientWidth
        if (over <= 0) return 'none'
        const wide = [...document.querySelectorAll('body *')]
          .map(el => ({ el, r: el.getBoundingClientRect() }))
          .filter(x => x.r.width > 0 && x.r.right > clientWidth + 0.5)
          .sort((a, b) => b.r.right - a.r.right)
          .slice(0, 6)
          .map(x => `${x.el.tagName.toLowerCase()}.${String(x.el.className).slice(0, 40)}[${x.el.getAttribute('data-tid') ?? x.el.getAttribute('data-cell') ?? ''}] right=${Math.round(x.r.right)} w=${Math.round(x.r.width)}`)
        return `${over}px: ${wide.join(' | ')}`
      }), { timeout: 20_000 }).toBe('none')
    })
  }
})

for (const width of [1440, 360, 320]) {
  test.describe(`Home at ${width} px`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize({ width, height: 900 }) })

    test('Position and Trackpad each have one Home all and one Home XY, and send their G28 commands', async ({ page, open }) => {
      const printer = await start(page)
      await open('/')
      await expect(trackpad(page).getByTestId('move-homes')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Home all', exact: true })).toHaveCount(2)
      await expect(page.getByRole('button', { name: 'Home XY', exact: true })).toHaveCount(2)
      await expect(page.locator('[data-tile="macros"] [data-macro="home"]')).toHaveCount(0)
      // Home all sits above the pad.
      const homes = (await trackpad(page).getByTestId('move-homes').boundingBox())!
      const pad = (await trackpad(page).getByTestId('move-trackpad').boundingBox())!
      expect(homes.y + homes.height).toBeLessThan(pad.y)
      const commands = []
      for (const tile of [page.locator('[data-tile="position"]'), trackpad(page)]) {
        for (const [name, label, command] of [['Home all', '', 'G28'], ['Home XY', 'XY', 'G28 X Y']]) {
          const home = tile.getByRole('button', { name, exact: true })
          await expect(home).toHaveCount(1)
          await expect(home).toHaveText(label)
          await expect(home.locator('svg')).toHaveCount(1)
          await home.click()
          commands.push(command)
          await expect.poll(() => printer.gcode).toEqual(commands)
        }
      }
    })

    test('both Home XY controls show why they are disabled when Klipper reports home_xy not ready', async ({ page, open }) => {
      const printer = await usePrinter(page, overlay(PRESETS.idleHomed(), { m1_machine: { ready: { home_xy: false }, missing: { home_xy: ['toolhead_disconnected'] } } }))
      await open('/')
      for (const tile of [page.locator('[data-tile="position"]'), trackpad(page)]) {
        await expect(tile.getByRole('button', { name: 'Home XY', exact: true })).toBeDisabled()
        await expect(tile.getByTestId('home-xy-reason')).toHaveText('Connect the toolhead first')
      }
      expect(printer.gcode).toEqual([])
    })
  })
}

test.describe('the trackpad head follows the live position', () => {
  for (const width of [1440, 360, 320]) {
    test(`at ${width} px the head moves when the printer reports a new toolhead position`, async ({ page, open }) => {
      const printer = await start(page, [60, 60, 10])
      await page.setViewportSize({ width, height: 900 })
      await open('/')
      const head = trackpad(page).getByTestId('trackpad-head')
      await expect(trackpad(page)).toBeAttached({ timeout: 45_000 })
      await trackpad(page).scrollIntoViewIfNeeded()
      await expect(head).toBeVisible({ timeout: 30_000 })
      const at = async () => (await head.boundingBox())!
      const before = await at()
      // Without a drag or a click: the printer moved the head by itself.
      printer.report({
        toolhead: { homed_axes: 'xyz', position: [200, 180, 10, 0] },
        gcode_move: { position: [200, 180, 10, 0], gcode_position: [200, 180, 10, 0] },
        motion_report: { live_position: [200, 180, 10, 0], live_velocity: 0 }
      })
      await expect.poll(async () => { const b = await at(); return b.x - before.x }, { timeout: 8000 }).toBeGreaterThan(5)
      const after = await at()
      // The bed is drawn with Y up: a larger Y is higher on the pad.
      expect(Math.abs(after.y - before.y)).toBeGreaterThan(5)
      // And back.
      printer.report({
        toolhead: { homed_axes: 'xyz', position: [60, 60, 10, 0] },
        gcode_move: { position: [60, 60, 10, 0], gcode_position: [60, 60, 10, 0] },
        motion_report: { live_position: [60, 60, 10, 0], live_velocity: 0 }
      })
      await expect.poll(async () => Math.abs((await at()).x - before.x), { timeout: 8000 }).toBeLessThan(2)
    })
  }
})
