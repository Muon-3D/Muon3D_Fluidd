import { test, expect } from '../fixtures'
import { useAppearance } from '../theme'
import { useScene, type State } from './scene'
test.use({ webgl: true, deviceScaleFactor: 2 })
test('crop', async ({ page, open }) => {
  await useAppearance(page, (process.env.THEMES || 'light') as 'light')
  await page.addInitScript(() => { localStorage.setItem('m1look', 'new') })
  await useScene(page, (process.env.STATES || 'printing') as State)
  await open('/')
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  await page.waitForTimeout(5000)
  const b = (await stage.boundingBox())!
  const [x, y, w, h] = (process.env.BOX || '150,230,330,260').split(',').map(Number)
  await page.screenshot({ path: process.env.OUT!, clip: { x: b.x + x, y: b.y + y, width: w, height: h } })
})
