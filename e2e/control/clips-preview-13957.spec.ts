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

/**
 * The fine picture is there, and nothing is drawn any more. Without a graphics chip it is made in pieces after the coarse
 * one, on a slow computer for half a minute and longer, and no picture comes meanwhile either: so by the way the last one was
 * drawn, not by the silence. (One that took no time is an answer without a picture.)
 */
const fine = (page: Page) => expect.poll(async () => {
  const seen = () => page.evaluate(() => {
    const { how, ms } = document.querySelector<HTMLElement>('.stage canvas')!.dataset
    return { frames: window.m1Stage.frames(), fine: how !== 'quick' && Number(ms) > 0 }
  })
  const before = await seen()
  await page.waitForTimeout(3000)
  const after = await seen()
  return after.fine && after.frames === before.frames
}, { message: 'the fine picture', timeout: 150_000 }).toBe(true)

test('the plate comes off, turns round when it is put back at once, and stands still after that', async ({ page }) => {
  test.setTimeout(360_000)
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
  await fine(page)
  const n = await frames()
  await page.waitForTimeout(1200)
  expect(await frames()).toBe(n)
})

test('a stop in the middle of a movement: the picture stands still, and goes on from there afterwards', async ({ page }) => {
  test.setTimeout(360_000)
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
  // It turns paler for a moment; then nothing is drawn.
  await fine(page)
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

/** How bright each of these places of the picture is, 0 to 255: the middle of a few pixels. */
const bright = (page: Page, png: Buffer, places: Array<{ x: number, y: number }>) => page.evaluate(async ({ png, places }) => {
  const image = new Image()
  image.src = `data:image/png;base64,${png}`
  await image.decode()
  const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!
  c.drawImage(image, 0, 0)
  const k = image.width / innerWidth
  return places.map(({ x, y }) => {
    const d = c.getImageData(Math.round(x * k) - 3, Math.round(y * k) - 3, 7, 7).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2]
    return sum / (d.length / 4) / 3
  })
}, { png: png.toString('base64'), places })

for (const theme of ['dark', 'light'] as const) {
  test(`the strips light the trough they are in, and nothing of the base’s outside (${theme})`, async ({ page }) => {
    test.setTimeout(360_000)
    // A machine of which everything is known: one that nobody hears from is drawn paler, and its lights with it.
    await page.goto(`${PAGE}?play=status-lights&loop=0&bare=1&theme=${theme}`)
    await page.evaluate(() => window.m1Stage.ready)
    const seen = async (on: boolean) => {
      // The plate and the hose lie beside the machine, so that its front is free.
      const tell = (light: number) => page.evaluate(light => {
        const strip = Array.from({ length: 40 }, () => [light, light, light])
        window.m1Stage.set({ plate: 'off', connector: 'off', laid: true, leds: { left: strip, right: strip } })
      }, light)
      await tell(on ? 0.4 : 0.6)
      await fine(page)
      // As a real printer's, they go on changing; without a graphics chip that alone is laid over the finished picture.
      for (const light of [0.7, 0.5, on ? 1 : 0]) {
        await tell(light)
        await page.waitForTimeout(400)
      }
      const how = await page.locator('.stage canvas').getAttribute('data-how')
      expect(['all', 'strips'], 'the way it is drawn').toContain(how)
      const box = (await page.locator('.stage canvas').boundingBox())!
      const at = (places: number[][]) => page.evaluate(places => places.map(([x, y, z]) => window.m1Stage.viewer.project({ x, y, z })!), places)
      const png = await page.screenshot()
      const look = async (places: number[][]) => bright(page, png, (await at(places)).map(p => ({ x: p.x + box.x, y: p.y + box.y })))
      return {
        // Round the front corner, 4 mm of metal away from the trough's end: high, in the middle and low.
        outside: await look([[0, -111, 131.3], [0, -130, 131.3], [0, -146, 131.3], [-14, -130, 129], [14, -130, 129], [-35, -130, 109.2], [35, -130, 109.2]]),
        trough: await look([90, 97, 104, 111].flatMap(z => [-113, -121, -129].map(y => [15, y, z])))
      }
    }
    const [off, on] = [await seen(false), await seen(true)]
    console.log(`[m1] the strips on against off, ${theme}: outside ${on.outside.map((v, i) => (v - off.outside[i]).toFixed(1)).join(', ')}; in the trough ${on.trough.map((v, i) => (v - off.trough[i]).toFixed(1)).join(', ')} of 255`)
    on.outside.forEach((v, i) => expect(Math.abs(v - off.outside[i]), `place ${i} on the outside`).toBeLessThan(1.5))
    // Its far wall: not every place of it is free of the rail and the toolhead.
    expect(Math.max(...on.trough.map((v, i) => v - off.trough[i])), 'in the trough').toBeGreaterThan(25)
  })
}

test('strips that breathe leave the fine picture as it is', async ({ page }) => {
  test.setTimeout(360_000)
  await page.goto(`${PAGE}?play=status-lights&loop=0&bare=1`)
  await page.evaluate(() => window.m1Stage.ready)
  await page.evaluate(() => window.m1Stage.set({ plate: 'on' }))
  const canvas = page.locator('.stage canvas')
  // It comes, although they breathe from the beginning on.
  await page.evaluate(() => {
    const from = performance.now()
    const strips = window.setInterval(() => {
      const light = 0.2 * Math.sin((performance.now() - from) / 1600) ** 2
      const strip = Array.from({ length: 40 }, () => [0.4 + light, 0.3 + light * 0.75, 0.2 + light * 0.5])
      window.m1Stage.set({ leds: { left: strip, right: strip } })
    }, 250)
    Object.assign(window, { strips })
  })
  await expect.poll(() => canvas.evaluate((c: HTMLElement) => c.dataset.how !== 'quick' && Number(c.dataset.ms) > 0), { message: 'the fine picture, while they breathe', timeout: 150_000 }).toBe(true)
  await page.evaluate(() => clearInterval((window as unknown as { strips: number }).strips))
  await fine(page)
  const calm = await page.screenshot()
  // Four reports a second, for a breath of the printer's own "ready"; every way a picture was drawn meanwhile.
  const ways = await canvas.evaluate(async canvas => {
    const seen = new Set<string>()
    const watch = new MutationObserver(() => seen.add(canvas.dataset.how!))
    watch.observe(canvas, { attributeFilter: ['data-ms', 'data-how'] })
    for (let i = 0; i <= 20; i++) {
      const light = 0.2 * Math.sin(i / 20 * Math.PI)
      const strip = Array.from({ length: 40 }, () => [0.4 + light, 0.3 + light * 0.75, 0.2 + light * 0.5])
      window.m1Stage.set({ leds: { left: strip, right: strip } })
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    watch.disconnect()
    return [...seen]
  })
  // With a graphics chip all of it is drawn each time; without one never the quick, coarse picture.
  expect(ways).not.toContain('quick')
  // Away from the light everything is as it was, to the pixel: the spool's top; the base's front, the hose, the table with what
  // it mirrors, and every outline against it.
  const { width, height } = page.viewportSize()!
  const clips = [{ x: 0, y: 0, width, height: Math.round(height * 0.28) }, { x: 0, y: Math.round(height * 0.66), width, height: Math.round(height * 0.34) }]
  const same = await page.evaluate(async ({ a, b, clips }) => {
    const pixels = async (png: string) => {
      const image = new Image()
      image.src = `data:image/png;base64,${png}`
      await image.decode()
      const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d')!
      c.drawImage(image, 0, 0)
      const k = image.width / innerWidth
      return clips.map(p => c.getImageData(p.x * k, p.y * k, p.width * k, p.height * k).data)
    }
    const [was, is] = [await pixels(a), await pixels(b)]
    return was.map((part, i) => part.reduce((most, v, n) => Math.max(most, Math.abs(v - is[i][n])), 0))
  }, { a: calm.toString('base64'), b: (await page.screenshot()).toString('base64'), clips })
  expect(same, 'the largest difference above and below, of 255').toEqual([0, 0])
})

for (const [theme, most] of [['dark', 45], ['light', 25]] as const) {
  test(`little of the strips' light lies on the plate over them, but some does (${theme})`, async ({ page }) => {
    test.setTimeout(360_000)
    await page.goto(`${PAGE}?play=status-lights&loop=0&bare=1&theme=${theme}`)
    await page.evaluate(() => window.m1Stage.ready)
    // The plate a hand's breadth over the deck, where it stands for most of a print's way.
    const seen = async (light: number) => {
      await page.evaluate(light => {
        const strip = Array.from({ length: 40 }, () => [light, light * 0.45, light * 0.7])
        window.m1Stage.set({ plate: 'on', laid: false, leds: { left: strip, right: strip } })
      }, light)
      await fine(page)
      const box = (await page.locator('.stage canvas').boundingBox())!
      const png = await page.screenshot()
      const at = await page.evaluate(() => [-60, -40, 45, 60].flatMap(z => [-15, 15].map(x => window.m1Stage.viewer.project({ x, y: -26, z })!)))
      return bright(page, png, at.map(p => ({ x: p.x + box.x, y: p.y + box.y })))
    }
    const [off, on] = [await seen(0), await seen(0.85)]
    const more = Math.max(...on.map((v, i) => Math.abs(v - off[i])))
    console.log(`[m1] the strips' light on the plate, ${theme}: ${on.map((v, i) => (v - off[i]).toFixed(1)).join(', ')} of 255`)
    expect(more).toBeLessThan(most)
    expect(more).toBeGreaterThan(2)
  })
}

test('a single strip change during the first picture reaches the fine picture (KAN-14434)', async ({ page }) => {
  test.setTimeout(360_000)
  await page.goto(`${PAGE}?play=status-lights&loop=0&bare=1&theme=dark`)
  await page.evaluate(() => window.m1Stage.ready)
  const canvas = page.locator('.stage canvas')
  const tell = (light: number) => page.evaluate(light => {
    const strip = Array.from({ length: 40 }, () => [light, light, light])
    window.m1Stage.set({ plate: 'off', connector: 'off', laid: true, leds: { left: strip, right: strip } })
  }, light)
  const before = await page.evaluate(() => window.m1Stage.frames())
  await tell(0)
  await page.waitForFunction(n => window.m1Stage.frames() > n, before)
  const how = await canvas.getAttribute('data-how')
  await tell(1)
  await fine(page)
  const box = (await canvas.boundingBox())!
  const trough = await page.evaluate(() => [90, 97, 104, 111].flatMap(z => [-113, -121, -129].map(y => window.m1Stage.viewer.project({ x: 15, y, z })!)))
  const sample = async () => bright(page, await page.screenshot(), trough.map(p => ({ x: p.x + box.x, y: p.y + box.y })))
  const on = await sample()
  await tell(0)
  await fine(page)
  const off = await sample()
  expect(Math.max(...on.map((v, i) => v - off[i])), 'light in the trough after ' + how).toBeGreaterThan(25)
})
