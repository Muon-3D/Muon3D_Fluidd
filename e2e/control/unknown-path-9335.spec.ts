/**
 * KAN-9335: an unknown top-level path (/printers, /nowhere) is a plain not-found page with a way back to
 * All printers. It was read as a printer id and showed the printer-unreachable card ("Can't reach ...").
 * (A name ending in a dash and four characters, like /no-such-page, has a printer's shape and is treated as one.)
 */
import { test, expect, ready } from '../fixtures'

for (const path of ['/printers', '/nowhere']) {
  test(`${path} shows not-found, not the printer error`, async ({ page }) => {
    await page.goto(path)
    await ready(page)
    await expect(page.getByText('404 Not Found')).toBeVisible()
    const link = page.getByRole('link', { name: 'All printers' }).or(page.getByRole('button', { name: 'All printers' }))
    await expect(link.first()).toBeVisible()
    await expect(page.getByText(/Can't reach/)).toHaveCount(0)
    await link.first().click()
    await expect(page).toHaveURL(/\/$/)
  })
}
