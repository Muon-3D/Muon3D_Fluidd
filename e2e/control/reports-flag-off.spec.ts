/**
 * KAN-7224 / KAN-8083 acceptance 1: Send a report and automatic crash reports are behind VITE_CONTROL_REPORTS, off in
 * the main run. With it off nothing is installed, no prompt is drawn, and a crash sends and stores nothing. (The
 * flag-on specs are e2e/reports, run by playwright.reports.config.ts.)
 */
import { expect, test } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

test('with the flag off, a crash sends nothing, asks nothing and stores nothing', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed())
  const requests: string[] = []
  await page.route(/\/v1\/reports(?:[/?#]|$)/, async route => {
    requests.push(route.request().url())
    await route.abort()
  })
  await open('/')
  expect(await page.evaluate(() => typeof window.__m3dReports)).toBe('undefined')

  await page.evaluate(() => {
    setTimeout(() => { throw new Error('flag-off crash') }, 0)
    Promise.reject(new Error('flag-off rejection')).catch(() => undefined)
  })
  await page.waitForTimeout(800)

  await expect(page.getByTestId('crash-prompt')).toHaveCount(0)
  await expect(page.getByTestId('report-sheet')).toHaveCount(0)
  expect(requests).toEqual([])
  const stored = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('muon3d.reports')))
  expect(stored).toEqual([])
})
