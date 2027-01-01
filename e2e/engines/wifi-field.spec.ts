import { expect, test } from '@playwright/test'
import { setupPrinter } from '../control/setup-printer'
import { checkKeyName, checkMaskedKey } from '../control/wifi-field'

// The console's /setup opens the printer finder. Exercise the built printer page on its own origin.
test.use({ serviceWorkers: 'block', testIdAttribute: 'data-tid' })

test('the printer masks a typed Wi-Fi key and discards it on navigation', async ({ page, browserName }) => {
  await setupPrinter(page)
  await page.goto('https://printer.test/setup')
  await page.getByTestId('setup-start').click()
  const row = page.getByTestId('wifi-HomeWiFi')
  await row.click()
  const input = page.getByTestId('wifi-key')
  const eye = page.getByRole('button', { name: 'Show password' })
  await input.fill('example-join-key')
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(4, 4))
  await checkMaskedKey(input)
  // Playwright's ariaSnapshot reads input.value directly. Chromium also exposes its native accessibility tree.
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page)
    const { nodes } = await session.send('Accessibility.getFullAXTree')
    await session.detach()
    const name = await input.getAttribute('aria-label')
    const field = nodes.find(node => node.name?.value === name && node.role?.value === 'textbox')
    expect(field).toBeDefined()
    expect(field?.value?.value ?? '').not.toContain('example-join-key')
  }
  await expect(eye).toHaveAttribute('aria-pressed', 'false')
  await eye.click()
  await expect(eye).toHaveAttribute('aria-pressed', 'true')
  await checkKeyName(input, 'shown')
  await expect(input).toHaveValue('example-join-key')
  // The eye takes neither the focus nor the place of the cursor.
  await expect(input).toBeFocused()
  await page.keyboard.type('Z')
  await expect(input).toHaveValue('examZple-join-key')
  await eye.click()
  await checkMaskedKey(input)
  await expect(input).toBeFocused()
  await page.keyboard.type('Y')
  await expect(input).toHaveValue('examZYple-join-key')

  await page.goto('https://printer.test/stand-in')
  await page.goBack()
  await row.click()
  await expect(input).toHaveValue('')
  await checkMaskedKey(input)
})
