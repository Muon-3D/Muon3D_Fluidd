import { expect, test } from '@playwright/test'
import { setupPrinter } from '../control/setup-printer'
import { checkKeyName, checkMaskedKey } from '../control/wifi-field'

// The console's /setup opens the printer finder. Exercise the built printer page on its own origin.
test.use({ serviceWorkers: 'block', testIdAttribute: 'data-tid' })

test('the printer masks a typed Wi-Fi key and discards it on navigation', async ({ page }) => {
  await setupPrinter(page)
  await page.goto('https://printer.test/setup')
  await page.getByTestId('setup-start').click()
  const row = page.getByTestId('wifi-HomeWiFi')
  await row.click()
  const input = page.getByTestId('wifi-key')
  const eye = page.getByRole('button', { name: 'Show password' })
  await input.fill('example-join-key')
  await checkMaskedKey(input)
  await expect(eye).toHaveAttribute('aria-pressed', 'false')
  await eye.click()
  await expect(eye).toHaveAttribute('aria-pressed', 'true')
  await checkKeyName(input, 'shown')
  await expect(input).toHaveCSS('-webkit-text-security', 'none')
  await expect(input).toHaveValue('example-join-key')
  await eye.click()
  await checkMaskedKey(input)

  await page.goto('https://printer.test/stand-in')
  await page.goBack()
  await row.click()
  await expect(input).toHaveValue('')
  await checkMaskedKey(input)
})
