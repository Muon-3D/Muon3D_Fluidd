/**
 * Journey (KAN-9549): from the list, open a printer and land on its page with its live state shown. Boxwood (the
 * shared mock, mid-print) is the printer; the page reads its print from the mock's status.
 */
import { test, expect } from '../fixtures'
import { openPage } from './helpers'

test('opening Boxwood from the list lands on its page and shows the print that is running', async ({ page }) => {
  await openPage(page)
  const now = page.getByTestId('printing-now')
  await expect(now).toContainText('Boxwood')
  await now.getByText('Boxwood').first().click()
  await expect.poll(() => new URL(page.url()).pathname).toMatch(/^\/boxwood-367a(\/|$)/)
  // Live state: the page is Boxwood's own, and says it is printing.
  await expect(page.getByText(/printing/i).first()).toBeVisible()
})
