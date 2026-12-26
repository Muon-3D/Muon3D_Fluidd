/**
 * KAN-13573: the page keeps answering, the header STOP included, while the printer screen opens, stays open and closes
 * over the 3D printer, and while that is not finished yet, whoever draws it: a graphics chip, or the processor (CI).
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'
import { pressStopOnTop, stopOnTop } from './stop-press'

test.use({ webgl: true })

/** The page must answer within this, in every phase. */
const ANSWER_MS = 1000
/** No single task while loading may be longer (ms). The 3D printer is drawn in a worker: what this measures is the rest of the page. */
const LOADING_MS = 1_000

/** What the page was asked, if it answers within ANSWER_MS; else the test fails. */
async function answered<T> (asked: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`the page did not answer in ${ANSWER_MS} ms`)), ANSWER_MS)
  })
  try {
    return await Promise.race([asked, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Whether a press on the header STOP's centre lands on it, with nothing around it shut off. */
const stopInReach = (page: Page) => answered(stopOnTop(page))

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
  const loading = await longestTask(page)
  console.log(`[m1] ${renderer}: longest task while loading ${loading} ms`)
  expect(loading).toBeLessThan(LOADING_MS)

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

test('while the 3D printer is not finished it is not shown and STOP sends; once it is, it shows', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  // Its model never comes until the test lets it.
  let letGo = () => {}
  const held = new Promise<void>(resolve => { letGo = resolve })
  let asked = 0
  await page.route(/m1-look[^/]*\.bin/, async route => {
    asked++
    await held
    await route.continue()
  })
  await open('/')
  test.skip(await page.evaluate(() => !document.createElement('canvas').getContext('webgl2')), 'no WebGL')
  await expect.poll(() => asked, { timeout: 60_000 }).toBeGreaterThan(0)
  await answered(pressStopOnTop(page))
  await expect.poll(() => printer.calls.some(c => c.method === 'printer.emergency_stop'), { timeout: ANSWER_MS }).toBe(true)
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'off')
  await expect(stage.locator('img')).toBeVisible()
  letGo()
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
})

test('whoever draws the 3D printer stands still for seconds: STOP sends at once', async ({ page, open, browserName }) => {
  test.skip(browserName === 'webkit', 'the page draws itself in Safari, there is nobody else')
  // The worker is kept busy, as by a graphics driver that takes its time.
  await page.addInitScript(() => {
    const Real = Worker
    window.Worker = class extends Real {
      constructor (url: string | URL, options?: WorkerOptions) {
        const at = String(url)
        const busy = `const w=self.postMessage.bind(self);self.postMessage=(m,...r)=>{if(m&&m.t==='drawn'){const e=performance.now()+4000;while(performance.now()<e);}w(m,...r)};const early=[];self.onmessage=e=>early.push(e);import(${JSON.stringify(new URL(at, location.href).href)}).then(()=>early.forEach(e=>self.onmessage(e)));`
        super(/look\.worker/.test(at) ? URL.createObjectURL(new Blob([busy], { type: 'text/javascript' })) : url, options)
        if (/look\.worker/.test(at)) (window as any).__slowed = true
      }
    }
  })
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  const stage = page.getByTestId('m1-live')
  test.skip(await page.evaluate(() => !document.createElement('canvas').getContext('webgl2')), 'no WebGL')
  await expect.poll(() => page.evaluate(() => (window as any).__slowed === true), { timeout: 60_000 }).toBe(true)
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  const before = Date.now()
  await answered(pressStopOnTop(page))
  await expect.poll(() => printer.calls.some(c => c.method === 'printer.emergency_stop'), { timeout: 1500 }).toBe(true)
  expect(Date.now() - before).toBeLessThan(2500)
})

test('while the browser is still building the 3D printer\'s shaders on the page itself, it is not shown and STOP sends', async ({ page, open }) => {
  // The browser is made to say "still linking" (COMPLETION_STATUS_KHR) until the test lets go.
  await page.addInitScript(() => {
    localStorage.setItem('m1worker', '0')
    const w = window as unknown as { __hold: boolean, __asked: number }
    w.__hold = true
    w.__asked = 0
    const real = WebGL2RenderingContext.prototype.getProgramParameter
    WebGL2RenderingContext.prototype.getProgramParameter = function (program: WebGLProgram, name: number) {
      if (name !== 0x91B1 || !w.__hold) return real.call(this, program, name)
      w.__asked++
      return false
    }
  })
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  const canLink = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2')?.getExtension('KHR_parallel_shader_compile'))
  test.skip(!canLink, 'this browser cannot say whether shaders are still linking')
  const stage = page.getByTestId('m1-live')
  const asked = await expect.poll(() => page.evaluate(() => (window as unknown as { __asked: number }).__asked), { timeout: 15_000 }).toBeGreaterThan(0).then(() => true, () => false)
  test.skip(!asked, 'the page draws nothing itself without a graphics chip: the still picture stays')
  const before = Date.now()
  await answered(pressStopOnTop(page))
  await expect.poll(() => printer.calls.some(c => c.method === 'printer.emergency_stop'), { timeout: ANSWER_MS, intervals: [10] }).toBe(true)
  console.log(`[m1] STOP sent ${Date.now() - before} ms after the press, while shaders were still linking`)
  await expect(stage).toHaveAttribute('data-live', 'off')
  await expect(stage.locator('.stage-still__m1')).toBeVisible()
  await page.evaluate(() => { (window as unknown as { __hold: boolean }).__hold = false })
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 30_000 })
})
