import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from '../control/printer'
test.use({ webgl: true })
test('events', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  await expect(page.getByTestId('m1-live')).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    const w = window as any
    w.__ev = []; w.__raf = 0
    const c = document.querySelector('.m1-live__canvas')!
    for (const t of ['pointermove', 'pointerdown', 'pointerup', 'pointerleave', 'pointerenter', 'wheel', 'mousemove']) document.addEventListener(t, e => w.__ev.push([Math.round(performance.now()), t, (e.target as HTMLElement)?.className?.toString().slice(0, 40) || (e.target as HTMLElement)?.nodeName, (e as any).clientX, (e as any).clientY, (e as any).pointerType]), true)
    const f = () => { w.__raf++; requestAnimationFrame(f) }; f()
    w.__c = c
  })
  const b = (await page.locator('.m1-live__canvas').boundingBox())!
  const parts = page.getByTestId('m1-parts')
  for (const [fx, fy] of [[0.55, 0.38], [0.6, 0.55], [0.3, 0.2], [0.02, 0.97], [0.5, 0.4]]) {
    await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy, { steps: 4 })
    await page.waitForTimeout(900)
    const r = await page.evaluate(() => { const w = window as any; const r = { ev: w.__ev.splice(0), raf: w.__raf }; w.__raf = 0; return r })
    console.log(fx, fy, 'raf', r.raf, 'hovered', await parts.getAttribute('data-hovered'), 'selected', await parts.getAttribute('data-selected'), r.ev.map((e: any[]) => e.slice(1).join(' ')).join(' | ').slice(0, 700))
  }
})
