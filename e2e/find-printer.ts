import { expect, type Page } from '@playwright/test'

/**
 * "Scan for printers" lives in Find printer now (frames 2.1c, 2.14): the link opens it, Scan for
 * printers (check 4) runs the scan, and the popup is closed so the results behind it can be used.
 */
export async function scanFromFind (page: Page) {
  await page.getByTestId('dont-see-printer').click()
  await page.getByTestId('find-printer-dialog').getByTestId('find-scan').click()
  await expect(page.getByTestId('find-printer-dialog')).toHaveCount(0)
}

/**
 * "Don't see your printer?" is the way into a Bluetooth search (frames 2.1c to 2.1g): the
 * link opens Find printer, Search over Bluetooth opens the browser's chooser, and the popup
 * is closed so the page behind it can be used. Specs that used to start a Bluetooth search
 * from the header's Add printer sheet call this instead. The search runs 12 s before it offers
 * the Bluetooth button, so the page clock is moved on rather than waited out.
 */
export async function searchOverBluetoothFromFind (page: Page) {
  await page.clock.install()
  await page.getByTestId('dont-see-printer').click()
  const dialog = page.getByTestId('find-printer-dialog')
  await page.clock.runFor(12_000)
  await dialog.getByTestId('find-search-bt').click()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
}
