import { expect, type Page } from '@playwright/test'

/**
 * Every printer's card or row stands still: a printer that is still being found, or read, is drawn anew as it goes to
 * another section (KAN-13615), and a menu open on it closes. The three dots are taken after that, and pressed once: a
 * test that presses again would hide a press that was lost.
 */
export async function cardsStill (page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const dots = () => [...document.querySelectorAll('.printer-more')]
    const before = dots()
    await new Promise(resolve => setTimeout(resolve, 1500))
    const after = dots()
    return before.length > 0 && before.length === after.length && before.every((el, i) => el === after[i])
  }), { message: 'the cards stand still', timeout: 30_000 }).toBe(true)
}
