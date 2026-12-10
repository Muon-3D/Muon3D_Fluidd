/**
 * KAN-7224 / KAN-8083 acceptance 1: Send a report and automatic crash reports are behind VITE_CONTROL_REPORTS, off in
 * the main run. With it off nothing is installed, no prompt is drawn, no route or banner button exists, no reports
 * code is fetched, and a crash sends and stores nothing. (The flag-on specs are e2e/reports, run by
 * playwright.reports.config.ts.)
 */
import { expect, ready, test } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

test('with the flag off, a crash sends nothing, asks nothing and stores nothing', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  const requests: string[] = []
  const fetched: string[] = []
  page.on('request', request => {
    const url = request.url()
    if (/\/services\/reports\/|\/components\/reports\/|\/views\/settings\/PrivacySettings/.test(url)) fetched.push(url)
  })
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

  // A Klipper fault held for a person: the recovery banner shows, but with no "Send a report" action.
  printer.state.results['server.info'] = { klippy_state: 'shutdown', klippy_connected: true }
  printer.state.results['printer.info'] = { state: 'shutdown', state_message: 'Heater extruder not heating at expected rate' }
  printer.notify('notify_klippy_shutdown')
  await expect(page.getByTestId('recovery-banner')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('recovery-report')).toHaveCount(0)

  // The privacy route is not registered: it is the 404 page.
  await page.goto('/settings/privacy')
  await ready(page)
  await expect(page.getByText('404 Not Found')).toBeVisible()
  await expect(page.getByTestId('privacy-auto-reports')).toHaveCount(0)

  expect(requests).toEqual([])
  expect(fetched).toEqual([])
  const stored = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('muon3d.reports')))
  expect(stored).toEqual([])
})
