/**
 * KAN-7224 / KAN-9281 Q5: automatic crash reports. Runs against a vite with VITE_CONTROL_REPORTS on
 * (playwright.reports.config.ts). With the printer's channel and image unknown the build counts as stable: the default
 * is OFF, and each crash asks first ("Send this report?"). A stored choice always wins.
 */
import { test, expect } from '../fixtures'
import { reportsFake, serveConsoleHere } from '../fakes/console'
import { REPORTS_PORT } from '../ports'

const ORIGIN = `http://localhost:${REPORTS_PORT}`

test.beforeEach(async ({ page, account }) => {
  account.reports = reportsFake()
  await serveConsoleHere(page, account, ORIGIN)
  // Signed out, Control would bounce to the accounts issuer once (the flag config turns sign-in on); there is none here.
  await page.addInitScript(() => sessionStorage.setItem('muon.cloud.silent', '1'))
})

const crash = (page: import('@playwright/test').Page, message: string) =>
  page.evaluate((m) => window.__m3dReports!.crash(m), message)

test('crash prompt on the stable channel asks once per signature and sends nothing until Send', async ({ page, open, account }) => {
  await open('/')
  await crash(page, 'first failure')
  const prompt = page.getByTestId('crash-prompt')
  await expect(prompt).toBeVisible()
  await expect(prompt).toContainText('Send this report?')
  await expect(prompt).toContainText('Control hit an error. Send the error, Control version, browser, operating system and channel to Muon3D?')
  expect(account.reports!.posts).toHaveLength(0)

  await page.getByTestId('crash-prompt-dismiss').click()
  await expect(prompt).toBeHidden()
  // The same signature does not ask again in this page load; Not now sent nothing.
  await crash(page, 'first failure')
  await expect(prompt).toBeHidden()
  expect(account.reports!.posts).toHaveLength(0)

  await crash(page, 'second failure')
  await expect(prompt).toBeVisible()
  await page.getByTestId('crash-prompt-send').click()
  await expect(prompt).toBeHidden()
  await expect.poll(() => account.reports!.posts.length).toBe(1)
  const { body, headers } = account.reports!.posts[0]
  expect(Object.keys(body).sort()).toEqual(['channel', 'kind', 'platform', 'signature', 'surface', 'version'])
  expect(body).toMatchObject({ kind: 'crash', surface: 'control', channel: 'stable' })
  expect(headers.authorization).toBeUndefined()
})

test('crash prompt is not a modal and takes no focus', async ({ page, open }) => {
  await open('/')
  await crash(page, 'quiet failure')
  const prompt = page.getByTestId('crash-prompt')
  await expect(prompt).toHaveAttribute('aria-modal', 'false')
  expect(await page.evaluate(() => document.activeElement?.closest('[data-tid="crash-prompt"]'))).toBeNull()
})

test('a stored choice of on sends without asking, and a stored off still asks', async ({ page, open, account }) => {
  await page.addInitScript(() => localStorage.setItem('muon3d.reports.auto', 'on'))
  await open('/')
  await crash(page, 'automatic failure')
  await expect.poll(() => account.reports!.posts.length).toBe(1)
  await expect(page.getByTestId('crash-prompt')).toBeHidden()
  expect(account.reports!.posts[0].headers.authorization).toBeUndefined()
})

test('a stored choice of off asks even where the default is on', async ({ page, open, account }) => {
  await page.addInitScript(() => localStorage.setItem('muon3d.reports.auto', 'off'))
  await open('/')
  await crash(page, 'declined failure')
  await expect(page.getByTestId('crash-prompt')).toBeVisible()
  expect(account.reports!.posts).toHaveLength(0)
})

test('at most five crashes are handled per page load', async ({ page, open, account }) => {
  await page.addInitScript(() => localStorage.setItem('muon3d.reports.auto', 'on'))
  await open('/')
  // Seven failures with seven different signatures: a signature keeps only vocabulary words, so `failure a` and `failure b` would be one.
  for (const message of ['failed', 'timeout', 'aborted', 'offline', 'denied', 'refused', 'invalid']) await crash(page, message)
  await expect.poll(() => account.reports!.posts.length).toBe(5)
  await page.waitForTimeout(500)
  expect(account.reports!.posts).toHaveLength(5)
})
