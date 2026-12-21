import type { Page } from '@playwright/test'

/**
 * Sets light or dark the way a person does since the bar lost its switch (KAN-9888): from the account menu's
 * Theme pill. Opens whichever menu the bar shows (signed in or out) and leaves it closed again.
 */
export async function chooseTheme (page: Page, mode: 'light' | 'dark' | 'auto') {
  await page.locator('[data-tid="account"]:visible, [data-tid="topbar-more"]:visible').first().click()
  const settings = page.getByTestId('account-settings')
  const choice = page.getByTestId(`menu-theme-${mode}`)
  // Printer-hosted pages still show the theme controls directly.
  await settings.or(choice).first().waitFor({ state: 'visible' })
  if (await settings.isVisible()) await settings.click()
  await choice.click()
  await page.keyboard.press('Escape')
  await choice.waitFor({ state: 'hidden' })
}
