/**
 * KAN-9484, storyboard frame 2.20 (Shared with several people): the share
 * drawer with the owner, People · n, Pending invites · n with Resend and
 * Cancel, a role box per person, "Anyone with the link" off with its reason,
 * and the role legend. Opened from the card's Options menu (frame 2.7). The
 * sharing routes are the fake console's (e2e/fakes/console.ts).
 *
 * Screenshots (desktop and phone, dark and light) are attached for the PR.
 */
import { writeFileSync } from 'node:fs'
import type { Page, TestInfo } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { useAppearance, type Theme } from '../theme'
import { usePrinter } from './printer'

const now = () => Math.floor(Date.now() / 1000)
const PID = 'p-ws'
const person = (id: string, name: string, role: string) => ({
  id, printer_id: PID, email: `${name.toLowerCase()}@example.com`, name: `${name} Example`, role, ends_at: null, created_at: now() - 86400, accepted: true
})

test.use({ signedIn: true })

async function openSheet (page: Page, account: { printers: unknown[], shares: Record<string, unknown[]>, invites: Record<string, unknown[]> }) {
  account.printers = [{ id: PID, name: 'Workshop M1', model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: now(), online: true, online_since: 1_700_000_000, role: 'operator' }]
  account.shares[PID] = [person('s1', 'Alex', 'manager'), person('s2', 'Sam', 'operator'), person('s3', 'Priya', 'viewer'), person('s4', 'Lee', 'operator')]
  account.invites[PID] = [{ id: 'i1', printer_id: PID, email: 'workshop@example.com', role: 'operator', ends_at: null, created_at: now() - 2 * 86400 }]
  await usePrinter(page)
  await page.goto('/')
  await ready(page)
  await page.locator('button[aria-label="Options for Workshop M1"]').click()
  await page.getByRole('menuitem', { name: /^Share/ }).click()
  await expect(page.getByTestId('share-owner')).toBeVisible()
}

test('the sheet lists the owner, four people with a role box each, one pending invite and the link off', async ({ page, account }) => {
  await openSheet(page, account)
  const sheet = page.getByTestId('share-sheet')
  await expect(sheet.getByRole('heading', { name: 'Share Workshop M1' })).toBeVisible()
  await expect(sheet).toContainText('People · 4')
  await expect(sheet).toContainText('Pending invites · 1')
  await expect(page.getByTestId('share-level-s1')).toHaveValue('manage')
  await expect(page.getByTestId('share-level-s2')).toHaveValue('print')
  await expect(page.getByTestId('share-level-s3')).toHaveValue('view')
  await expect(page.getByTestId('share-invite-i1')).toContainText('Can print · invited 2 days ago')
  await expect(page.getByTestId('share-link-state')).toHaveText('Anyone with the link · off')
  await expect(page.getByTestId('share-link-why')).toContainText('named people only')
  await expect(page.getByTestId('share-link-switch')).toBeDisabled()
  await expect(sheet).toContainText('Can view sees status and the camera.')
  // The storyboard has no Remove button on a row: the role box carries it.
  await expect(sheet.getByRole('button', { name: /^Remove/ })).toHaveCount(0)
})

test('a role is changed, a person is taken off from the role box, and an invite is resent then cancelled', async ({ page, account }) => {
  await openSheet(page, account)
  await page.getByTestId('share-level-s3').selectOption('print')
  await expect(page.getByTestId('share-message')).toContainText('Priya Example: can print now.')
  expect(account.changes.some(c => c.call.startsWith(`POST /v1/printers/${PID}/shares`) && (c.body as { role?: string }).role === 'operator')).toBe(true)

  await page.getByTestId('share-level-s4').selectOption('remove')
  await expect(page.getByTestId('share-sheet')).toContainText('People · 3')
  await expect(page.getByTestId('share-person-s4')).toHaveCount(0)
  expect(account.changes.some(c => c.call === `DELETE /v1/printers/${PID}/shares/s4`)).toBe(true)

  await page.getByTestId('share-resend-i1').click()
  await expect(page.getByTestId('share-message')).toContainText('Invitation sent again to workshop@example.com')
  await page.getByTestId('share-cancel-i1').click()
  await expect(page.getByTestId('share-sheet')).not.toContainText('Pending invites')
})

test('inviting by email at Can print adds a pending invite', async ({ page, account }, info: TestInfo) => {
  await openSheet(page, account)
  await page.getByTestId('share-email').fill('new@example.com')
  await page.getByTestId('share-invite').click()
  await expect(page.getByTestId('share-message')).toContainText('Invitation sent to new@example.com')
  await expect(page.getByTestId('share-sheet')).toContainText('Pending invites · 2')
  for (const theme of ['dark', 'light'] as Theme[]) {
    await useAppearance(page, theme)
    await page.reload()
    await ready(page)
    await page.locator('button[aria-label="Options for Workshop M1"]').click()
    await page.getByRole('menuitem', { name: /^Share/ }).click()
    await expect(page.getByTestId('share-owner')).toBeVisible()
    await expect(page.locator(`.v-application.theme--${theme}`)).toBeVisible()
    await page.waitForTimeout(350)
    const body = await page.screenshot()
    await info.attach(`share-2-20-${info.project.name}-${theme}.png`, { body, contentType: 'image/png' })
    if (process.env.E2E_SHOTS_DIR) writeFileSync(`${process.env.E2E_SHOTS_DIR}/share-2-20-${info.project.name}-${theme}.png`, body)
  }
})
