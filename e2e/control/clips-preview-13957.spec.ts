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

for (const theme of ['dark', 'light']) {
  test(`a print keeps its own colour while the nozzle is at it: no orange glow all over it (${theme})`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 900, height: 700 })
    // A teal print, 40 % done, with the nozzle hot under it.
    await page.goto(`${PAGE}?play=pause&loop=0&bare=1&theme=${theme}`)
    await page.evaluate(() => window.m1Stage.ready)
    await expect.poll(() => page.evaluate(() => window.m1Stage.drawn()?.nozzle ?? null)).not.toBeNull()
    // The plate cold: what is orange now comes from the nozzle alone.
    await page.evaluate(() => window.m1Stage.set({ bed: { now: 24, target: 0 } }))
    await page.waitForTimeout(2000)
    const { x, y } = await page.evaluate(() => window.m1Stage.drawn()!.nozzle!)
    // The walls right above the nozzle, where the glow is strongest; not the light at its tip.
    const shot = await page.screenshot({ clip: { x: x - 50, y: y - 52, width: 100, height: 34 } })
    const warm = await page.evaluate(async png => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!
      c.drawImage(image, 0, 0)
      const d = c.getImageData(0, 0, image.width, image.height).data
      let orange = 0
      for (let i = 0; i < d.length; i += 4) if (d[i] > d[i + 1] && d[i] > d[i + 2] * 1.25) orange++
      return orange / (d.length / 4)
    }, shot.toString('base64'))
    console.log(`[m1] orange above the nozzle, ${theme}: ${(warm * 100).toFixed(1)} %`)
    expect(warm).toBeLessThan(0.06)
  })
}
