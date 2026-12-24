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

/** Small phones upright and turned, a tablet, and computer windows, two of them low. */
const SIZES = [[320, 568], [390, 844], [568, 320], [844, 390], [768, 1024], [1280, 420], [1440, 900]] as const

for (const view of ['cards', 'list']) {
  test(`${view}: Emergency stop is wholly on the screen as each menu opens, wherever its dots are`, async ({ page }) => {
    test.setTimeout(240_000)
    await threeNearby(page, view)
    const off: string[] = []
    let looked = 0
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(500)
      // The page's own printer has the longest menu.
      for (const name of ['Boxwood', ...NEARBY.map(p => p.name)]) {
        const dots = opener(page, name).first()
        for (const edge of ['in view', 'at the bottom', 'at the top'] as const) {
          await dots.scrollIntoViewIfNeeded()
          await dots.evaluate((el, edge) => {
            const r = el.getBoundingClientRect()
            if (edge === 'at the bottom') window.scrollBy(0, r.bottom - window.innerHeight + 4)
            if (edge === 'at the top') window.scrollBy(0, r.top - 72)
          }, edge)
          // Only dots a person can press: not under the top bar, nor under a phone's tabs.
          const free = await dots.evaluate(el => {
            const r = el.getBoundingClientRect()
            return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? [r.x + r.width / 2, r.y + r.height / 2] : null
          })
          if (!free) continue
          await page.mouse.click(free[0], free[1])
          await expect(entry(page)).toBeVisible()
          await page.waitForTimeout(550)
          const seen = await entry(page).evaluate(el => {
            const r = el.getBoundingClientRect()
            const hit = [[3, 3], [r.width - 3, 3], [r.width / 2, r.height / 2], [3, r.height - 3], [r.width - 3, r.height - 3]]
              .every(([x, y]) => el.contains(document.elementFromPoint(r.x + x, r.y + y)))
            const whole = r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth
            return { ok: whole && hit, at: [r.left, r.top, r.right, r.bottom].map(Math.round).join() }
          })
          looked++
          if (!seen.ok) off.push(`${width}x${height} ${name} ${edge}: ${seen.at}`)
          await page.keyboard.press('Escape')
          await expect(entry(page)).toHaveCount(0)
        }
      }
    }
    expect(off, `of ${looked} menus`).toEqual([])
    expect(looked).toBeGreaterThan(SIZES.length * 4)
  })
}
