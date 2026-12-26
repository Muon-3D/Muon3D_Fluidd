/** Pictures out of the preview: PLAY=plate,lever AT=700,1500 OUT=<folder> [THEME=light] [E2E_SOFTWARE_GL=1] */
import { test } from '../fixtures'
test.use({ webgl: true, viewport: { width: 700, height: 580 } })
test('preview', async ({ page }) => {
  test.setTimeout(300_000)
  page.on('console', m => { if (/\[m1\]|m1 look/.test(m.text())) console.log(m.text().slice(0, 600)) })
  await page.goto(`/src/dev/m1-stage/index.html?play=nothing&loop=0&bare=1&theme=${process.env.THEME || 'dark'}`)
  await page.evaluate(() => window.m1Stage.ready)
  await page.waitForTimeout(Number(process.env.WARM || 1800))
  const names = process.env.PLAY === 'all' ? await page.evaluate(() => window.m1Stage.names) : (process.env.PLAY || 'plate').split(',')
  for (const name of names) {
    await page.evaluate(n => window.m1Stage.play(n), name)
    const from = Date.now()
    for (const at of (process.env.AT || '900').split(',').map(Number)) {
      await page.waitForTimeout(Math.max(0, at - (Date.now() - from)))
      await page.screenshot({ path: `${process.env.OUT}/${name}-${at}.png` })
    }
  }
})
