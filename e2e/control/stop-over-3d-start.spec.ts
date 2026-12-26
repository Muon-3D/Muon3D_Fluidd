/**
 * KAN-13935: while the 3D view starts, a press on the header STOP is heard at once, on a sixth of the speed. The presses
 * are caught before they reach the button and timed; only the last one is let through, to the mock.
 *
 * With a graphics chip only, so it is skipped on runners without one.
 */
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'
import { pressStopOnTop, stopBox } from './stop-press'

test.use({
  webgl: true,
  channel: 'chromium',
  launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] }
})

/** A press must be heard within this (ms): about 100 is aimed at. */
const HEARD_MS = 250
const SLOW_DOWN = 6

test('a press on the header STOP is heard at every moment of the 3D view\'s start', async ({ page, open }) => {
  test.setTimeout(180_000)
  await page.addInitScript(() => {
    const w = window as unknown as { __through: boolean }
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      addEventListener(type, e => {
        if (!w.__through) { e.stopImmediatePropagation(); e.preventDefault() }
      }, { capture: true })
    }
  })
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'none'
  })
  test.skip(/none|swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer), 'no graphics chip')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW_DOWN })
  await page.reload()
  const box = await stopBox(page)
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2, button: 'left' as const, clickCount: 1 }
  const marked = (name: string) => page.evaluate(name => performance.getEntriesByName(name)[0]?.startTime ?? null, name)
  await expect.poll(() => marked('m1:create'), { timeout: 90_000, intervals: [20] }).not.toBeNull()

  // Press after press until the view shows, and a moment more.
  const heard: number[] = []
  const end = Date.now() + 90_000
  let shownAt = 0
  let beforeThePicture = 0
  while (Date.now() < end && !(shownAt && Date.now() - shownAt > 3000)) {
    const sent = Date.now()
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at })
    heard.push(Date.now() - sent)
    if (!shownAt) {
      // Still no picture once this press was answered: it fell before the first one.
      if (await marked('m1:first-frame') === null) beforeThePicture++
      else shownAt = Date.now()
    }
    // Without a pause until the picture is there: as many presses as fit.
    if (shownAt) await page.waitForTimeout(20)
  }
  expect(shownAt, 'the view never showed').toBeGreaterThan(0)
  expect(beforeThePicture, 'presses before the first picture').toBeGreaterThan(5)
  console.log(`[m1] ${heard.length} presses (${beforeThePicture} before the first picture) while the view started; the latest heard after ${Math.max(...heard)} ms`)
  expect(Math.max(...heard)).toBeLessThan(HEARD_MS)

  await page.evaluate(() => { (window as unknown as { __through: boolean }).__through = true })
  await pressStopOnTop(page)
  await expect.poll(() => printer.calls.some(c => c.method === 'printer.emergency_stop')).toBe(true)
})
