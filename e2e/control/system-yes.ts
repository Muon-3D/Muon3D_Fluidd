import { expect, type Page } from '@playwright/test'

/** Longer than the 600 ms the System page's yes takes nothing for (YES_WAITS_MS). */
const LONGER_THAN_THE_WAIT = 700

/**
 * The System page's yes, pressed as a person presses it (KAN-15204). The yes takes nothing for 600 ms after the question
 * appears or after the yes has moved. When the page drawn around a question moves it, the page sees that only at the
 * press, so the first press can be the one that is not taken, and nothing on the screen changes. A person presses again.
 * So this presses once more only while the same question still stands, and each press comes after the yes has stood still
 * for longer than the wait. Never sooner: the wait itself is kept. A press that is taken but sends nothing is not pressed
 * again, so the caller sees it.
 */
export async function pressSystemYes (page: Page) {
  const question = page.getByTestId('system-question')
  const yes = question.getByTestId('system-question-yes')
  const title = question.locator('#system-question-title')
  await expect(yes).toBeVisible()
  const asked = await title.textContent()
  for (let press = 0; press < 2; press++) {
    // Another question is read first, by the test, never answered here.
    expect(await title.textContent(), 'the same question still stands').toBe(asked)
    await yes.scrollIntoViewIfNeeded()
    await standsStill(page)
    await yes.click()
    const taken = await expect(question).toHaveCount(0, { timeout: 1000 }).then(() => true, () => false)
    if (taken) return
  }
  throw new Error('The System page took neither press of its yes')
}

/** The yes's middle has not moved for longer than the wait. */
async function standsStill (page: Page) {
  await expect.poll(() => page.evaluate(async (ms) => {
    const middle = () => {
      const box = document.querySelector('[data-tid="system-question-yes"]')?.getBoundingClientRect()
      return box ? `${Math.round(box.left + box.width / 2)} ${Math.round(box.top + box.height / 2)}` : null
    }
    const before = middle()
    await new Promise(resolve => setTimeout(resolve, ms))
    return before !== null && before === middle()
  }, LONGER_THAN_THE_WAIT), { message: 'the yes stands still', timeout: 20_000 }).toBe(true)
}
