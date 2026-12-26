/** Safari's engine: OUT=<folder>. */
import { test, expect } from '../fixtures'
import { useAppearance } from '../theme'
import { useScene } from './scene'
test.use({ webgl: true })
for (const theme of ['dark', 'light'] as const) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    test(`webkit ${theme} ${width}`, async ({ page, open }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width, height })
      await useAppearance(page, theme)
      page.on('console', m => { if (/m1|shader|WebGL/i.test(m.text()) && m.type() !== 'log') console.log(m.type(), m.text().slice(0, 900)) })
      await useScene(page, 'printing')
      await open('/')
      const stage = page.getByTestId('m1-live')
      await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
      await page.waitForTimeout(6000)
      for (const close of await page.getByTestId('toast-close').all()) await close.click({ timeout: 1000 }).catch(() => {})
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${process.env.OUT}/safari-${theme}-${width}x${height}.png` })
    })
  }
}
