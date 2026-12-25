import { test, expect } from '../fixtures'
import { useAppearance } from '../theme'
import { useScene } from './scene'
test.use({ webgl: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
test('webkit', async ({ page, open }) => {
  await useAppearance(page, 'dark')
  await page.addInitScript(w => { localStorage.setItem('m1look', 'new'); if (w === '0') localStorage.setItem('m1worker', '0') }, process.env.WORKER || '')
  page.on('console', m => { if (/m1|shader|WebGL/i.test(m.text()) && m.type() !== 'log') console.log(m.type(), m.text().slice(0, 900)) })
  await useScene(page, 'printing')
  await open('/')
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 40_000 })
  await page.waitForTimeout(6000)
  console.log(JSON.stringify(await page.locator('.m1-live__canvas').evaluate(e => ({ ...(e as HTMLElement).dataset }))))
  await stage.screenshot({ path: process.env.OUT! })
})
