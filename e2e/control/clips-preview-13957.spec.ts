/**
 * KAN-13957: the live printer's clips (src/services/m1-3d/look/clips), in the preview that needs no printer: a state goes
 * in, the engine draws it, and the page is told what is playing. What each clip does in detail is in its unit tests.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'

test.use({ webgl: true })

const PAGE = '/src/dev/m1-stage/index.html'
/** The most orange there may be above the nozzle: by night everything warm shows more. */
const MOST = { dark: 0.4, light: 0.06 }
type Clips = Record<string, { state: string, move: string | null }>

test('the plate comes off, turns round when it is put back at once, and stands still after that', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto(`${PAGE}?play=nothing&loop=0`)
  await page.evaluate(() => window.m1Stage.ready)
  const clips = () => page.evaluate(() => (window.m1Stage.drawn()?.clips ?? {}) as Clips)
  const off = () => page.evaluate(() => window.m1Stage.look()!.plateOff)
  const stage = page.locator('.stage')

  await page.evaluate(() => window.m1Stage.set({ plate: 'on' }))
  await expect.poll(async () => (await clips()).plate).toEqual({ state: 'on', move: null })
  const fitted = await stage.screenshot()

  await page.evaluate(() => window.m1Stage.set({ plate: 'off' }))
  await expect.poll(async () => (await clips()).plate.move).toBe('remove')
  await expect.poll(off).toBeGreaterThan(0.3)
  // Put back while it is still on its way: it turns round, it doesn't jump.
  const { before, after, seconds } = await page.evaluate(() => {
    // Where it is now, not in the picture drawn last: that may be a while old without a graphics chip.
    const now = (at: number) => window.m1Stage.sync.clips.frame(at, { ...window.m1Stage.look()! }).look.plateOff
    const from = performance.now()
    const before = now(from)
    window.m1Stage.set({ plate: 'on' })
    const to = performance.now()
    return { before, after: now(to), seconds: (to - from) / 1000 }
  })
  expect(before).toBeGreaterThan(0.25)
  // At its fastest it goes the whole way in a second; a busy computer may take its time between the two.
  expect(Math.abs(after - before)).toBeLessThan(0.02 + seconds)
  await expect.poll(async () => (await clips()).plate).toEqual({ state: 'on', move: null })
  expect(await off()).toBe(0)

  await page.evaluate(() => window.m1Stage.set({ plate: 'off' }))
  await expect.poll(async () => (await clips()).plate).toEqual({ state: 'off', move: null })
  const gone = await stage.screenshot()
  expect(gone.equals(fitted), 'the picture without the plate').toBe(false)

  // Nothing changes any more, so nothing is drawn.
  const frames = () => page.evaluate(() => window.m1Stage.frames())
  // Without a graphics chip the fine picture is still being finished for a moment, on a busy computer for longer than one.
  await expect.poll(async () => {
    const before = await frames()
    await page.waitForTimeout(3000)
    return await frames() - before
  }, { timeout: 30_000 }).toBe(0)
  const n = await frames()
  await page.waitForTimeout(1200)
  expect(await frames()).toBe(n)
})

test('a stop in the middle of a movement: the picture stands still, and goes on from there afterwards', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto(`${PAGE}?play=nothing&loop=0`)
  await page.evaluate(() => window.m1Stage.ready)
  const clips = () => page.evaluate(() => (window.m1Stage.drawn()?.clips ?? {}) as Clips)
  const off = () => page.evaluate(() => window.m1Stage.look()!.plateOff)
  const stage = page.locator('.stage')
  await page.evaluate(() => window.m1Stage.set({ plate: 'on' }))
  await expect.poll(async () => (await clips()).plate).toEqual({ state: 'on', move: null })

  await page.evaluate(() => window.m1Stage.set({ plate: 'off' }))
  await expect.poll(off).toBeGreaterThan(0.2)
  await page.evaluate(() => window.m1Stage.set({ plate: 'off', activity: 'stopped' }))
  // It turns paler for a moment, and without a graphics chip the fine picture is still being finished; then nothing is drawn.
  const frames = () => page.evaluate(() => window.m1Stage.frames())
  await expect.poll(async () => {
    const before = await frames()
    await page.waitForTimeout(3000)
    return await frames() - before
  }, { timeout: 30_000 }).toBe(0)
  const [there, picture] = [await off(), await stage.screenshot()]
  expect(there).toBeLessThan(0.98)
  await page.waitForTimeout(2500)
  expect(await off()).toBe(there)
  expect((await stage.screenshot()).equals(picture), 'the same picture 2.5 s later').toBe(true)

  await page.evaluate(() => window.m1Stage.set({ plate: 'off', activity: 'idle' }))
  await expect.poll(async () => (await clips()).plate).toEqual({ state: 'off', move: null })
  expect(await off()).toBe(1)
})

test('every state of the preview plays, and a person who asked for less motion sees no move', async ({ page }) => {
  test.setTimeout(180_000)
  const wrong: string[] = []
  // The view's own complaints, and errors of the page; not the test server's about its own connection.
  page.on('pageerror', e => { if (!/@vite/.test(e.stack ?? '')) wrong.push(e.message) })
  page.on('console', m => { if (/\[m1\]/.test(m.text())) wrong.push(m.text()) })
  await page.goto(`${PAGE}?play=nothing&loop=0`)
  await page.evaluate(() => window.m1Stage.ready)
  const names = await page.evaluate(() => window.m1Stage.names)
  expect(names.length).toBeGreaterThan(20)
  for (const name of names) {
    await page.evaluate(name => window.m1Stage.play(name), name)
    await page.waitForTimeout(700)
  }
  expect(wrong).toEqual([])

  await page.goto(`${PAGE}?play=nothing&loop=0&reduced=1`)
  await page.evaluate(() => window.m1Stage.ready)
  await page.evaluate(() => window.m1Stage.set({ plate: 'on' }))
  await page.evaluate(() => window.m1Stage.set({ plate: 'off' }))
  await expect.poll(() => page.evaluate(() => (window.m1Stage.drawn()?.clips ?? {}) as Clips).then(c => c.plate)).toEqual({ state: 'off', move: null })
})

/** How much of a piece of the picture is orange, 0 to 1. */
const orange = (page: Page, png: Buffer) => page.evaluate(async png => {
  const image = new Image()
  image.src = `data:image/png;base64,${png}`
  await image.decode()
  const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!
  c.drawImage(image, 0, 0)
  const d = c.getImageData(0, 0, image.width, image.height).data
  let n = 0
  for (let i = 0; i < d.length; i += 4) if (d[i] > d[i + 1] && d[i] > d[i + 2] * 1.25) n++
  return n / (d.length / 4)
}, png.toString('base64'))

for (const theme of ['dark', 'light']) {
  test(`a print keeps its own colour while it is printed: no orange glow all over it (${theme})`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 900, height: 700 })
    await page.goto(`${PAGE}?play=printing&loop=0&bare=1&theme=${theme}`)
    await page.evaluate(() => window.m1Stage.ready)
    const nozzle = () => page.evaluate(() => window.m1Stage.drawn()?.nozzle ?? null)
    await expect.poll(nozzle).not.toBeNull()
    // The walls right above the nozzle, where the glow is strongest; not the light at its tip. A teal print, line after line.
    const seen: number[] = []
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(500)
      const { x, y } = (await nozzle())!
      seen.push(await orange(page, await page.screenshot({ clip: { x: x - 50, y: y - 52, width: 100, height: 34 } })))
    }
    const most = Math.max(...seen)
    console.log(`[m1] orange above the nozzle while printing, ${theme}: ${seen.map(v => (v * 100).toFixed(0)).join(', ')} %`)
    // The plate's own warm edge is in it.
    expect(most).toBeLessThan(MOST[theme as 'dark'])
  })
}
