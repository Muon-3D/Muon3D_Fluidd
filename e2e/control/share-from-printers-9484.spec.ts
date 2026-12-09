/**
 * KAN-9484 PR C, storyboard frame 2.7 (Back in Control, signed in): Share from
 * the printers list, return to intent after sign-in, the "Signed in as" strip and
 * the Cloud badge on a remote card. The sharing routes are the fake console's
 * (e2e/fakes/console.ts), and one test makes the console answer 404 for them.
 *
 * Screenshots (desktop and phone, dark and light) are attached for the PR.
 */
import { writeFileSync } from 'node:fs'
import type { Page, TestInfo } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { useAppearance, type Theme } from '../theme'
import { usePrinter } from './printer'

const now = () => Math.floor(Date.now() / 1000)
const cloudPrinter = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: now(), online: true, online_since: 1_700_000_000, role: 'operator', ...over
})

async function openPrinters (page: Page) {
  await page.goto('/')
  await ready(page)
}

async function chooseShare (page: Page, name: string) {
  await page.locator(`button[aria-label="Options for ${name}"]`).click()
  await page.getByRole('menuitem', { name: /^Share/ }).click()
}

/** The drawer open over the list, as frame 2.7 shows it: reached by the kept intent, so the strip is there too. */
async function shots (page: Page, info: TestInfo, label: string) {
  for (const theme of ['dark', 'light'] as Theme[]) {
    await useAppearance(page, theme)
    await page.addInitScript(() => {
      localStorage.setItem('muon.share-intent', JSON.stringify({ kind: 'share', printerKey: 'cloud:p-ws', name: 'Workshop M1', at: Date.now() }))
    })
    await page.reload()
    await ready(page)
    await expect(page.locator(`.v-application.theme--${theme}`)).toBeVisible()
    await expect(page.getByTestId('share-owner')).toBeVisible()
    await page.waitForTimeout(350)
    const body = await page.screenshot()
    await info.attach(`${label}-${info.project.name}-${theme}.png`, { body, contentType: 'image/png' })
    if (process.env.E2E_SHOTS_DIR) writeFileSync(`${process.env.E2E_SHOTS_DIR}/${label}-${info.project.name}-${theme}.png`, body)
  }
}

test.describe('signed in', () => {
  test.use({ signedIn: true })

  test('Share on a card opens the drawer: title, owner, empty people, link off, legend; Can print is the default', async ({ page, account }, info) => {
    account.printers = [cloudPrinter('p-ws', 'Workshop M1')]
    await usePrinter(page)
    await openPrinters(page)
    await chooseShare(page, 'Workshop M1')
    const sheet = page.getByTestId('share-sheet')
    await expect(sheet.getByRole('heading', { name: 'Share Workshop M1' })).toBeVisible()
    await expect(page.getByTestId('share-owner')).toContainText('(you)')
    await expect(page.getByTestId('share-owner')).toContainText('Owner')
    await expect(sheet).toContainText('People · 0')
    await expect(page.getByTestId('share-no-people')).toBeVisible()
    await expect(page.getByTestId('share-level')).toHaveValue('print')
    await expect(page.getByTestId('share-invite')).toBeDisabled()

    await page.getByTestId('share-email').fill('workshop@example.com')
    await page.getByTestId('share-invite').click()
    await expect(page.getByTestId('share-message')).toContainText('Invitation sent to workshop@example.com')
    // Can print is written as the console's operator role.
    expect(account.changes.some(c => c.call.startsWith('POST /v1/printers/p-ws/invites') && (c.body as { role?: string }).role === 'operator')).toBe(true)
    await shots(page, info, 'share-2-7')
  })

  test('a console with no sharing routes leaves the drawer inert: no invite form and no error', async ({ page, account }) => {
    account.printers = [cloudPrinter('p-ws', 'Workshop M1')]
    account.failOn = request => /\/v1\/printers\/p-ws\/(shares|invites|links)$/.test(request) ? 404 : null
    await usePrinter(page)
    await openPrinters(page)
    await chooseShare(page, 'Workshop M1')
    await expect(page.getByTestId('share-sheet')).toBeVisible()
    await expect(page.getByTestId('share-invite-form')).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('a printer shared with this account has no Share row', async ({ page, account }) => {
    account.printers = [cloudPrinter('p-sh', 'Classroom M1', { shared: true, role: 'viewer', sharer: { account_id: 'acct-x', display_name: 'Sam' } })]
    await usePrinter(page)
    await openPrinters(page)
    await page.locator('button[aria-label="Options for Classroom M1"]').click()
    await expect(page.getByRole('menuitem', { name: /^Share/ })).toHaveCount(0)
  })

  test('a printer reached through Muon3D carries a Cloud badge', async ({ page, account }) => {
    account.printers = [cloudPrinter('p-far', 'Studio M1')]
    await page.route('**/config.json', async route => {
      const response = await route.fetch()
      const config = await response.json()
      config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
      config.endpoints = []
      await route.fulfill({ response, json: config })
    })
    await openPrinters(page)
    await expect(page.getByTestId('printer-tile-cloud:p-far').getByTestId('cloud-badge')).toHaveText(/Cloud/)
  })

  test('back from sign-in the drawer reopens on the printer, with "Signed in as" that goes after about a second', async ({ page, account }) => {
    account.printers = [cloudPrinter('p-ws', 'Workshop M1')]
    await usePrinter(page)
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('e2e-intent-set')) {
        sessionStorage.setItem('e2e-intent-set', '1')
        localStorage.setItem('muon.share-intent', JSON.stringify({ kind: 'share', printerKey: 'cloud:p-ws', name: 'Workshop M1', at: Date.now() }))
      }
    })
    // The strip lasts about a second: record it rather than race it.
    await page.addInitScript(() => {
      const seen: string[] = []
      ;(window as unknown as { __toasts: string[] }).__toasts = seen
      new MutationObserver(() => {
        const text = document.querySelector('[data-tid="share-toast"]')?.textContent?.trim()
        if (text && !seen.includes(text)) seen.push(text)
      }).observe(document, { childList: true, subtree: true, characterData: true })
    })
    await openPrinters(page)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts)).toEqual(['Signed in as Jack'])
    await expect(page.getByRole('heading', { name: 'Share Workshop M1' })).toBeVisible()
    await expect(page.getByTestId('share-toast')).toHaveText('', { timeout: 5000 })
    // Used once: a reload does not reopen it.
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('share-sheet')).toHaveCount(0)
  })
})

test.describe('signed out', () => {
  test('Share asks for an account, keeps the choice, and Sign in opens the sign-in', async ({ page }) => {
    await usePrinter(page)
    await openPrinters(page)
    await chooseShare(page, 'Boxwood')
    await expect(page.getByTestId('account-needed-sign-in')).toBeVisible()
    await page.getByTestId('account-needed-sign-in').click()
    await expect(page.getByRole('dialog').filter({ hasText: /Sign in to Muon3D|Taking you to/ })).toBeVisible()
    const intent = await page.evaluate(() => localStorage.getItem('muon.share-intent'))
    expect(JSON.parse(intent ?? '{}')).toMatchObject({ kind: 'share', printerKey: expect.stringMatching(/^local:/) })
  })
})
