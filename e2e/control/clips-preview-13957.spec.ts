/**
 * KAN-13957: the live printer's clips (src/services/m1-3d/look/clips), in the preview that needs no printer: a state goes
 * in, the engine draws it, and the page is told what is playing. What each clip does in detail is in its unit tests.
 */
import { test, expect } from '../fixtures'

test.use({ webgl: true })

const PAGE = '/src/dev/m1-stage/index.html'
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
  const [before, after] = await page.evaluate(() => {
    const was = window.m1Stage.look()!
    window.m1Stage.set({ plate: 'on' })
    return [was.plateOff, window.m1Stage.sync.clips.frame(performance.now(), { ...was }).look.plateOff]
  })
  expect(Math.abs(after - before)).toBeLessThan(0.12)
  await expect.poll(async () => (await clips()).plate).toEqual({ state: 'on', move: null })
  expect(await off()).toBe(0)

  await page.evaluate(() => window.m1Stage.set({ plate: 'off' }))
  await expect.poll(async () => (await clips()).plate).toEqual({ state: 'off', move: null })
  const gone = await stage.screenshot()
  expect(gone.equals(fitted), 'the picture without the plate').toBe(false)

  // Nothing changes any more, so nothing is drawn.
  const frames = () => page.evaluate(() => window.m1Stage.frames())
  // Without a graphics chip the fine picture is still being finished for a moment.
  await expect.poll(async () => {
    const before = await frames()
    await page.waitForTimeout(800)
    return await frames() - before
  }, { timeout: 30_000 }).toBe(0)
  const n = await frames()
  await page.waitForTimeout(1200)
  expect(await frames()).toBe(n)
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
