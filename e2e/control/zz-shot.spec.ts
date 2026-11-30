import { test } from '../fixtures'
import { overlay, usePrinter, PRESETS } from './printer'

const OUT = process.env.SHOT_DIR as string
const LOADED = { 'filament_switch_sensor filament_sensor_toolhead': { enabled: true, filament_detected: true } }
test.use({ launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }, viewport: { width: 1440, height: 1000 } })
test.skip(({ isMobile }) => isMobile)

test('shots', async ({ page, open }) => {
  test.setTimeout(280_000)
  await usePrinter(page, overlay(PRESETS.idleHomed(), LOADED))
  await open('/')
  const live = page.getByTestId('m1-live')
  await live.waitFor()
  await page.waitForTimeout(25000)
  await live.screenshot({ path: `${OUT}/1-default.png` })

  // The toolhead: top-down with its axes.
  await page.getByTestId('m1-part-toolhead').focus()
  await page.waitForTimeout(3500)
  await live.screenshot({ path: `${OUT}/2-toolhead-axes.png` })
  await page.keyboard.press('Escape')
  await page.getByTestId('m1-part-toolhead').blur()
  await page.waitForTimeout(2500)

  // Hover over the filament: sweep the stage for the spot where it lights (nothing lights on the old scene).
  const parts = page.getByTestId('m1-parts')
  const box0 = (await page.locator('.m1-live__canvas').boundingBox())!
  let at: { x: number, y: number } | null = null
  for (let y = box0.y + box0.height * 0.2; y < box0.y + box0.height * 0.95 && !at; y += 30) {
    for (let x = box0.x + box0.width * 0.2; x < box0.x + box0.width * 0.85 && !at; x += 30) {
      await page.mouse.move(x, y)
      await page.waitForTimeout(50)
      await page.mouse.move(x + 1, y)
      await page.waitForTimeout(70)
      if (await parts.getAttribute('data-hovered') === 'filament') at = { x: x + 1, y }
    }
  }
  if (at) {
    await page.waitForTimeout(1500)
    await live.screenshot({ path: `${OUT}/3-filament-hover.png` })
    await page.mouse.click(at.x, at.y)
    await page.waitForTimeout(2000)
    await live.screenshot({ path: `${OUT}/4-filament-selected.png` })
    await page.keyboard.press('Escape')
  } else {
    await page.mouse.move(box0.x + box0.width * 0.4, box0.y + box0.height * 0.3)
    await live.screenshot({ path: `${OUT}/3-filament-hover.png` })
  }
  await page.mouse.move(5, 5)

  // The back of the printer, where the strand goes in.
  const box = (await page.locator('.m1-live__canvas').boundingBox())!
  await page.mouse.move(box.x + 60, box.y + 60)
  await page.mouse.down(); await page.mouse.move(box.x + 60 + 260, box.y + 60 + 60, { steps: 12 }); await page.mouse.up()
  await page.waitForTimeout(2500)
  await live.screenshot({ path: `${OUT}/5-back.png` })
})
