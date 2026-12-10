/**
 * KAN-9484, frames 2.22c, 2.22e, 2.22g and 2.22h: what a reset printer says to
 * the account that had it. The console's `resets` (KAN-9466) is faked
 * (`account.resets`); the printer's set-up is faked (./setup-printer.ts). No
 * printer is touched.
 */
import type { Page } from '@playwright/test'
import { expect, ready, test } from '../fixtures'
import { NEW_PRINTER, useNearbyPrinters } from '../fakes/blePair'
import { setupPrinter } from './setup-printer'

test.use({ signedIn: true, serviceWorkers: 'block' })

const NEWT = 'a1b2c3d4'.repeat(8)
const RESET_AT = Math.floor(Date.now() / 1000) - 3600
const note = (id = NEWT) => ({ printer_id: id, prev_name: 'Newt', reset_at: RESET_AT, was_reset: true as const })

const cloudPrinter = (id: string, name: string) => ({
  id, name, model: 'M1', version: '1.0.0', linked_at: 1_700_000_000, last_seen: Math.floor(Date.now() / 1000), online: false, online_since: null, role: 'operator'
})

/** The printer answers /server/muon/identity as the one at /printers/new/8987. */
const identity = (page: Page, endpointId = NEWT) =>
  page.route('**/server/muon/identity', route => route.fulfill({ json: { result: { suffix: '8987', endpoint_id: endpointId } } }))

test.describe('2.22g: the set-up page of a printer that was yours', () => {
  test('shows who it was, and the old name is not offered at Name it', async ({ page, account }) => {
    account.resets = [note()]
    const printer = await setupPrinter(page)
    printer.state.steps.name.value = 'Newt'
    await identity(page)
    await page.goto('/printers/new/8987')
    await ready(page)
    const banner = page.getByTestId('reset-banner')
    await expect(banner).toContainText('This was Newt.')
    await expect(banner).toContainText('so its name, Wi-Fi and files were cleared')
    await expect(banner).toContainText('Only you and people it was shared with can see this.')
    await page.getByTestId('new-printer-start').click()
    await page.getByTestId('wifi-HomeWiFi').click()
    await page.getByTestId('wifi-password').fill('correct horse battery staple')
    await page.getByTestId('wifi-connect').click()
    await page.getByTestId('join-continue').click()
    await expect(page.getByTestId('name-field')).toHaveValue('')
  })

  test('without the console field, with another printer, or when the printer does not say who it is, nothing shows', async ({ page, account }) => {
    await setupPrinter(page)
    await identity(page)
    // Flag not live: a console from before the notes.
    await page.goto('/printers/new/8987')
    await ready(page)
    await expect(page.getByTestId('new-printer-start')).toBeVisible()
    await expect(page.getByTestId('reset-banner')).toHaveCount(0)
    // A note for another printer.
    account.resets = [note('f'.repeat(64))]
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('reset-banner')).toHaveCount(0)
    // The right note, a printer that does not answer with an id.
    account.resets = [note()]
    await page.unroute('**/server/muon/identity')
    await page.route('**/server/muon/identity', route => route.fulfill({ json: { result: { suffix: '8987' } } }))
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('new-printer-start')).toBeVisible()
    await expect(page.getByTestId('reset-banner')).toHaveCount(0)
  })
})

test.describe('2.22e: the old card', () => {
  test('lists a printer that was reset, and Forget can be undone', async ({ page, account }) => {
    account.resets = [note()]
    await page.goto('/')
    await ready(page)
    const card = page.getByTestId(`reset-card-${NEWT}`)
    await expect(card).toContainText('Newt')
    await expect(card).toContainText('Reset')
    await expect(card).toContainText('no longer in your account')
    await page.getByTestId('reset-forget').click()
    await expect(card).toHaveCount(0)
    await page.getByTestId('reset-undo-button').click()
    await expect(card).toBeVisible()
    expect(account.changes.filter(c => c.call.startsWith('DELETE /v1/me/printers'))).toEqual([])
  })

  test('Forget asks the console to forget the note, and it stays gone', async ({ page, account }) => {
    account.resets = [note()]
    await page.goto('/')
    await ready(page)
    await page.getByTestId('reset-forget').click()
    await expect.poll(() => account.changes.map(c => c.call), { timeout: 15_000 }).toContain(`DELETE /v1/me/printers/${NEWT}/reset`)
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('reset-printers')).toBeAttached()
    await expect(page.getByTestId(`reset-card-${NEWT}`)).toHaveCount(0)
  })

  test('no card without the console field', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('reset-old-cards')).toHaveCount(0)
  })
})

test.describe('2.22h: after set-up', () => {
  test('a toast, once: Newt was reset and is now Heron', async ({ page, account }) => {
    account.resets = [note()]
    account.printers = [cloudPrinter(NEWT, 'Heron') as never]
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('reset-toast')).toContainText('Newt was reset and is now Heron')
    await expect(page.getByTestId('reset-old-cards')).toHaveCount(0)
    await page.reload()
    await ready(page)
    await expect(page.getByTestId('reset-printers')).toBeAttached()
    await expect(page.getByTestId('reset-toast')).toHaveCount(0)
  })

  test('no toast for an account that never had a note', async ({ page, account }) => {
    account.printers = [cloudPrinter(NEWT, 'Heron') as never]
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('reset-toast')).toHaveCount(0)
  })
})

test.describe('2.22c: the New card', () => {
  test('says "This was Newt." on a New printer that was yours, and nothing on another', async ({ page, account }) => {
    account.resets = [note(NEW_PRINTER.id)]
    await useNearbyPrinters(page, NEW_PRINTER, { advertise: true })
    await page.goto('/')
    await ready(page)
    await page.getByRole('button', { name: 'Look nearby' }).click()
    await expect(page.getByTestId('found-set-up')).toBeVisible()
    await expect(page.getByTestId(`reset-note-${NEW_PRINTER.id}`)).toContainText('This was Newt. Reset')
  })

  test('is plain New to anyone else (2.22d)', async ({ page, account }) => {
    account.resets = [note('f'.repeat(64))]
    await useNearbyPrinters(page, NEW_PRINTER, { advertise: true })
    await page.goto('/')
    await ready(page)
    await page.getByRole('button', { name: 'Look nearby' }).click()
    await expect(page.getByTestId('found-set-up')).toBeVisible()
    await expect(page.locator('[data-tid^="reset-note-"]')).toHaveCount(0)
  })
})
