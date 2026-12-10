/**
 * KAN-7224: Settings > Privacy (11.4), E07 SPEC 5.4. Runs against a vite with VITE_CONTROL_REPORTS on
 * (playwright.reports.config.ts).
 */
import { test, expect, ready } from '../fixtures'
import { reportsFake, serveConsoleHere } from '../fakes/console'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance } from '../theme'
import { REPORTS_PORT } from '../ports'

const ORIGIN = `http://localhost:${REPORTS_PORT}`

test.beforeEach(async ({ page, account }) => {
  account.reports = reportsFake()
  await serveConsoleHere(page, account, ORIGIN)
  // Signed out, Control would bounce to the accounts issuer once (the flag config turns sign-in on); there is none here.
  await page.addInitScript(() => sessionStorage.setItem('muon.cloud.silent', '1'))
})

test("11.4 privacy setting with what's sent open", async ({ page }) => {
  await page.goto('/settings/privacy')
  await ready(page)
  await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible()
  await expect(page.getByText('Send automatic crash reports')).toBeVisible()
  await expect(page.getByText('When something breaks, Control sends what broke, the Control version, your browser and operating system, and whether this is the stable or beta channel. Nothing that identifies you.')).toBeVisible()
  const disclosure = page.getByTestId('privacy-whats-sent')
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
  const panel = page.getByTestId('privacy-whats-sent-panel')
  await expect(panel).toContainText('The error, and where in Control it happened')
  await expect(panel).toContainText('Control version, browser, operating system and release channel')
  await expect(panel).toContainText('The time, to the minute')
  await expect(panel).toContainText('Your account ID or email')
  await expect(panel).toContainText('File names or G-code')
  await expect(panel).toContainText('Your IP address is not stored with the report')
  await disclosure.click()
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toBeHidden()
  const link = page.getByRole('link', { name: 'MUON3D privacy notice, opens in a new tab' })
  await expect(link).toHaveAttribute('href', 'https://accounts.muon3d.com/legal/privacy')
  await expect(link).toHaveAttribute('target', '_blank')
})

test('11.4 the switch shows the default for this printer and does not nudge', async ({ page }) => {
  // No printer image is known: a stable customer, so the switch starts off.
  await page.goto('/settings/privacy')
  await ready(page)
  const toggle = page.getByTestId('privacy-auto-reports')
  await expect(toggle).toHaveAttribute('role', 'switch')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(page.locator('body')).not.toContainText(/on by default/i)
})

test('11.4 turning it off stops automatic reports', async ({ page, account }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('muon3d.reports.auto')) localStorage.setItem('muon3d.reports.auto', 'on') })
  await page.goto('/settings/privacy')
  await ready(page)
  const toggle = page.getByTestId('privacy-auto-reports')
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('privacy-status')).toHaveText('Automatic crash reports are off.')
  expect(await page.evaluate(() => localStorage.getItem('muon3d.reports.auto'))).toBe('off')
  // A forced failure sends no crash event: it only asks.
  await page.evaluate(() => window.__m3dReports!.crash('forced preview failure'))
  await expect(page.getByTestId('crash-prompt')).toBeVisible()
  await page.waitForTimeout(500)
  expect(account.reports!.posts.filter(p => p.body.kind === 'crash')).toHaveLength(0)
  await toggle.click()
  await expect(page.getByTestId('privacy-status')).toHaveText('Automatic crash reports are on.')
})

test('11.4 send a report yourself opens the sheet', async ({ page }) => {
  await page.goto('/settings/privacy')
  await ready(page)
  await page.getByTestId('privacy-send-report').click()
  await expect(page.getByTestId('report-sheet')).toBeVisible()
  await expect(page.getByTestId('report-lead')).toHaveText('It goes to Muon support and helps us fix the problem. You’ll get a report number.')
  await expect(page.getByTestId('report-row-error')).toContainText('Report sent without an error')
})

test.describe('signed in', () => {
  test.use({ signedIn: true })

  test('11.4 signed in switch mirrors auto_reports to the account', async ({ page, account }) => {
    await page.addInitScript(() => localStorage.setItem('muon3d.reports.auto', 'on'))
    await page.goto('/settings/privacy')
    await ready(page)
    await page.getByTestId('privacy-auto-reports').click()
    await expect.poll(() => account.preferencePatches).toContainEqual({ auto_reports: false })
  })
})

test.describe('themes', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`11.4 themes ${theme} pass axe`, async ({ page }) => {
      await useAppearance(page, theme)
      await page.goto('/settings/privacy')
      await ready(page)
      await expect(page.getByTestId('privacy-page')).toBeVisible()
      await expectNoA11yViolations(page, { include: '[data-tid="privacy-page"]' })
    })
  }
})
