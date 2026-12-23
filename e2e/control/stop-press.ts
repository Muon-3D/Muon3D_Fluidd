import type { Locator, Page } from '@playwright/test'

/**
 * The three-dot menu in a printer page's top bar, which holds the emergency stop (KAN-13126): its own, or, signed out on
 * a computer, the account rows'.
 */
export const stopMenu = (page: Page) => page.locator('[data-stop-menu]:visible').first()

/** "Emergency stop" in the menu that is open. */
export const stopEntry = (page: Page): Locator => page.locator('[data-tid="estop"]:visible')

/** Opens the menu and presses Emergency stop. */
export async function pressStop (page: Page) {
  await stopMenu(page).click()
  await stopEntry(page).click()
}
