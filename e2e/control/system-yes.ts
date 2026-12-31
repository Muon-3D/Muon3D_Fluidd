import { expect, type Page } from '@playwright/test'

/**
 * The System page's yes, pressed once, as a person presses it (KAN-15204). The yes takes nothing for 600 ms after its
 * question appears or after it has moved, and it looks not ready (aria-disabled) for as long. So this waits until it looks
 * ready, then presses once. That press is taken: the question goes. A press that is lost fails here.
 */
export async function pressSystemYes (page: Page) {
  const question = page.getByTestId('system-question')
  const yes = question.getByTestId('system-question-yes')
  await expect(yes).toBeVisible()
  await yes.scrollIntoViewIfNeeded()
  await expect(yes).toHaveAttribute('aria-disabled', 'false')
  await yes.click()
  await expect(question, 'the first press on a ready yes is taken').toHaveCount(0)
}
