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
    const points = await page.evaluate(() => [[36, -70, -89], [99, -70, -83], [-99, -137, -40]].map(([x, y, z]) => window.m1Stage.viewer.project({ x, y, z })!))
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
