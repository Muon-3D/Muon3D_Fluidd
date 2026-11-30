/* Local-only GPU render helper for W1 (not committed). */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const OUT = process.env.W1_OUT || 'C:/Users/jack/w1-shots'
test.use({ launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }, deviceScaleFactor: 2 })

async function ready (page: Page) {
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 90_000 })
  await expect(stage).toHaveAttribute('data-model', 'accurate', { timeout: 90_000 })
  await page.waitForTimeout(1500)
  return stage
}

/** Orbit by radians (theta to the left, phi up) with a mouse drag on empty stage near the top of the canvas. */
async function orbit (page: Page, dTheta: number, dPhi = 0) {
  const box = (await page.locator('.m1-live__canvas').boundingBox())!
  const x0 = box.x + 30
  const y0 = box.y + 30
  const dx = -dTheta / 0.0062
  const dy = -dPhi / 0.0056
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  const n = 20
  for (let i = 1; i <= n; i++) await page.mouse.move(x0 + dx * i / n, y0 + dy * i / n)
  await page.mouse.up()
  await page.mouse.move(box.x + 2, box.y + box.height - 2)
  await page.waitForTimeout(2500)
}

const DEFAULT_THETA = -0.366
const DEFAULT_PHI = 1.033

test('w1 hole sweep', async ({ page, open }, info) => {
  test.skip(info.project.name !== 'desktop')
  test.setTimeout(300_000)
  await usePrinter(page, { ...PRESETS.idleHomed(), 'filament_switch_sensor filament_sensor_toolhead': { enabled: true, filament_detected: true } })
  await open('/')
  const stage = await ready(page)
  const canvas = page.locator('.m1-live__canvas')
  await canvas.screenshot({ path: `${OUT}/loaded-threequarter.png` })
  await orbit(page, Number(process.env.W1_THETA || 0), 0.35)
  for (let i = 0; i < Number(process.env.W1_N || 8); i++) {
    await canvas.screenshot({ path: `${OUT}/sweep-${i}.png` })
    const knob = ((await stage.getAttribute('data-knob-at')) ?? '').split(',').map(Number)
    const hole = ((await stage.getAttribute('data-strand-hole')) ?? '').split(',').map(Number)
    const end = ((await stage.getAttribute('data-strand-end')) ?? '').split(',').map(Number)
    console.log('sweep', i, 'knob', knob, 'hole', hole, 'end', end)
    await orbit(page, Math.PI / 4)
  }
})
