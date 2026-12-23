/**
 * KAN-12792: the camera in full screen keeps the page's one E-STOP, and the print check can be used on a small phone
 * turned sideways.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAE0lEQVR4nGPQiAogCTGMahgUGgCvtHYhDo2f2wAAAABJRU5ErkJggg==', 'base64')

async function camera (page: Page) {
  await page.context().route('http://camera.e2e/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }))
  const printer = await usePrinter(page, PRESETS.idleHomed())
  printer.state.answer['server.webcams.list'] = {
    webcams: [{ uid: 'c', name: 'Chamber', location: 'printer', service: 'mjpegstreamer', enabled: true, icon: 'mdiWebcam', target_fps: 15, target_fps_idle: 5, stream_url: 'http://camera.e2e/c/stream', snapshot_url: 'http://camera.e2e/c/snapshot', flip_horizontal: false, flip_vertical: false, rotation: 0, aspect_ratio: '16:9', source: 'database', extra_data: {} }]
  }
  printer.state.answers['printer.emergency_stop'] = 'ok'
  return printer
}

test('in full screen there is the one E-STOP, on top, and one press sends it', async ({ page, open }) => {
  const printer = await camera(page)
  await open('/camera')
  await page.getByTestId('camera-stage-fullscreen').click()
  const stage = page.getByTestId('camera-stage')
  // The picture fills the screen below the bar.
  await expect.poll(async () => {
    const box = (await stage.boundingBox())!
    return box.width >= page.viewportSize()!.width - 1 && box.y + box.height >= page.viewportSize()!.height - 1
  }).toBe(true)
  const stop = page.getByRole('button', { name: /^(Emergency stop|E-?STOP)/i })
  await expect(stop).toHaveCount(1)
  const whole = await stop.evaluate(el => {
    const r = el.getBoundingClientRect()
    const full = document.fullscreenElement
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) && (!full || full.contains(el))
  })
  expect(whole).toBe(true)
  // Nothing lies over the picture's own buttons, such as the tabs.
  expect(await page.getByTestId('camera-stage-fullscreen').evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })).toBe(true)
  await stop.click()
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await expect(page.getByTestId('stop-notice')).toContainText('Stopped')
  await expect(page.locator('.v-dialog--active')).toHaveCount(0)
  await page.getByTestId('camera-stage-fullscreen').click()
  await expect.poll(async () => (await stage.boundingBox())!.y).toBeGreaterThan(70)
})

test('the print check has room to tick at 568x270, with its buttons in view', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.setViewportSize({ width: 568, height: 270 })
  await open('/wifi')
  await page.evaluate(() => {
    const app = (document.querySelector('.v-application') as any).__vue__
    app.$confirm('', { persistent: true, buttonTrueText: 'Start print', width: 620, preprint: { printer: 'Boxwood', file: 'cube.gcode', wants: 'PLA', loaded: null } })
  })
  const body = page.locator('.m3-confirm-preprint-frame .m3-dlg__body')
  await expect.poll(async () => (await body.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(96)
  for (const box of await body.getByRole('checkbox').all()) {
    await box.scrollIntoViewIfNeeded()
    await expect(box).toBeInViewport({ ratio: 1 })
  }
  for (const button of [page.getByTestId('confirm-cancel'), page.getByTestId('confirm-ok'), page.getByTestId('estop')]) {
    await expect(button).toBeInViewport({ ratio: 0.99 })
  }
})
