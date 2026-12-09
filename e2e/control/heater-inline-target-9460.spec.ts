/**
 * KAN-9460 (Jack, 9 Dec 2026): the hotend and bed tiles are one section, current -> [target box];
 * red while heating, blue while cooling (outside a 2 °C deadband), a press on the tile focuses the target.
 */
import { test, expect } from '../fixtures'
import type { Page } from '@playwright/test'
import { usePrinter, PRESETS } from './printer'

test.beforeEach(async ({ page }) => {
  if (process.platform !== 'win32') await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
})

const tileOf = (page: Page, kind: 'hotend' | 'bed') => page.locator(`[data-tile="${kind}"]`)

for (const [kind, key] of [['hotend', 'extruder'], ['bed', 'heater_bed']] as const) {
  test(`${kind}: red while heating, blue while cooling, plain at target and when off`, async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await open('/')
    const root = page.locator(`.ht:has([data-tile="${kind}"]), [data-tile="${kind}"].ht`).first()
    await expect(root).toBeVisible()
    const report = (temperature: number, target: number) => printer.report({ [key]: { temperature, target } })
    report(30, 0)
    await expect(root).not.toHaveClass(/ht--(heating|cooling)/)
    report(100, 200)
    await expect(root).toHaveClass(/ht--heating/)
    report(199, 200)
    await expect(root).not.toHaveClass(/ht--(heating|cooling)/)
    report(250, 200)
    await expect(root).toHaveClass(/ht--cooling/)
    report(200, 200)
    await expect(root).not.toHaveClass(/ht--(heating|cooling)/)
  })

  test(`${kind}: the target box sits in the tile, a press on the tile focuses it, and Enter sends the target`, async ({ page, open }) => {
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await open('/')
    const tile = tileOf(page, kind)
    const box = tile.getByRole('textbox', { name: new RegExp(`${kind === 'bed' ? 'Bed' : 'Hotend'} target`) }).first()
    await expect(box).toBeVisible()
    const value = await tile.getByTestId('heater-value').boundingBox()
    const target = await box.boundingBox()
    expect(target!.x).toBeGreaterThan(value!.x)
    await tile.getByTestId('heater-body').click({ position: { x: 4, y: 4 } })
    if (!await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await expect(box).toBeFocused()
    await box.fill(kind === 'bed' ? '70' : '230')
    await box.press('Enter')
    await expect.poll(() => printer.gcode.join('|')).toContain(`SET_HEATER_TEMPERATURE HEATER=${key} TARGET=${kind === 'bed' ? 70 : 230}`)
  })
}

test('the heating arrow is static under prefers-reduced-motion', async ({ page, open }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/')
  printer.report({ extruder: { temperature: 100, target: 200 } })
  const arrow = page.locator('[data-tile="hotend"]').getByTestId('heater-arrow')
  await expect(arrow).toBeVisible()
  await expect.poll(() => arrow.evaluate(el => getComputedStyle(el).animationName)).toBe('none')
})

test('the heater tiles do not overflow at 320 px', async ({ page, open }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/')
  for (const kind of ['hotend', 'bed'] as const) {
    const over = await tileOf(page, kind).evaluate(el => {
      const tile = el.getBoundingClientRect()
      return Array.from(el.querySelectorAll<HTMLElement>('.ht__row, .ht__row > *, .ht__body')).filter(n => {
        const r = n.getBoundingClientRect()
        return r.width > 0 && (r.right > tile.right + 1 || n.scrollWidth > n.clientWidth + 1)
      }).map(n => n.className)
    })
    expect(over, kind).toEqual([])
  }
})
