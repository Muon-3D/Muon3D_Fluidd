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

test.describe('with printers of an account around it', () => {
  test.use({ signedIn: true })

  for (const view of ['cards', 'list']) {
    test(`${view}: a second press on the stop in a hurry opens nothing that lay under the menu`, async ({ page, account }) => {
      account.printers = ['Alder', 'Elm', 'Hazel', 'Linden', 'Oak', 'Rowan'].map((name, i) => ({ id: `${i + 1}`.repeat(8), name: `${name} M1`, online: true, model: 'M1', state: 'idle', role: 'owner' }) as never)
      await page.route('**/v1/printers/*/access', route => route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, json: {} }))
      await threeNearby(page, view)
      const at = page.url()
      for (const gap of [60, 200, 380]) {
        await opener(page, 'Elm M1').first().click()
        await expect(entry(page)).toBeVisible()
        await page.waitForTimeout(600)
        const box = (await entry(page).boundingBox())!
        await page.mouse.click(box.x + 30, box.y + box.height / 2)
        await page.waitForTimeout(gap)
        await page.mouse.click(box.x + 30, box.y + box.height / 2)
        await page.waitForTimeout(800)
        expect(page.url(), `${gap} ms`).toBe(at)
        await expect(entry(page), `${gap} ms`).toHaveCount(0)
      }
    })
  }
})

test('list: a menu that is closing takes no press', async ({ page }) => {
  await threeNearby(page, 'list')
  await openMenu(page)
  const seen = await entry(page).evaluate(async el => {
    const menu = el.closest<HTMLElement>('.v-menu__content')!
    const dots = [...document.querySelectorAll<HTMLElement>('.printer-more')].find(d => d.getAttribute('aria-expanded') === 'true')!
    dots.click()
    const seen: string[] = []
    for (let i = 0; i < 40; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      if (menu.classList.contains('fade-transition-leave-active')) seen.push(getComputedStyle(menu).pointerEvents)
    }
    return seen
  })
  expect(seen.length).toBeGreaterThan(2)
  expect([...new Set(seen)]).toEqual(['none'])
})

test('cards: the three dots show without a pointer over the card', async ({ page }) => {
  await threeNearby(page, 'cards')
  await page.mouse.move(1, 1)
  await page.waitForTimeout(400)
  const shown = await page.locator('.hcard__more').evaluateAll(all => all.map(el => getComputedStyle(el).opacity))
  expect(shown.length).toBeGreaterThan(2)
  expect([...new Set(shown)]).toEqual(['1'])
})
