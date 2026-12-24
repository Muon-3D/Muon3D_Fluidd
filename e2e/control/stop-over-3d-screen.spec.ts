/**
 * KAN-13573: the page keeps answering, the header STOP included, while the printer screen opens, stays open and closes
 * over the 3D printer. No model is asked for by hand, so the page chooses: on software graphics (CI) it must take the
 * simple one by itself.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

test.use({ webgl: true })

/** The page must answer within this, in every phase. */
const ANSWER_MS = 5000

/** Whether the header STOP's centre hits STOP and nothing above it is inert; fails if the page does not answer in time. */
async function stopInReach (page: Page): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`the page did not answer in ${ANSWER_MS} ms`)), ANSWER_MS)
  })
  try {
    return await Promise.race([page.getByTestId('estop').evaluate(el => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) && !el.closest('[inert]')
    }), late])
  } finally {
    clearTimeout(timer)
  }
}

/** The longest main-thread task since the last call, ms (0 where the browser cannot say). */
const longestTask = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __longest: number }
  const longest = w.__longest
  w.__longest = 0
  return Math.round(longest)
})

test('STOP stays in reach while the printer screen opens, is open and closes over the 3D printer', async ({ page, open, isMobile }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __longest: number }
    w.__longest = 0
    try {
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) w.__longest = Math.max(w.__longest, e.duration)
      }).observe({ type: 'longtask', buffered: true })
    } catch {}
  })
  await usePrinter(page, PRESETS.idleHomed())
  await page.route('**/panel/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body style="background:#111">screen</body>' }))
  await open('/')
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null
  })
  test.skip(renderer === null, 'no WebGL')
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer!)) await expect(stage).toHaveAttribute('data-model', 'simple')
  console.log(`[m1] ${renderer}: longest task while loading ${await longestTask(page)} ms`)

  const chip = page.getByTestId('m1-part-screen')
  if (isMobile) await chip.tap()
  else {
    await chip.focus()
    await chip.press('Enter')
  }
  const screen = page.getByTestId('m1-screen')
  // Opening: asked straight after the press.
  expect(await stopInReach(page)).toBe(true)
  await expect(screen).toHaveAttribute('data-phase', 'open')
  expect(await stopInReach(page)).toBe(true)
  console.log(`[m1] longest task while opening ${await longestTask(page)} ms`)

  await page.keyboard.press('Escape')
  // Closing.
  expect(await stopInReach(page)).toBe(true)
  await expect(screen).toHaveCount(0)
  expect(await stopInReach(page)).toBe(true)
  console.log(`[m1] longest task while closing ${await longestTask(page)} ms`)
})
