import type { Page } from '@playwright/test'

/** The emergency stop in a printer page's top bar, beside the bell (KAN-13215). */
export const headerStop = (page: Page) => page.locator('[data-tid="header-stop"]:visible').first()

/** One press stops. */
export async function pressStop (page: Page) {
  await headerStop(page).click()
}
