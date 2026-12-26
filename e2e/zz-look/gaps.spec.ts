/** Where the page stands still, and what the view was doing then. Like measure.spec.ts, but every pause with its neighbours. */
import { writeFileSync } from 'node:fs'
import { test, expect } from '../fixtures'
import { useAppearance } from '../theme'
import { useScene } from './scene'
test.use({ webgl: true })
test('gaps', async ({ page, open }) => {
  test.setTimeout(300_000)
  await useAppearance(page, 'dark')
  await page.addInitScript(look => {
    if (look === 'off') localStorage.setItem('muon3d.model3d', JSON.stringify({ show: false }))
    const w = window as any
    w.__raf = []; w.__long = []; w.__told = []; w.__ticks = []
    let last = performance.now()
    const beat = () => { const now = performance.now(); if (now - last > 50) w.__raf.push([Math.round(last), Math.round(now - last)]); last = now; requestAnimationFrame(beat) }
    requestAnimationFrame(beat)
    // The page's own thread, apart from frames: a message to itself.
    const ch = new MessageChannel(); let t = performance.now()
    ch.port1.onmessage = () => { const now = performance.now(); if (now - t > 50) w.__ticks.push([Math.round(t), Math.round(now - t)]); t = now; setTimeout(() => ch.port2.postMessage(0), 5) }
    ch.port2.postMessage(0)
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) w.__long.push([Math.round(e.startTime), Math.round(e.duration)]) }).observe({ type: 'longtask', buffered: true }) } catch {}
    w.__still = 0
    try { new PerformanceObserver(l => { for (const e of l.getEntries() as any[]) if (/m1-stage/.test(e.url)) w.__still ||= Math.round(e.renderTime || e.startTime) }).observe({ type: 'largest-contentful-paint', buffered: true }) } catch {}
    const Real = Worker
    w.Worker = class extends Real { constructor (u: string | URL, o?: WorkerOptions) { super(u, o); this.addEventListener('message', (e: MessageEvent) => { if (e.data?.t) w.__told.push([Math.round(performance.now()), e.data.t, e.data.how ?? '', Math.round(e.data.ms ?? 0)]) }) } }
  }, process.env.LOOK || 'new')
  await useScene(page, 'printing')
  await open('/')
  if (process.env.LOOK !== 'off') await expect(page.getByTestId('m1-live')).toHaveAttribute('data-live', 'on', { timeout: 120_000 })
  await page.waitForTimeout(Number(process.env.WAIT || 14_000))
  const r = await page.evaluate(() => { const w = window as any; return { still: w.__still, stillLoaded: Math.round((performance.getEntriesByType('resource') as PerformanceResourceTiming[]).find(e => /m1-stage/.test(e.name))?.responseEnd ?? 0), raf: w.__raf, ticks: w.__ticks, long: w.__long, told: w.__told, marks: performance.getEntriesByType('mark').filter(m => m.name.startsWith('m1')).map(m => [Math.round(m.startTime), m.name]) } })
  writeFileSync(process.env.OUT!, JSON.stringify(r))
})
