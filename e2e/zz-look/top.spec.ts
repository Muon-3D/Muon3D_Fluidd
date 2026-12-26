import { test } from '../fixtures'
test.use({ webgl: true, viewport: { width: 1000, height: 900 }, deviceScaleFactor: 2 })
test('top', async ({ page }) => {
  await page.goto('/src/dev/m1-stage/index.html?play=nothing&loop=0&bare=1&theme=light')
  await page.evaluate(() => window.m1Stage.ready)
  await page.evaluate(() => { window.m1Stage.set({ plate: 'off' }); (window.m1Stage.sync as any).setPose({ x: 190, y: 170, z: 40, led: false, progress: 0 }); window.m1Stage.viewer.setView('top') })
  await page.waitForTimeout(2500)
  const at = await page.evaluate(() => [[-100, 0], [100, 0], [0, 100]].map(([x, z]) => window.m1Stage.viewer.project({ x, y: -107, z })))
  console.log(JSON.stringify(at))
  await page.screenshot({ path: process.env.OUT! })
})
