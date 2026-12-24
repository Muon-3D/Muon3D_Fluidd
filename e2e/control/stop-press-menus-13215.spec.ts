/**
 * KAN-13215 with KAN-13583: Emergency stop in a printer's menu goes as the mouse goes down, to the printer it names, also
 * where the list puts another printer in that place before the button is up again. The release presses nothing.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { NEARBY, threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })

/** Pressed: the first of the three, so that turned round another one is in its place. */
const ASH = NEARBY[0]

const opener = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^(More actions for|Options for) ${name}$`) })
const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })
const notice = (page: Page) => page.getByTestId('stop-notice')

/** The names on the page, in the order they are drawn. */
const order = (page: Page) => page.getByRole('button', { name: /^(More actions for|Options for) (Ash|Birch|Cedar) M1$/ })
  .evaluateAll(all => all.map(el => el.getAttribute('aria-label')!.replace(/^(More actions for|Options for) /, '')))

/** The list as Control found it, turned round: another printer is where each one was. */
async function turnRound (page: Page) {
  const before = await order(page)
  await page.evaluate(async () => {
    const { discoveryState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
    discoveryState.found = [...discoveryState.found].reverse()
    discoveryState.cloud = [...discoveryState.cloud].reverse()
  })
  await expect.poll(() => order(page)).toEqual(before.reverse())
}

async function openMenu (page: Page) {
  await opener(page, ASH.name).first().scrollIntoViewIfNeeded()
  await opener(page, ASH.name).first().click()
  await expect(entry(page)).toBeVisible()
  // Past what a second press of a double click is taken for.
  await page.waitForTimeout(600)
}

for (const view of ['cards', 'list']) {
  test(`${view}: the press goes as the button goes down, to that printer only, though the list changes under it`, async ({ page }) => {
    const { sent } = await threeNearby(page, view)
    await openMenu(page)
    const at = page.url()
    const box = (await entry(page).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await expect(notice(page)).toContainText('Ash M1')
    await expect.poll(() => sent.length, { message: 'sent before the release' }).toBeGreaterThan(0)
    await turnRound(page)
    await page.waitForTimeout(400)
    const before = sent.length
    await page.mouse.up()
    await page.waitForTimeout(800)
    expect(sent.length, 'the release sends nothing more').toBe(before)
    expect([...new Set(sent)]).toEqual([ASH.at])
    await expect(notice(page)).toContainText('Ash M1 stopped.')
    expect(page.url(), 'and opens nothing').toBe(at)
  })

  test(`${view}: the list changes while the menu is open: its entry stays that printer's`, async ({ page }) => {
    const { sent } = await threeNearby(page, view)
    await openMenu(page)
    await turnRound(page)
    await expect(entry(page)).toHaveAccessibleName(/Ash M1/)
    await entry(page).click()
    await expect(notice(page)).toContainText('Ash M1 stopped.')
    expect([...new Set(sent)]).toEqual([ASH.at])
  })
}
