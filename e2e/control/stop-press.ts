import { expect, type Locator, type Page } from '@playwright/test'

/** The emergency stop in a printer page's top bar, beside the bell (KAN-13215). */
export const headerStop = (page: Page) => page.locator('[data-tid="header-stop"]:visible').first()

/** One press stops. */
export async function pressStop (page: Page) {
  await headerStop(page).click()
}

/** The header's stop where the page has one; else the first stop on show by its shared name, `estop`. */
export async function stopTarget (page: Page): Promise<Locator> {
  const header = page.locator('[data-tid="header-stop"]:visible')
  const named = page.locator('[data-tid="estop"]:visible')
  // Chosen once one of them shows: a page still loading has neither.
  await header.or(named).first().waitFor()
  return await header.count() > 0 ? header.first() : named.first()
}

const noSize = (stop: Locator) => `the stop has no size on screen: ${stop}`

/** The stop's box. A stop with none is an error: a zero box would measure the page's top-left corner. */
export async function stopBox (page: Page) {
  const stop = await stopTarget(page)
  const box = await stop.boundingBox()
  if (!box || !box.width || !box.height) throw new Error(noSize(stop))
  return box
}

/** Whether a press at the middle of the stop lands on it, with nothing around it dimmed or shut off. */
export async function stopOnTop (page: Page): Promise<boolean> {
  const stop = await stopTarget(page)
  return stop.evaluate((el, message) => {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) throw new Error(message)
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) &&
      !el.closest('[inert], [aria-hidden="true"]')
  }, noSize(stop))
}

/** One press of the mouse at the middle of the stop, once it is on top: nothing is scrolled or waited for after that. */
export async function pressStopOnTop (page: Page) {
  await expect.poll(() => stopOnTop(page)).toBe(true)
  const box = await stopBox(page)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

/**
 * Waits until every menu on the page has either settled open (no transition under way, and the same box and opacity two
 * animation frames apart) or is gone. A menu that is still fading in or out matches `:visible`, so whether to open it again
 * may only be decided after this.
 */
export async function menuSettled (page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const shown = () => [...document.querySelectorAll<HTMLElement>('.v-menu__content')]
      .filter(el => el.isConnected && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0)
    const menus = shown()
    if (!menus.length) return true
    const moving = (el: HTMLElement) => /-(enter|leave)(-active|-to)?(\s|$)/.test(el.className) ||
      el.getAnimations().some(animation => animation.playState === 'running')
    if (menus.some(moving)) return false
    const look = () => shown().map(el => {
      const r = el.getBoundingClientRect()
      return `${r.x},${r.y},${r.width},${r.height},${getComputedStyle(el).opacity}`
    }).join('|')
    const before = look()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return before === look()
  })).toBe(true)
}
