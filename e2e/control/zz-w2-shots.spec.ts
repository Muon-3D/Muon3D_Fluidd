// Scratch: screenshots for W2 (not committed).
import type { Page } from '@playwright/test'
import { test } from '../fixtures'
import { overlay, usePrinter, PRESETS } from './printer'

const OUT = 'C:/Users/jack/AppData/Local/Temp/claude/0710b08bbdc4572e/a07cec74-a96c-420e-a6d5-41e200244ddf/scratchpad/shots'

async function noGl (page: Page) {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as any
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/i.test(type) ? null : getContext.call(this, type, ...rest)
    } as any
  })
}

test('built shots', async ({ page, open, isMobile }) => {
  test.setTimeout(300_000)
  const name = isMobile ? 'phone' : 'desktop'
  await noGl(page)
  const printer = await usePrinter(page, PRESETS.idleHomed({ position: [100, 100, 10] }))
  await open('/control')
  await page.getByTestId('control-move').scrollIntoViewIfNeeded()
  await page.waitForTimeout(800)
  await page.getByTestId('control-move').screenshot({ path: `${OUT}/built-control-move-${name}.png` })
  await open('/')
  const tp = page.locator('[data-cell="trackpad"]')
  await tp.scrollIntoViewIfNeeded()
  await page.waitForTimeout(800)
  await tp.screenshot({ path: `${OUT}/built-trackpad-${name}.png` })
  await page.locator('[data-cell="jog"]').scrollIntoViewIfNeeded()
  await page.locator('[data-cell="jog"]').screenshot({ path: `${OUT}/built-jog-${name}.png` })
  // The motion block as a whole.
  const t = (await tp.boundingBox())!
  const m = (await page.locator('[data-cell="macros"]').boundingBox())!
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${OUT}/built-full-${name}.png`, fullPage: true })
  console.log('BLOCK', JSON.stringify(await page.evaluate(() => ['trackpad', 'macros'].map(id => { const r = document.querySelector(`[data-cell="${id}"]`)!.getBoundingClientRect(); return [r.x, r.y + window.scrollY, r.right, r.bottom + window.scrollY] }))))
  // OV-28: a drag, then the head moving (idle_timeout Printing, no print), and a second drag queued.
  const pad = tp.getByTestId('move-trackpad')
  const b = (await pad.boundingBox())!
  await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.8); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.25, b.y + b.height * 0.75, { steps: 4 }); await page.mouse.up()
  await page.waitForTimeout(300)
  printer.report(overlay(PRESETS.idleHomed({ position: [100, 100, 10] }), { idle_timeout: { state: 'Printing' } }))
  await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.8); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.75, b.y + b.height * 0.7, { steps: 4 }); await page.mouse.up()
  await page.waitForTimeout(500)
  await tp.screenshot({ path: `${OUT}/built-midmove-${name}.png` })
  await open('/control')
  await page.getByTestId('control-move').scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)
  await page.getByTestId('control-move').screenshot({ path: `${OUT}/built-control-busy-${name}.png` })
})
