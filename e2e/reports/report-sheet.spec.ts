/**
 * KAN-7224: the Send a report sheet (11.2) and its Sent state (11.3), E07 SPEC 5.3. Runs against a vite with
 * VITE_CONTROL_REPORTS on (playwright.reports.config.ts); the console is a fake (e2e/fakes/console.ts) and the printer's
 * logs are served by the test.
 */
import { gunzipSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { reportsFake, serveConsoleHere } from '../fakes/console'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance } from '../theme'
import { REPORTS_MOCK_PORT, REPORTS_PORT } from '../ports'
import { PRESETS, usePrinter } from '../control/printer'

const ORIGIN = `http://localhost:${REPORTS_PORT}`
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

// The printer Control is connected to: the logs request only goes to that address (E_LOGS_PRINTER otherwise).
const PRINTER = { id: null, name: 'Workshop M1', apiUrl: `http://localhost:${REPORTS_MOCK_PORT}` }
const WEBGL = {
  name: 'Error',
  message: 'WebGL: CONTEXT_LOST_WEBGL',
  stack: 'Error: WebGL: CONTEXT_LOST_WEBGL\n    at PrintPreview.render (http://localhost/src/components/preview.ts:418:11)'
}

test.beforeEach(async ({ page, account, context }) => {
  account.reports = reportsFake()
  await serveConsoleHere(page, account, ORIGIN)
  // Signed out, Control would bounce to the accounts issuer once (the flag config turns sign-in on); there is none here.
  await page.addInitScript(() => sessionStorage.setItem('muon.cloud.silent', '1'))
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  // The printer's logs: 2 MiB of klippy.log and a little moonraker.log, the way a Range request answers.
  await page.route('**/server/files/list?root=logs', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: CORS,
    body: JSON.stringify({ result: [{ path: 'klippy.log', size: 5 * 1024 * 1024 }, { path: 'moonraker.log', size: 100 * 1024 }] })
  }))
  await page.route('**/server/files/logs/*.log', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const klippy = route.request().url().includes('klippy')
    return route.fulfill({
      status: 206,
      contentType: 'text/plain',
      headers: CORS,
      body: `partial first line\n${klippy ? 'Stats 1: mail jack@example.test\nlast klippy line' : 'last moonraker line'}\n`
    })
  })
})

async function sheet (page: Page, payload: Record<string, unknown> = { source: 'error-card', area: 'PrintPreview', err: WEBGL, printer: PRINTER }) {
  await page.waitForFunction(() => !!window.__m3dReports)
  // The host is a lazy chunk: an event sent before it listens is lost, so send again until the sheet shows (a second one is ignored).
  await expect(async () => {
    await page.evaluate((p) => window.__m3dReports!.send(p as never), payload)
    await expect(page.getByTestId('report-sheet')).toBeVisible({ timeout: 1500 })
  }).toPass({ timeout: 30_000 })
}

test('11.2 send a report sheet lists exactly what is sent', async ({ page, open }) => {
  await open('/')
  await sheet(page)
  const dialog = page.getByRole('dialog', { name: 'Send a report' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAttribute('aria-modal', 'true')
  await expect(page.getByTestId('report-lead')).toHaveText('It goes to Muon support and helps us fix the 3D preview. You’ll get a report number.')
  await expect(page.getByText('What we’ll send')).toBeVisible()
  const row = (tid: string) => page.getByTestId(tid)
  await expect(row('report-row-version')).toContainText('App version')
  await expect(row('report-row-version')).toContainText(/Control \d/)
  await expect(row('report-row-browser')).toContainText('Browser')
  await expect(row('report-row-browser')).toContainText('Chrome')
  await expect(row('report-row-error')).toContainText('Error details')
  await expect(row('report-row-error')).toContainText('WebGL context lost')
  // The stack trace, the firmware, the page and the printer id travel too, so each is listed.
  await expect(row('report-row-trace')).toContainText('Error stack trace')
  await expect(row('report-row-trace')).toContainText('up to 8 frames')
  await expect(row('report-row-lines')).toContainText('The last 50 console lines')
  const listed = await page.getByTestId('report-checklist').locator('li').evaluateAll(
    items => items.map(li => li.getAttribute('data-tid'))
  )
  expect(listed.slice(0, 6)).toEqual(['report-row-version', 'report-row-browser', 'report-row-channel', 'report-row-error', 'report-row-trace', 'report-row-lines'])
  await expect(row('report-row-channel')).toContainText(/stable|beta/)
  await expect(page.getByTestId('report-logs-note')).toContainText('Klipper and Moonraker logs list G-code file names')
  await page.getByTestId('report-view-error').click()
  await expect(page.getByTestId('report-row-error-text')).toContainText('CONTEXT_LOST_WEBGL')
  await expect(page.getByTestId('report-logs-row')).toContainText('Include printer logs')
  await expect(page.getByTestId('report-logs-size')).toHaveText('Workshop M1 · about 2 MB')
  await expect(page.getByTestId('report-include-logs')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('report-note')).toHaveAttribute('placeholder', 'What were you doing when it happened?')
  await expect(page.getByText('Add a note (optional)')).toBeVisible()
  await expect(dialog).toContainText('Nothing else is sent.')
  await expect(dialog).not.toContainText('Sending as')
})

test('11.2 view shows the redacted console lines', async ({ page, open }) => {
  await open('/')
  await page.evaluate(() => console.log('contact jack@example.test about it'))
  await sheet(page)
  await page.getByTestId('report-view-lines').click()
  const lines = page.getByTestId('report-lines')
  await expect(lines).toContainText('contact [redacted] about it')
  await expect(lines).not.toContainText('jack@example.test')
  await expect(page.getByTestId('report-view-lines')).toHaveText('Hide')
})

test('11.2 send posts the manual shape and uploads logs', async ({ page, open, account }) => {
  await open('/')
  await sheet(page)
  await page.getByTestId('report-note').fill('It went black at layer 200.')
  await page.getByTestId('report-send').click()
  await expect(page.getByTestId('report-sent-title')).toBeVisible()
  const reports = account.reports!
  expect(reports.posts).toHaveLength(1)
  const { body, headers } = reports.posts[0]
  expect(Object.keys(body).sort()).toEqual(['attach_account', 'bundle', 'channel', 'console_tail', 'env', 'error', 'kind', 'note', 'platform', 'signature', 'surface', 'version'])
  expect(body).toMatchObject({ kind: 'manual', surface: 'control', attach_account: false, note: 'It went black at layer 200.', signature: 'PrintPreview: WebGL context lost @ preview.ts' })
  expect((body.console_tail as string[]).length).toBeLessThanOrEqual(50)
  expect(headers.authorization).toBeUndefined()
  for (const name of ['x-forwarded-for', 'x-real-ip', 'forwarded', 'cf-connecting-ip']) expect(headers[name]).toBeUndefined()
  expect(reports.puts).toHaveLength(1)
  const put = reports.puts[0]
  expect(put.headers['content-type']).toBe('application/gzip')
  expect(put.headers['x-muon-upload-token']).toBe('e2e-upload-token')
  expect((body.bundle as { bytes: number }).bytes).toBe(put.bytes.length)
  const tar = gunzipSync(put.bytes).toString('latin1')
  expect(tar).toContain('klippy.log')
  expect(tar).toContain('moonraker.log')
  expect(tar).toContain('last klippy line')
  expect(tar).not.toContain('jack@example.test')
})

test('11.3 sent shows the number and copies it', async ({ page, open }) => {
  await open('/')
  await sheet(page)
  await page.getByTestId('report-send').click()
  await expect(page.getByTestId('report-sent-title')).toHaveText('Report R-4F2K sent')
  await expect(page.getByTestId('report-number')).toHaveText('R-4F2K')
  await expect(page.getByTestId('report-sheet')).toContainText('Quote this number if you contact support.')
  await page.getByTestId('report-copy').click()
  await expect(page.getByTestId('report-copy')).toContainText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('R-4F2K')
  await page.getByTestId('report-done').click()
  await expect(page.getByTestId('report-sheet')).toBeHidden()
})

test('11.3 error card says report sent and cannot file twice', async ({ page, open, account }) => {
  // A Klipper fault held for a person (a heater not heating is never restarted on its own): the banner's Send a report.
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  printer.state.results['server.info'] = { klippy_state: 'shutdown', klippy_connected: true }
  printer.state.results['printer.info'] = { state: 'shutdown', state_message: 'Heater extruder not heating at expected rate' }
  printer.notify('notify_klippy_shutdown')
  const banner = page.getByTestId('recovery-banner')
  await expect(banner).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('recovery-report').click()
  await expect(page.getByTestId('report-sheet')).toBeVisible()
  await expect(page.getByTestId('report-row-error')).toContainText('Error message')
  await expect(page.getByTestId('report-row-error')).toContainText('klippy_')
  await expect(page.getByTestId('report-row-trace')).toHaveCount(0)
  await page.getByTestId('report-send').click()
  await expect(page.getByTestId('report-sent-title')).toBeVisible()
  const { body } = account.reports!.posts[0]
  expect(String(body.signature)).toMatch(/^Recovery: klippy_[a-z_]+ @ Heater extruder not heating at expected rate$/)
  await page.getByTestId('report-done').click()
  await expect(page.getByTestId('recovery-report-sent')).toContainText('Report sent · R-4F2K')
  await expect(page.getByTestId('recovery-report')).toHaveCount(0)
  // The fault froze the pre-fault buffer: it is named in the list and travels in the logs bundle.
  expect(account.reports!.puts).toHaveLength(1)
  expect(gunzipSync(account.reports!.puts[0].bytes).toString('latin1')).toContain('prefault.json')
})

test('11.2 offline disables send', async ({ page, open, context }) => {
  await open('/')
  await sheet(page)
  await context.setOffline(true)
  await expect(page.getByTestId('report-offline')).toHaveText('You’re offline. Connect to send the report.')
  await expect(page.getByTestId('report-offline')).toHaveAttribute('role', 'alert')
  await expect(page.getByTestId('report-send')).toBeDisabled()
  await context.setOffline(false)
  await expect(page.getByTestId('report-send')).toBeEnabled()
})

test('11.2 failure keeps the note', async ({ page, open, account }) => {
  account.reports!.next = [{ status: 500, body: { code: 'unavailable', request_id: 'req-9' } }]
  await open('/')
  await sheet(page)
  await page.getByTestId('report-note').fill('Please keep this.')
  await page.getByTestId('report-send').click()
  const error = page.getByTestId('report-error')
  await expect(error).toContainText('Couldn’t send the report. Try again.')
  await expect(page.getByTestId('report-problem')).toHaveText('unavailable · req-9')
  await expect(page.getByTestId('report-note')).toHaveValue('Please keep this.')
  await expect(page.getByTestId('report-send')).toBeEnabled()
})

test('11.2 too many reports says how long to wait', async ({ page, open, account }) => {
  account.reports!.next = [{ status: 429, body: { code: 'rate_limited', retry_after_s: 700 }, headers: { 'retry-after': '700' } }]
  await open('/')
  await sheet(page)
  await page.getByTestId('report-send').click()
  await expect(page.getByTestId('report-error')).toContainText('Too many reports from this network. Try again in 12 min.')
})

test('11.2 logs switch off sends no bundle', async ({ page, open, account }) => {
  await open('/')
  await sheet(page)
  await page.getByTestId('report-include-logs').click()
  await expect(page.getByTestId('report-include-logs')).toHaveAttribute('aria-checked', 'false')
  await page.getByTestId('report-send').click()
  await expect(page.getByTestId('report-sent-title')).toBeVisible()
  expect(account.reports!.posts[0].body.bundle).toBeUndefined()
  expect(account.reports!.puts).toHaveLength(0)
})

test('11.2 phone bottom sheet with stacked actions', async ({ page, open }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout')
  await open('/')
  await sheet(page)
  // Measure the settled layout: the sheet slides up from below the screen, so wait for its open transitions to end.
  await page.locator('.m3d-sheet').evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished.catch(() => undefined))))
  const box = await page.locator('.m3d-sheet').boundingBox()
  const viewport = page.viewportSize()!
  expect(box!.width).toBeGreaterThanOrEqual(viewport.width - 1)
  expect(box!.y + box!.height).toBeGreaterThanOrEqual(viewport.height - 1)
  const send = (await page.getByTestId('report-send').boundingBox())!
  const cancel = (await page.getByTestId('report-cancel').boundingBox())!
  expect(send.y).toBeLessThan(cancel.y)
  expect(Math.abs(send.width - cancel.width)).toBeLessThan(2)
})

test('11.2 closes with Escape and the first focus is the logs switch', async ({ page, open }) => {
  await open('/')
  await sheet(page)
  await expect(page.getByTestId('report-include-logs')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('report-sheet')).toBeHidden()
})

test.describe('themes', () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`11.2 themes ${theme} pass axe`, async ({ page, open }) => {
      await useAppearance(page, theme)
      await open('/')
      await sheet(page)
      await page.getByTestId('report-view-lines').click()
      await expectNoA11yViolations(page, { include: '[data-tid="report-sheet"]' })
    })

    test(`11.3 themes ${theme} pass axe`, async ({ page, open }) => {
      await useAppearance(page, theme)
      await open('/')
      await sheet(page)
      await page.getByTestId('report-send').click()
      await expect(page.getByTestId('report-sent-title')).toBeVisible()
      // axe reads colours as drawn: wait out the 240 ms cross-fade into the Sent state.
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.report-sheet__page')!).opacity)).toBe('1')
      await expectNoA11yViolations(page, { include: '[data-tid="report-sheet"]' })
    })
  }
})
