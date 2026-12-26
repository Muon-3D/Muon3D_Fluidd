/**
 * KAN-13957: at any moment while the 3D view starts, a press on the header STOP is sent to the printer at once, on a
 * computer without a graphics chip as well (CI's own: the browser draws in software there), and where the page itself draws
 * the view, as in Safari and every browser of an iPhone, instead of a worker. Each press has a start of the view to itself
 * and is timed from the finger to the printer's side of the line.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { overlay, usePrinter, PRESETS, type PrinterHandle } from './printer'
import { stopBox, stopOnTop } from './stop-press'

test.use({ webgl: true })

/** From the press to the command at the printer (ms). */
const SENT_MS = 500
/** How long after the view began a press falls (ms): its worker, its shaders one by one, the first picture, the fine one. */
const MOMENTS = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3300, 4500, 6000]
/** Or right as a piece of work begins on the page itself: the first shader, one in the middle, the first picture, and the next. */
const PIECES = ['shader 1', 'shader 9', 'link 1', 'draw 1', 'draw 8', 'draw 25']

/** Who draws, as a person's browser would have it; the last is no browser's own, but could be one day's. */
const WAYS: Array<{ name: string, set: Record<string, string>, presses: Array<number | string> }> = [
  { name: 'as this browser draws it', set: {}, presses: MOMENTS },
  { name: 'the page itself draws', set: { m1worker: '0' }, presses: [0, 250, 700, 1500, 3000, ...PIECES] },
  { name: 'the page itself, without a graphics chip', set: { m1worker: '0', m1soft: '1' }, presses: [0, 250, 700, 1500, 3000, ...PIECES] }
]

/**
 * Tells the test, from the middle of the page's own work, when the view begins, when it first shows, and each piece of work
 * with the graphics on the page's own thread. Nothing is asked of the page before a press: the question would wait until a
 * page that stands still goes on, and the press would fall after it.
 */
async function listen (page: Page) {
  let hear: (what: string) => void = () => {}
  await page.exposeFunction('__m1', (what: string) => hear(what))
  await page.addInitScript(() => {
    const tell = (what: string) => (window as any).__m1(what)
    const mark = performance.mark.bind(performance)
    performance.mark = ((name: string, options?: PerformanceMarkOptions) => {
      if (name.startsWith('m1:')) tell(name)
      return mark(name, options)
    }) as typeof performance.mark
    const count: Record<string, number> = { shader: 0, link: 0, draw: 0 }
    const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>
    for (const [name, what] of [['compileShader', 'shader'], ['linkProgram', 'link'], ['drawElements', 'draw'], ['drawArrays', 'draw']] as const) {
      const real = gl[name]
      gl[name] = function (this: WebGL2RenderingContext, ...a: unknown[]) {
        const n = ++count[what]
        if (n < 40 && (this.canvas as HTMLCanvasElement).className === 'm1-live__canvas') tell(`${what} ${n}`)
        return real.apply(this, a)
      }
    }
    // The longest the page stood still since the view began: a message to itself that came late.
    const line = new MessageChannel()
    const page = window as unknown as { __still: number, __again: () => void }
    let last = performance.now()
    page.__still = 0
    line.port1.onmessage = () => {
      const now = performance.now()
      if (performance.getEntriesByName('m1:create').length) page.__still = Math.max(page.__still, now - last)
      last = now
      setTimeout(() => line.port2.postMessage(0), 1)
    }
    line.port2.postMessage(0)
    page.__again = () => { count.shader = count.link = count.draw = 0 }
  })
  return { on: (f: (what: string) => void) => { hear = f } }
}

/** The page is at rest: none of its own files is still on its way. A reload in the middle of a load is a test of the browser's. */
function atRest (page: Page) {
  const now = { open: 0, since: Date.now() }
  const step = (by: number) => (request: { url: () => string }) => {
    // Its search for printers nearby goes on by itself, and asks elsewhere.
    if (new URL(request.url()).host !== new URL(page.url()).host) return
    now.open += by
    now.since = Date.now()
  }
  page.on('request', step(1))
  page.on('requestfinished', step(-1))
  page.on('requestfailed', step(-1))
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) now.open = 0 })
  return async () => {
    const from = Date.now()
    while (Date.now() - from < 20_000 && (now.open > 0 || Date.now() - now.since < 250)) await new Promise(resolve => setTimeout(resolve, 50))
  }
}

/** Where the stop is, looked up once: it stands in the same place at every start. */
async function stopAt (page: Page) {
  await expect.poll(() => stopOnTop(page)).toBe(true)
  const box = await stopBox(page)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Presses there, whatever the page is doing, and says how long it was until the printer had the command. */
async function press (page: Page, printer: PrinterHandle, at: { x: number, y: number }, isMobile: boolean, when: string): Promise<number> {
  const stops = () => printer.calls.filter(c => c.method === 'printer.emergency_stop').length
  const had = stops()
  const pressed = Date.now()
  const done = isMobile ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y)
  while (stops() === had && Date.now() - pressed < 10_000) await new Promise(resolve => setTimeout(resolve, 5))
  const ms = Date.now() - pressed
  expect(stops(), `a press ${when} was never sent`).toBeGreaterThan(had)
  await done
  return ms
}

const within = <T>(what: Promise<T>, ms: number): Promise<T | null> => Promise.race([what, new Promise<null>(resolve => setTimeout(() => resolve(null), ms))])
const canDraw = (page: Page) => page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))

for (const { name, set, presses } of WAYS) {
  test(`STOP is sent within half a second at any moment while the 3D view starts: ${name}`, async ({ page, open, isMobile }) => {
    test.setTimeout(300_000)
    const { on } = await listen(page)
    const rest = atRest(page)
    await page.addInitScript(set => Object.entries(set).forEach(([k, v]) => localStorage.setItem(k, v)), set)
    const printer = await usePrinter(page, PRESETS.idleHomed())
    await open('/')
    test.skip(!await canDraw(page), 'no WebGL')
    const at = await stopAt(page)

    const took: Array<{ at: string, ms: number }> = []
    let still = 0
    for (const moment of presses) {
      await rest()
      let begin = () => {}
      let work = () => {}
      const began = new Promise<void>(resolve => { begin = resolve })
      const working = new Promise<void>(resolve => { work = resolve })
      let showed = false
      on(what => {
        if (what === 'm1:create') begin()
        if (what === 'm1:first-frame') showed = true
        if (what === moment) work()
      })
      const loaded = page.reload()
      if (await within(began.then(() => true), 60_000) === null) throw new Error(`the 3D view did not begin within a minute; the page says: ${(await page.locator('body').innerText()).slice(0, 400)}`)
      if (typeof moment === 'number') {
        await new Promise(resolve => setTimeout(resolve, moment))
      } else if (await within(working.then(() => true), 6000) === null) {
        // No such piece on the page: a worker does it, or nobody (the still picture stays).
        await loaded
        continue
      }
      const when = typeof moment === 'number' ? `${moment} ms in${showed ? ' (shown)' : ''}` : `at ${moment}`
      took.push({ at: when, ms: await press(page, printer, at, isMobile, when) })
      await loaded
      still = Math.max(still, await page.evaluate(() => (window as any).__still))
    }
    const canvas = page.locator('.m1-live__canvas')
    // The last start says who draws, once it has got that far; where nobody does, there is nothing to wait for.
    await expect(canvas).toHaveAttribute('data-draws', /.+/, { timeout: 8000 }).catch(() => {})
    const draws = await canvas.count() ? await canvas.getAttribute('data-draws') : null
    console.log(`[m1] ${name}: STOP sent after ${took.map(t => `${t.ms} ms ${t.at}`).join(', ')}; drawn by ${draws === 'soft' ? 'the processor' : draws === 'chip' ? 'a graphics chip' : 'nobody: the still picture stays'}; the page's longest piece ${Math.round(still)} ms`)
    expect(took.length).toBeGreaterThan(4)
    for (const t of took) expect(t.ms, `pressed ${t.at}`).toBeLessThan(SENT_MS)
  })
}

for (const { name, set } of WAYS.slice(0, 2)) {
  test(`a print of 300,000 lines arrives: STOP is sent within half a second (${name})`, async ({ page, open, isMobile }) => {
    test.setTimeout(180_000)
    const { on } = await listen(page)
    await page.addInitScript(set => Object.entries(set).forEach(([k, v]) => localStorage.setItem(k, v)), set)
    // A block with walls and filling, as a slicer makes it.
    const lines = ['G21', 'G90', 'M82', 'G1 F6000']
    for (let n = 0, e = 0; n < 300_000; n++) {
      const [layer, i] = [Math.floor(n / 600), n % 600]
      if (!i) lines.push(';LAYER_CHANGE', `G1 Z${(0.2 + layer * 0.2).toFixed(2)}`)
      const y = (30 + i * 0.2).toFixed(1)
      lines.push(`G1 X${i % 2 ? 40 : 160} Y${y} E${(e += 0.5).toFixed(1)}`)
    }
    const gcode = lines.join('\n')
    const file = 'big.gcode'
    await page.route('**/server/files/gcodes/**', route => route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: gcode }))
    const thin = new Promise<true>(resolve => on(what => { if (what === 'm1:thin') resolve(true) }))
    const printing = overlay(PRESETS.idleHomed({ position: [100, 90, 20] }), {
      print_stats: { state: 'printing', filename: file, message: '', info: { total_layer: 500, current_layer: 250 } },
      virtual_sdcard: { is_active: true, progress: 0.5, file_path: `/gcodes/${file}`, file_position: Math.round(gcode.length / 2), file_size: gcode.length }
    })
    const printer = await usePrinter(page, printing)
    printer.state.answers['server.files.metadata'] = { filename: file, size: gcode.length, modified: 1766600000 }
    await open('/')
    test.skip(!await canDraw(page), 'no WebGL')
    const at = await stopAt(page)
    test.skip(await within(thin, 90_000) === null, 'nobody draws here: the still picture stays')
    // While its lines are being sorted out, and a little into it.
    const took: number[] = []
    for (const wait of [0, 300, 1000]) {
      await new Promise(resolve => setTimeout(resolve, wait))
      took.push(await press(page, printer, at, isMobile, `${wait} ms into it`))
    }
    console.log(`[m1] a big print, ${name}: STOP sent after ${took.join(', ')} ms; the page's longest piece since the view began ${Math.round(await page.evaluate(() => (window as any).__still))} ms`)
    for (const ms of took) expect(ms).toBeLessThan(SENT_MS)
  })
}

test('the graphics come back after they were lost, on the page itself: STOP is sent within half a second meanwhile', async ({ page, open, isMobile }) => {
  test.setTimeout(180_000)
  const { on } = await listen(page)
  await page.addInitScript(() => {
    localStorage.setItem('m1worker', '0')
    const get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, ...rest: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      const gl = get.call(this, type, ...rest)
      if (type === 'webgl2' && this.className === 'm1-live__canvas') (window as any).__gl = gl
      return gl
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  test.skip(!await canDraw(page), 'no WebGL')
  await page.waitForTimeout(3000)
  test.skip(await page.evaluate(() => !(window as any).__gl), 'the page draws nothing here itself: the still picture stays')
  const at = await stopAt(page)
  const took: string[] = []
  for (const piece of PIECES) {
    await expect(page.getByTestId('m1-live')).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
    await page.waitForTimeout(500)
    const working = new Promise<true>(resolve => on(what => { if (what === piece) resolve(true) }))
    await page.evaluate(async () => {
      const lose = (window as any).__gl.getExtension('WEBGL_lose_context')
      ;(window as any).__again()
      lose.loseContext()
      await new Promise(resolve => setTimeout(resolve, 200))
      lose.restoreContext()
    })
    if (!await within(working, 6000)) continue
    const ms = await press(page, printer, at, isMobile, `at ${piece} after the graphics came back`)
    took.push(`${ms} ms at ${piece}`)
    expect(ms, `pressed at ${piece} after the graphics came back`).toBeLessThan(SENT_MS)
  }
  console.log(`[m1] graphics back: STOP sent after ${took.join(', ')}`)
  expect(took.length).toBeGreaterThan(2)
})

/** What the start waits for, one after the other: the stage's own code, the code that draws, whoever draws, the model. */
const HELD = {
  'the stage\'s code': /\/M1Live[^/]*\.(?:vue|js)/,
  'the code that draws': /\/look-viewer[^/]*\.(?:ts|js)/,
  'whoever draws': /\/look\.worker[^/]*\.(?:ts|js)/,
  'the model': /\/m1-look[^/]*\.bin/
}
test.describe('the 3D view never begins after a reload', () => {
  // The files come from the server, not from the page's own store for when there is no internet.
  test.use({ serviceWorkers: 'block' })
  for (const [what, file] of Object.entries(HELD)) {
    test(`${what} does not come: STOP is sent all the same, and the still picture stands there`, async ({ page, open, isMobile, browserName }) => {
      test.skip(what === 'whoever draws' && browserName === 'webkit', 'the page draws itself in Safari, there is nobody else')
      test.setTimeout(120_000)
      const rest = atRest(page)
      const printer = await usePrinter(page, PRESETS.idleHomed())
      let asked = 0
      let hold = false
      await page.route(file, async route => {
        // Never answered from then on, until the test is over.
        if (hold) {
          asked++
          return
        }
        // Not kept by the browser, or the reload would not ask for it.
        const answer = await route.fetch()
        await route.fulfill({ response: answer, headers: { ...answer.headers(), 'cache-control': 'no-store' } })
      })
      await open('/')
      test.skip(!await canDraw(page), 'no WebGL')
      const at = await stopAt(page)
      await rest()

      hold = true
      await page.reload({ waitUntil: 'commit' })
      await expect.poll(() => asked, { timeout: 60_000, intervals: [50] }).toBeGreaterThan(0)
      await expect(page.getByTestId('overview-stage')).toBeVisible({ timeout: 60_000 })
      for (const wait of [0, 1000, 4000]) {
        await new Promise(resolve => setTimeout(resolve, wait))
        expect(await press(page, printer, at, isMobile, `${wait} ms after ${what} did not come`), `${wait} ms after ${what} did not come`).toBeLessThan(SENT_MS)
      }
      await expect(page.getByTestId('overview-stage').locator('.stage-still__m1')).toBeVisible()
      await expect(page.locator('[data-tid="m1-live"][data-live="on"]')).toHaveCount(0)
    })
  }
})
