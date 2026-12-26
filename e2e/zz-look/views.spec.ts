/** The preview from where the user looks: STATE='{"plate":"off"}' YAW=.. PITCH=.. VIEW=top BOX=x,y,w,h OUT=file THEME=light */
import { test } from '../fixtures'
test.use({ webgl: true, viewport: { width: 1000, height: 860 }, deviceScaleFactor: 2 })
test('views', async ({ page }) => {
  page.on('console', m => { if (/\[m1\]|m1 look/.test(m.text())) console.log(m.text().slice(0, 900)) })
  for (const shot of JSON.parse(process.env.SHOTS!) as Array<Record<string, any>>) {
    await page.goto(`/src/dev/m1-stage/index.html?play=nothing&loop=0&bare=1&theme=${shot.theme ?? 'dark'}`)
    await page.evaluate(() => window.m1Stage.ready)
    await page.evaluate(({ state, view, turn }) => {
      window.m1Stage.set(state ?? {})
      if (view) window.m1Stage.viewer.setView(view)
      if (turn) (window.m1Stage.viewer as any).turnTo?.(...turn)
    }, shot as any)
    if (shot.turn) {
      await page.mouse.move(500, 700)
      await page.mouse.down()
      await page.mouse.move(500 + shot.turn[0], 700 + shot.turn[1], { steps: 6 })
      await page.mouse.up()
      await page.mouse.move(5, 5)
    }
    await page.waitForTimeout(shot.wait ?? 2500)
    await page.screenshot({ path: `${process.env.OUT}/${shot.name}.png`, ...(shot.box ? { clip: { x: shot.box[0], y: shot.box[1], width: shot.box[2], height: shot.box[3] } } : {}) })
  }
})
