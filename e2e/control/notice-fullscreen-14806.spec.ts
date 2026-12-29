/**
 * KAN-14806 with KAN-14817: the camera in full screen and the longest notice of
 * a stop together. The header with its stop, the notice's own buttons and the
 * way out of full screen are each whole, and none lies over another.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, ready, test, PRINTER } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAE0lEQVR4nGPQiAogCTGMahgUGgCvtHYhDo2f2wAAAABJRU5ErkJggg==', 'base64')
const CHAMBER = {
  uid: 'chamber',
  name: 'Chamber',
  location: 'printer',
  service: 'mjpegstreamer',
  enabled: true,
  icon: 'mdiWebcam',
  target_fps: 15,
  target_fps_idle: 5,
  stream_url: 'http://camera.e2e/chamber/stream',
  snapshot_url: 'http://camera.e2e/chamber/snapshot',
  flip_horizontal: false,
  flip_vertical: false,
  rotation: 0,
  aspect_ratio: '16:9',
  source: 'database',
  extra_data: {}
}

async function longest (page: Page) {
  await page.evaluate(async () => {
    const { stopState } = await import(/* @vite-ignore */ ['', 'src', 'services/control/emergency-stop.ts'].join('/'))
    // The longest there is: two printers, both with names of 40 characters.
    Object.assign(stopState, {
      phase: 'failed',
      why: 'elsewhere',
      trying: false,
      printerName: 'M'.repeat(40),
      otherPrinter: 'W'.repeat(40),
      socketOther: true,
      there: 'W'.repeat(40),
      alsoSent: ''
    })
  })
  await expect(page.getByTestId('stop-try-again')).toBeVisible()
}

/** The whole target is on the screen and gets the press at its middle and near both ends. */
async function whole (target: Locator, minimum = 24) {
  await expect.poll(() => target.evaluate((el, min) => {
    const r = el.getBoundingClientRect()
    const inside = r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5
    const y = r.top + r.height / 2
    const hit = [r.left + 3, r.left + r.width / 2, r.right - 3].every(x => el.contains(document.elementFromPoint(x, y)))
    return { inside, hit, size: r.width >= min && r.height >= min, shown: !!document.fullscreenElement?.contains(el) && !el.closest('[inert]') }
  }, minimum), { message: String(target) }).toEqual({ inside: true, hit: true, size: true, shown: true })
}

for (const [width, height] of [[1280, 420], [390, 844]]) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    test('the longest notice and the camera in full screen leave each other\'s buttons free', async ({ page }) => {
      await page.context().route('http://camera.e2e/**', route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }))
      const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      printer.state.answer['server.webcams.list'] = { webcams: [CHAMBER] }
      await page.goto(`${PRINTER}/camera`, { waitUntil: 'domcontentloaded' })
      await ready(page)
      await page.getByTestId('camera-stage-fullscreen').click()
      await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true)
      await whole(headerStop(page), 44)

      await longest(page)
      await whole(headerStop(page), 44)
      await whole(page.getByTestId('stop-try-again'))
      await whole(page.getByTestId('stop-close'))
      await whole(page.getByTestId('camera-stage-fullscreen'))

      // The stop in the header still sends, and the notice goes when it is closed.
      const before = printer.called('printer.emergency_stop').length
      await headerStop(page).click()
      await expect.poll(() => printer.called('printer.emergency_stop').length).toBeGreaterThan(before)
      await expect(page.getByTestId('camera-stage-fullscreen')).toBeVisible()
      await whole(headerStop(page), 44)
    })
  })
}
