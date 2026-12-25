/**
 * What the stage costs the page: LOOK=today|new, SLOW=1|6 (the page's own thread slowed), E2E_SOFTWARE_GL=1 (no graphics
 * chip), against a built page. A new browser profile each time. Writes one line of JSON.
 */
import { appendFileSync } from 'node:fs'
import { test, expect } from '../fixtures'
import { useAppearance } from '../theme'
import { stopBox } from '../control/stop-press'
import { useScene } from './scene'

test.use({ webgl: true })
test('measure', async ({ page, open }) => {
  test.setTimeout(300_000)
  const look = process.env.LOOK || 'new'
  const slow = Number(process.env.SLOW || 1)
  await useAppearance(page, 'dark')
  await page.addInitScript(look => {
    localStorage.setItem('m1look', look)
    const w = window as any
    w.__raf = []; w.__long = []; w.__frames = []; w.__late = []; w.__bytes = 0
    let last = performance.now()
    const beat = () => { const now = performance.now(); w.__raf.push([now, now - last]); last = now; requestAnimationFrame(beat) }
    requestAnimationFrame(beat)
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) w.__long.push([e.startTime, e.duration]) }).observe({ type: 'longtask', buffered: true }) } catch {}
    addEventListener('pointermove', e => { w.__late.push([performance.now(), performance.now() - e.timeStamp]) }, { capture: true, passive: true })
    // Every frame the stage shows: today's draws on the page, the new one says so from its worker.
    const C = WebGL2RenderingContext.prototype as any
    const clear = C.clear
    C.clear = function (...a: any[]) { if ((this.canvas as HTMLElement)?.className === 'm1-live__canvas' && this.getParameter(this.FRAMEBUFFER_BINDING) === null) { const n = performance.now(); const f = w.__frames; if (!f.length || n - f[f.length - 1] > 3) f.push(n) } return clear.apply(this, a) }
    const Real = Worker
    w.Worker = class extends Real { constructor (u: string | URL, o?: WorkerOptions) { super(u, o); this.addEventListener('message', (e: MessageEvent) => { if (e.data?.t === 'drawn' && !(e.data.how === 'over' && !e.data.whole)) w.__frames.push(performance.now()) }) } }
  }, look)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  const sizes: Record<string, [string, number]> = {}
  cdp.on('Network.responseReceived', e => { sizes[e.requestId] = [e.response.url, 0] })
  cdp.on('Network.loadingFinished', e => { if (sizes[e.requestId]) sizes[e.requestId][1] = e.encodedDataLength })
  if (slow > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow })
  const { printer, part } = await useScene(page, 'printing')
  await open('/')
  const stage = page.getByTestId('m1-live')
  const box = await stopBox(page)
  const mice = await page.context().newCDPSession(page)
  let i = 0
  const mouse = { on: true }
  const over = (async () => {
    while (mouse.on) {
      mice.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + box.width / 2 + (i++ % 2), y: box.y + box.height / 2 }).catch(() => {})
      await new Promise(resolve => setTimeout(resolve, 60))
    }
  })()
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 120_000 })
  await page.waitForTimeout(12_000)
  const stats = (from: number, to: number) => page.evaluate(([from, to]) => {
    const w = window as any
    const cut = (l: number[][]) => l.filter(x => x[0] >= from && x[0] <= to)
    // A pause counts in every part it reaches into: its end may come long after.
    const pauses = w.__raf.filter((x: number[]) => x[0] >= from && x[0] - x[1] <= to).map((x: number[]) => x[1])
    const frames = w.__frames.filter((t: number) => t >= from && t <= to)
    const gaps = frames.slice(1).map((t: number, k: number) => t - frames[k])
    return {
      fps: +(frames.length / ((to - from) / 1000)).toFixed(1),
      longestBetweenFrames: Math.round(Math.max(0, ...gaps)),
      standstill: Math.round(Math.max(0, ...pauses)),
      longTask: Math.round(Math.max(0, ...w.__long.filter((x: number[]) => x[0] + x[1] >= from && x[0] <= to).map((x: number[]) => x[1]))),
      latest: Math.round(Math.max(0, ...cut(w.__late).map(x => x[1])))
    }
  }, [from, to])
  const now = () => page.evaluate(() => performance.now())
  const marks = await page.evaluate(() => Object.fromEntries(performance.getEntriesByType('mark').filter(m => m.name.startsWith('m1:')).map(m => [m.name, Math.round(m.startTime)])))
  const painted = await page.evaluate(() => Math.round((performance.getEntriesByName('first-contentful-paint')[0]?.startTime) ?? 0))
  const first = await page.evaluate(() => Math.round((window as any).__frames[0] ?? 0))
  // From when the view begins to be made; what the page does before that is not its doing.
  const start = await stats(marks['m1:create'] ?? Math.max(0, first - 4000), first + 9000)
  // A print that runs: four reports a second.
  let t = await now()
  for (let k = 0; k < 32; k++) {
    const p = part.at(0.4 + k * 0.0002)
    printer.report({ motion_report: { live_position: [p.x, p.y, p.z, 0], live_velocity: 60, live_extruder_velocity: 3 }, virtual_sdcard: { file_position: p.filePosition } })
    await page.waitForTimeout(250)
  }
  const running = await stats(t, await now())
  // Turned by hand.
  mouse.on = false
  await over
  const b = (await stage.boundingBox())!
  t = await now()
  await page.mouse.move(b.x + 200, b.y + 500)
  await page.mouse.down()
  for (let k = 0; k < 60; k++) { await page.mouse.move(b.x + 200 + 200 * Math.sin(k / 9), b.y + 500 - 60 * Math.sin(k / 14)); await page.waitForTimeout(40) }
  await page.mouse.up()
  const turning = await stats(t, await now())
  await page.waitForTimeout(4000)
  t = await now()
  await page.waitForTimeout(3000)
  const idle = await stats(t, await now())
  const mine = Object.values(sizes).filter(([u]) => /m1-|viewer|three|draco|look|gltf/i.test(u)).map(([u, n]) => [u.split('/').pop()!.slice(0, 40), Math.round(n / 1000)])
  const how = await page.evaluate(() => { const c = document.querySelector('.m1-live__canvas') as HTMLElement; return { ...c.dataset, model: (document.querySelector('[data-tid="m1-live"]') as HTMLElement).dataset.model } })
  const line = { look, slow, soft: !!process.env.E2E_SOFTWARE_GL, painted, first, marks, start, running, turning, idle, kB: mine.reduce((s, x) => s + (x[1] as number), 0), mine, how }
  console.log(JSON.stringify(line))
  appendFileSync(process.env.OUT!, JSON.stringify(line) + '\n')
})
