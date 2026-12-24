/**
 * KAN-13615: printers report in one after the other and move between the page's lists: nearby, then the account's, then
 * offline. On a slow computer or phone that goes on while somebody presses a printer's three dots. The press opens that
 * printer's menu, the menu stays open and stays that printer's, its stop reaches that printer only, and the page takes the
 * new order when nobody is pressing any more.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { NEARBY, threeNearby } from './three-nearby'
import { intoView } from './cards-still'

test.use({ serviceWorkers: 'block', signedIn: true })

const BIRCH = NEARBY[1]
const dots = (page: Page) => page.getByRole('button', { name: new RegExp(`^(More actions for|Options for) ${BIRCH.name}$`) }).first()
const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })

/** The account has these of the three by now, `offline` ones gone: each goes to the list it belongs in, one at a time. */
const reportIn = (page: Page, names: string[], offline: string[] = []) => page.evaluate(async ({ names, offline, all }) => {
  const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
  for (const name of names) {
    const { id } = all.find(p => p.name === name)!
    const online = !offline.includes(name)
    const printer = { id, name, online, model: 'M1', state: online ? 'idle' : null, role: 'owner', last_seen_at: null }
    cloudState.printers = [...cloudState.printers.filter((p: { id: string }) => p.id !== id), printer]
    await new Promise(resolve => setTimeout(resolve, 60))
  }
}, { names, offline, all: NEARBY })

/** The list each of the three is drawn in, by its heading. */
const where = (page: Page) => page.evaluate(all => Object.fromEntries(all.map(name => {
  const button = [...document.querySelectorAll('.printer-more')].find(b => b.getAttribute('aria-label')?.endsWith(` ${name}`))
  return [name, button?.closest('section')?.querySelector('h2')?.textContent?.trim() ?? null]
})), NEARBY.map(p => p.name))

for (const view of ['cards', 'list']) {
  for (const how of ['finger', 'mouse'] as const) {
    test(`${view}, by ${how === 'finger' ? 'a finger' : 'the mouse'}, on a slow page: the printers move while one is pressed, and it stays that one's press`, async ({ page, isMobile }) => {
      test.skip(how === 'finger' && !isMobile, 'a phone\'s')
      test.setTimeout(150_000)
      const { sent } = await threeNearby(page, view)
      const before = await where(page)
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
      await intoView(dots(page))
      const box = (await dots(page).boundingBox())!
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      const down = () => how === 'finger'
        ? cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
        : page.mouse.move(at.x, at.y).then(() => page.mouse.down())
      const up = () => how === 'finger' ? cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) : page.mouse.up()

      await down()
      await reportIn(page, ['Ash M1', 'Birch M1'])
      expect(await where(page), 'nothing moves under a press').toEqual(before)
      await up()
      await expect(entry(page), 'one press opens the menu').toBeVisible()
      await expect(entry(page)).toHaveAccessibleName(new RegExp(BIRCH.name))

      // Open, it stays: Cedar comes into the account, Ash and Birch drop out of reach, and all are read again.
      await reportIn(page, ['Cedar M1', 'Ash M1', 'Birch M1'], ['Ash M1', 'Birch M1'])
      await page.waitForTimeout(1500)
      await expect(entry(page)).toHaveAccessibleName(new RegExp(BIRCH.name))
      expect(await where(page)).toEqual(before)
      const stop = (await entry(page).boundingBox())!
      const middle = { x: stop.x + stop.width / 2, y: stop.y + stop.height / 2 }
      if (how === 'finger') {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [middle] })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      } else await page.mouse.click(middle.x, middle.y)
      await expect.poll(() => [...new Set(sent)]).toEqual([BIRCH.at])

      // Nobody presses any more: the page takes the order as it is by now.
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
      await expect.poll(async () => (await where(page))['Cedar M1']).not.toBe(before['Cedar M1'])
      await page.waitForTimeout(500)
      expect([...new Set(sent)]).toEqual([BIRCH.at])
    })
  }
}
