import type { Page } from '@playwright/test'

export async function printerCommand (page: Page, label: 'Add a printer' | 'Scan for printers') {
  await page.getByTestId('command-bar-open').click()
  await page.getByTestId('command-bar').locator('input').fill(label)
  await page.getByTestId(label === 'Add a printer' ? 'command-add-printer' : 'command-scan-printers').click()
}
