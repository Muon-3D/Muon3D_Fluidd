import { test, expect } from '../fixtures'

test.use({ webgl: true })

for (const [width, height] of [[1180, 620], [390, 844]]) {
  test(`M1 purge, strand and reel at ${width} × ${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/src/dev/m1-stage/index.html?play=nothing&bare=1&loop=0')
    await page.evaluate(() => window.m1Stage.ready)
    await page.evaluate(() => window.m1Stage.play('purge'))
    await expect.poll(() => page.evaluate(() => window.m1Stage.look()?.watch?.amount ?? 0)).toBeGreaterThan(0.95)
    // Measure frames the viewer reports drawing. Keep the samples with the screenshot for visual review.
    const samples = await page.evaluate(async () => {
      const stage = window.m1Stage
      const from = performance.now()
      let frame = -1
      const seen = []
      while (performance.now() - from < 4600) {
        await new Promise(requestAnimationFrame)
        if (frame === stage.frames()) continue
        frame = stage.frames()
        const { reel, strand, hoseFilled } = stage.look()!
        seen.push({ ms: performance.now() - from, frame, reel, strand, hoseFilled })
      }
      return seen
    })
    await info.attach('purge frames', { body: JSON.stringify(samples), contentType: 'application/json' })
    await info.attach('back corner', { body: await page.locator('canvas').screenshot(), contentType: 'image/png' })
    expect(samples.length).toBeGreaterThan(2)
    expect(samples.every(s => s.strand === 1 && s.hoseFilled === 1)).toBe(true)
    expect(samples[samples.length - 1].reel).toBeGreaterThan(samples[0].reel)
    const points = await page.evaluate(() => [[36, -70, -89], [99, -70, -83]].map(([x, y, z]) => window.m1Stage.viewer.project({ x, y, z })!))
    for (const { x, y } of points) {
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(width)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(height)
    }
    await expect.poll(() => page.evaluate(() => window.m1Stage.sync.clips.last?.activity)).toBe('printing')
    await expect.poll(() => page.evaluate(() => window.m1Stage.look()?.watch ?? null)).toBeNull()
  })
}

/**
 * That the line is really drawn, not only known: at its places the picture differs from the same picture without it.
 * The places are on its first two passes (printer X 150..185, Y 0.9 and 2.5), 0.9 mm under the glass.
 */
for (const [width, height] of [[1180, 620], [390, 844]]) {
  test(`M1 purge line is on the picture at ${width} × ${height}`, async ({ page }, info) => {
    test.slow(true, 'drawn without a graphics chip where the runner has none')
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/src/dev/m1-stage/index.html?play=nothing&bare=1&loop=0')
    await page.evaluate(() => window.m1Stage.ready)

    const segments = () => page.evaluate(() => window.m1Stage.sync.trace.count)
    /**
     * Pixels in the colour of the filament, teal, on a short stretch across the two passes at each place, in one picture,
     * which is returned too. `taken` is read as soon as the picture is taken, before the pixels are counted.
     */
    const teal = async <T = undefined>(taken?: () => Promise<T>) => {
      const spots = await page.evaluate(() => [150, 160, 170, 180].flatMap(x => [0.9, 1.7, 2.5].map(y =>
        window.m1Stage.viewer.project({ x: x - 100, y: -69.5 - 0.45, z: y - 90 }))))
      const picture = await page.screenshot()
      const at = await taken?.() as T
      const pixels = await page.evaluate(async ({ shot, spots }) => {
        const image = new Image()
        image.src = `data:image/png;base64,${shot}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const scale = image.width / window.innerWidth
        let n = 0
        for (const spot of spots) {
          if (!spot) continue
          const d = ctx.getImageData(Math.round(spot.x * scale) - 3, Math.round(spot.y * scale) - 3, 7, 7).data
          for (let i = 0; i < d.length; i += 4) if (d[i + 1] - d[i] > 45 && d[i + 2] - d[i] > 30) n++
        }
        return n
      }, { shot: picture.toString('base64'), spots })
      return { pixels, picture, at }
    }

    await expect.poll(() => page.evaluate(() => window.m1Stage.frames())).toBeGreaterThan(0)
    await page.waitForTimeout(1500)
    const before = await teal()
    expect(await segments()).toBe(0)
    await info.attach('before', { body: before.picture, contentType: 'image/png' })
    await page.evaluate(() => window.m1Stage.play('purge'))
    await expect.poll(() => page.evaluate(() => window.m1Stage.look()?.watch?.amount ?? 0), { timeout: 30_000 }).toBeGreaterThan(0.95)
    // During it: both wide passes are down, and the head is still under them.
    await expect.poll(segments, { timeout: 30_000 }).toBeGreaterThan(80)
    // Looked at once, not waited for: when the head has left, the line shows however it is drawn. One picture, and what
    // says that the purge was still going on is read right after it: without a graphics chip the purge is soon over.
    const during = await teal(() => page.evaluate(() => ({ segments: window.m1Stage.sync.trace.count, purging: window.m1Stage.sync.clips.last?.purging })))
    await info.attach('during', { body: during.picture, contentType: 'image/png' })
    expect(during.at.purging).toBe(true)
    expect(during.at.segments, 'the purge was still going on').toBeLessThan(218)
    expect(during.pixels).toBeGreaterThan(before.pixels + 30)
    // After it: back where it looked from before, and the line stays.
    await expect.poll(() => page.evaluate(() => window.m1Stage.look()?.watch ?? null), { timeout: 60_000 }).toBeNull()
    await page.waitForTimeout(1500)
    await info.attach('after', { body: await page.screenshot(), contentType: 'image/png' })
    await expect.poll(async () => (await teal()).pixels, { timeout: 15_000 }).toBeGreaterThan(before.pixels + 30)
    expect(await segments()).toBeGreaterThan(100)
  })
}
