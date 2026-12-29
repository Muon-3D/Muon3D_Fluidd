/**
 * KAN-13957: the live printer on the Overview, as a person meets it: a still picture of the same machine stands there at
 * once and the live one takes its place; after a stop or a lost connection it stays as it was last seen, instead of
 * vanishing; and if the browser takes the graphics away, it comes back as it was.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { canDraw, hasChip } from './graphics'
import { overlay, usePrinter, PRESETS } from './printer'
import { watchStageFrames } from './stage-frames'

test.use({ webgl: true })
test.slow()

const stage = (page: Page) => page.getByTestId('m1-live')
const still = (page: Page) => stage(page).locator('.stage-still__m1')
const live = (page: Page) => expect(stage(page)).toHaveAttribute('data-live', 'on', { timeout: 60_000 })

test('a still picture of the machine stands there until the live one is drawn', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed())
  let letGo = () => {}
  const held = new Promise<void>(resolve => { letGo = resolve })
  await page.route(/m1-look[^/]*\.bin/, async route => {
    await held
    await route.continue()
  })
  await open('/')
  test.skip(!await canDraw(page), 'no WebGL')
  await expect(still(page)).toBeVisible()
  await expect(still(page)).toHaveAttribute('src', /m1-stage-(dark|light)[^/]*\.webp/)
  expect(await still(page).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true)
  await expect(stage(page)).toHaveAttribute('data-live', 'off')
  // As large as the live one will be, whatever the stage's shape: as high as the stage, and its room reaches from side to side.
  const size = page.viewportSize()!
  for (const width of [size.width, ...size.width > 1000 ? [1024] : []]) {
    await page.setViewportSize({ width, height: size.height })
    await expect.poll(async () => {
      const [on, of] = [await still(page).boundingBox(), await stage(page).boundingBox()]
      return !!on && !!of && Math.abs(on.height - of.height) < 1 && on.x <= of.x + 0.5 && on.x + on.width >= of.x + of.width - 0.5
    }).toBe(true)
  }
  letGo()
  await live(page)
  await expect(still(page)).toHaveCSS('opacity', '0')
})

test('after an emergency stop in the middle of a print the machine stays as it was, and says so', async ({ page, open }) => {
  const printing = overlay(PRESETS.idleHomed({ position: [60, 120, 40] }), {
    print_stats: { state: 'printing', filename: 'cube.gcode', message: '', info: { total_layer: 100, current_layer: 40 } },
    virtual_sdcard: { is_active: true, progress: 0.4, file_path: '/gcodes/cube.gcode', file_position: 400, file_size: 1000 }
  })
  const printer = await usePrinter(page, printing)
  await open('/')
  test.skip(!await canDraw(page), 'no WebGL')
  await live(page)
  const around = page.getByTestId('overview-stage')
  await expect(around).toContainText('Live · layer 40 of 100')
  await expect(page.getByTestId('m1-old')).toHaveCount(0)
  await expect(stage(page)).toHaveAttribute('data-nozzle', /\d+,\d+/)
  await page.waitForTimeout(1500)
  const nozzle = await stage(page).getAttribute('data-nozzle')
  printer.report({ ...printing, webhooks: { state: 'shutdown', state_message: 'Emergency stop' } })
  await expect(stage(page)).toHaveAttribute('data-activity', 'stopped', { timeout: 20_000 })
  await live(page)
  expect(await stage(page).getAttribute('data-nozzle')).toBe(nozzle)
  await expect(page.getByTestId('m1-said')).not.toHaveText('')
  // It says that it is old, where "Live" stood, and nothing lies over that.
  await expect(page.getByTestId('m1-old')).toHaveText('Stopped · as last seen')
  await expect(around).not.toContainText('Live')
  expect(await page.getByTestId('m1-old').evaluate(el => {
    const r = el.getBoundingClientRect()
    return [0.1, 0.5, 0.9].every(k => document.elementsFromPoint(r.x + r.width * k, r.y + r.height / 2).find(e => !(e as HTMLElement).closest('.m1-parts')) === el)
  })).toBe(true)
})

test('without a graphics chip the fine picture stays while the printer heats up', async ({ page, open }) => {
  await page.addInitScript(() => localStorage.setItem('m1soft', '1'))
  await page.addInitScript(watchStageFrames)
  const idle = { ...PRESETS.idleHomed(), extruder: { temperature: 24, target: 0 }, heater_bed: { temperature: 23, target: 0 } }
  const printer = await usePrinter(page, idle)
  await open('/')
  test.skip(!await canDraw(page), 'no WebGL')
  await live(page)
  // data-how also says 'over' when shader warm-up finishes, before the first fine picture.
  const frames = () => page.evaluate(() => window.stageFrames)
  await expect.poll(async () => (await frames()).over, { timeout: 60_000 }).toBeGreaterThan(0)
  await expect(stage(page)).toHaveAttribute('data-heat', 'cold')
  const before = await frames()
  for (let i = 0; i < 24; i++) {
    printer.report({ ...idle, extruder: { temperature: 100 + i, target: 160 } })
    await page.waitForTimeout(250)
  }
  await expect(stage(page)).toHaveAttribute('data-heat', 'heating')
  const after = await frames()
  expect(after.over).toBeGreaterThan(before.over)
  expect(after.quickAfterOver).toBe(0)
  expect(printer.gcode).toEqual([])
})

test('the graphics taken away and given back: it is drawn again as it was, without anybody doing anything', async ({ page, open }) => {
  // Drawn by the page itself, as in Safari, so its graphics context is within reach here.
  await page.addInitScript(() => {
    localStorage.setItem('m1worker', '0')
    const w = window as unknown as { __gl: WebGL2RenderingContext | null }
    const get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, ...rest: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      const gl = get.call(this, type, ...rest)
      if (type === 'webgl2' && this.className === 'm1-live__canvas') w.__gl = gl as WebGL2RenderingContext
      return gl
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  test.skip(!await hasChip(page), 'without a graphics chip the page itself draws nothing: the still picture stays')
  await live(page)
  await page.waitForTimeout(3000)
  const before = await stage(page).screenshot()

  await page.evaluate(async () => {
    const lose = (window as unknown as { __gl: WebGL2RenderingContext }).__gl.getExtension('WEBGL_lose_context')!
    lose.loseContext()
    await new Promise(resolve => setTimeout(resolve, 300))
    lose.restoreContext()
  })
  await page.waitForTimeout(6000)
  await live(page)
  const after = await stage(page).screenshot()
  const apart = await page.evaluate(async shots => {
    const [a, b] = await Promise.all(shots.map(async s => {
      const image = new Image()
      image.src = `data:image/png;base64,${s}`
      await image.decode()
      const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!
      c.drawImage(image, 0, 0)
      return c.getImageData(0, 0, image.width, image.height).data
    }))
    return a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length / 255
  }, [before.toString('base64'), after.toString('base64')])
  expect(apart).toBeLessThan(0.01)

  // Taken away for good: the still picture shows, and a new view starts.
  await stage(page).evaluate(el => {
    const w = window as unknown as { __was: string[], __gl: WebGL2RenderingContext }
    w.__was = []
    new MutationObserver(() => w.__was.push((el as HTMLElement).dataset.live!)).observe(el, { attributeFilter: ['data-live'] })
    w.__gl.getExtension('WEBGL_lose_context')!.loseContext()
  })
  await expect.poll(() => page.evaluate(() => (window as unknown as { __was: string[] }).__was), { timeout: 30_000 }).toEqual(['off', 'on'])
  await live(page)
  expect(printer.gcode).toEqual([])
})

test('a shutdown while the studio picture stands cannot look live', async ({ page, open }, info) => {
  const idle = PRESETS.idleHomed()
  const printer = await usePrinter(page, idle, { ticks: false })
  await page.route(/m1-look[^/]*\.bin/, route => route.abort())
  await open('/')
  await expect(still(page)).toBeVisible()
  printer.report({ ...idle, webhooks: { state: 'shutdown', state_message: 'Emergency stop' } })
  await expect(page.getByTestId('m1-still-status')).toHaveText('Stopped · not live')
  await expect(stage(page)).toHaveAttribute('data-live', 'off')
  await expect(stage(page)).toHaveClass(/stage-still--pale/)
  await expect(page.getByTestId('overview-stage')).not.toContainText('Live')
  await info.attach('stopped-still', { body: await stage(page).screenshot(), contentType: 'image/png' })
})
