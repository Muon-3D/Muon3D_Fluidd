/**
 * KAN-13957: at any moment while the 3D view starts, a press on the header STOP is sent to the printer at once, on a
 * computer without a graphics chip as well (CI's own: the browser draws in software there). Each press has a start of the
 * view to itself, a little later in it each time, and is timed from the finger to the printer's side of the line.
 */
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'
import { stopBox, stopOnTop } from './stop-press'

test.use({ webgl: true })

/** From the press to the command at the printer (ms). */
const SENT_MS = 500
/** How long after the view began each press falls (ms): its worker, its shaders one by one, the first picture, the fine one. */
const MOMENTS = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3300, 4500, 6000]

test('STOP is sent within half a second at any moment while the 3D view starts', async ({ page, open, isMobile }) => {
  test.setTimeout(300_000)
  // The page says when the view begins and when it first shows. Nothing is asked of the page before a press: the question
  // would wait until a page that stands still goes on, and the press would fall after it.
  let began = () => {}
  let showed = false
  await page.exposeFunction('__start', (name: string) => {
    if (name === 'm1:create') began()
    else showed = true
  })
  await page.addInitScript(() => {
    const mark = performance.mark.bind(performance)
    performance.mark = ((name: string, options?: PerformanceMarkOptions) => {
      if (name === 'm1:create' || name === 'm1:first-frame') (window as any).__start(name)
      return mark(name, options)
    }) as typeof performance.mark
  })
  const printer = await usePrinter(page, PRESETS.idleHomed())
  const stops = () => printer.calls.filter(c => c.method === 'printer.emergency_stop').length
  await open('/')
  test.skip(await page.evaluate(() => !document.createElement('canvas').getContext('webgl2')), 'no WebGL')
  await expect(page.getByTestId('m1-live')).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  const draws = await page.locator('.m1-live__canvas').getAttribute('data-draws')
  // Where the stop is, looked up once: it stands in the same place at every start.
  await expect.poll(() => stopOnTop(page)).toBe(true)
  const box = await stopBox(page)
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]

  const took: Array<{ after: number, ms: number, before: boolean }> = []
  for (const moment of MOMENTS) {
    showed = false
    const start = new Promise<void>(resolve => { began = resolve })
    const loaded = page.reload()
    const slow = new Promise<'slow'>(resolve => setTimeout(() => resolve('slow'), 60_000))
    if (await Promise.race([start, slow]) === 'slow') throw new Error(`the 3D view did not begin within a minute; the page says: ${(await page.locator('body').innerText()).slice(0, 400)}`)
    await new Promise(resolve => setTimeout(resolve, moment))
    const before = !showed
    const had = stops()
    const pressed = Date.now()
    const press = isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)
    while (stops() === had && Date.now() - pressed < 10_000) await new Promise(resolve => setTimeout(resolve, 5))
    const ms = Date.now() - pressed
    expect(stops(), `a press ${moment} ms into the start was never sent`).toBeGreaterThan(had)
    await press
    await loaded
    took.push({ after: moment, ms, before })
  }
  console.log(`[m1] STOP sent after ${took.map(t => `${t.ms}${t.before ? '' : '*'}`).join(', ')} ms (pressed ${MOMENTS.join(', ')} ms into the start; * the live picture was there; drawn by ${draws === 'soft' ? 'the processor' : 'a graphics chip'})`)
  expect(took.filter(t => t.before).length, 'presses before the first live picture').toBeGreaterThan(0)
  for (const t of took) expect(t.ms, `pressed ${t.after} ms into the start`).toBeLessThan(SENT_MS)
})
