import type { Page } from '@playwright/test'

/**
 * Sets light or dark the way a person does since the bar lost its switch (KAN-9888): from the account menu's
 * Theme pill. Opens whichever menu the bar shows (signed in or out) and leaves it closed again.
 */
export async function chooseTheme (page: Page, mode: 'light' | 'dark' | 'auto') {
  await page.locator('[data-tid="account"]:visible, [data-tid="topbar-more"]:visible').first().click()
  const settings = page.getByTestId('account-settings')
  if (await settings.count()) await settings.click()
  await page.getByTestId(`menu-theme-${mode}`).click()
  await page.keyboard.press('Escape')
  await page.getByTestId(`menu-theme-${mode}`).waitFor({ state: 'hidden' })
}
