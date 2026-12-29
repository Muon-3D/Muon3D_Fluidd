import type { Locator, Page } from '@playwright/test'
import { expect, ready, test } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'
import { NEARBY, threeNearby } from './three-nearby'

test.use({ serviceWorkers: 'block' })
test.skip(({ isMobile }) => !isMobile, 'phone with the keyboard up')

const sizes = [[568, 160], [667, 188], [740, 180], [844, 195], [932, 215]]

async function enlarge (page: Page) {
  await page.addStyleTag({
    content: `
      html { font-size: 150% !important; }
      .stop-notice { font-size: 22.5px !important; }
      .stop-notice .cbtn, .menu-estop__title, .home-card-menu__label,
      .acct-menu__stop, .stop-menu__title, .command-bar__row { font-size: 21px !important; }
    `
  })
  await page.evaluate(async () => { await document.fonts.ready })
}

// The bounding box alone misses a clipped row or a notice covering one edge.
async function whole (target: Locator, minimum = 44) {
  await expect.poll(() => target.evaluate((el, min) => {
    const r = el.getBoundingClientRect()
    const view = window.visualViewport!
    const inside = r.left >= view.offsetLeft - 0.5 && r.top >= view.offsetTop - 0.5 &&
      r.right <= view.offsetLeft + view.width + 0.5 && r.bottom <= view.offsetTop + view.height + 0.5
    const hit = [r.top + 1, r.top + r.height / 2, r.bottom - 1]
      .every(y => el.contains(document.elementFromPoint(r.left + r.width / 2, y)))
    return { inside, hit, size: r.width >= min && r.height >= min }
  }, minimum), { message: String(target) }).toEqual({ inside: true, hit: true, size: true })
}

for (const [width, height] of sizes) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } })

    test.describe('printers', () => {
      test.use({ signedIn: true })
      for (const view of ['cards', 'list']) {
        test(`${view} takes a tap with and without the previous notice`, async ({ page }) => {
          const { sent } = await threeNearby(page, view)
          const dots = page.locator(`.printer-more[aria-label$=" ${NEARBY[1].name}"]:visible`).first()
          const stop = page.getByRole('menuitem', { name: /^Emergency stop/ })
          const notice = page.getByTestId('stop-notice')
          await expect(notice).toHaveCount(0)
          await dots.tap()
          await whole(stop)
          await enlarge(page)
          await whole(stop)
          // Check the budget against the rendered row, including the actual list insets.
          const padded = await stop.evaluate(el => {
            const list = getComputedStyle(el.closest('.v-list')!)
            return el.getBoundingClientRect().height + parseFloat(getComputedStyle(el).marginBottom) +
              parseFloat(list.paddingTop) + parseFloat(list.paddingBottom)
          })
          expect(padded).toBeLessThanOrEqual(111)
          await stop.tap()
          await expect(notice).toContainText(`${NEARBY[1].name} stopped.`)
          const previous = sent.length
          expect(previous).toBeGreaterThan(0)
          await expect(stop).toBeHidden()
          // Reopen by key while the full notice occupies the short screen.
          await dots.press('Enter')
          await whole(stop)
          await expect(notice).toBeVisible()
          await stop.tap()
          await expect.poll(() => sent.length).toBeGreaterThan(previous)
          expect([...new Set(sent)]).toEqual([NEARBY[1].at])
        })
      }
    })

    test('account menu stays above the previous notice', async ({ page }) => {
      const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      printer.state.answers['printer.emergency_stop'] = 'ok'
      await page.goto('/settings/appearance')
      await ready(page)
      const dots = page.locator('.app-header [data-stop-menu]:visible')
      const panel = page.locator('.menuable__content__active:visible')
      const stop = panel.getByTestId('estop')
      await dots.tap()
      await whole(stop)
      await stop.tap()
      await expect(page.getByTestId('stop-notice')).toBeVisible()
      await enlarge(page)
      await dots.tap()
      await whole(stop)
      await expect(page.getByTestId('stop-notice')).toBeVisible()
      // At an exact fit the previous clearance returns, even with the menu open.
      const bar = (await page.locator('.app-header').boundingBox())!.height
      const fits = bar + 56 + 111
      for (const h of [height, fits - 1, fits]) {
        await page.setViewportSize({ width, height: h })
        await expect.poll(async () => (await panel.boundingBox())?.y).toBe(h < fits ? bar : bar + 56)
        await whole(stop)
      }
    })

    test('search and switcher leave the header stop clear', async ({ page, open }) => {
      const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
      printer.state.dropOn['printer.emergency_stop'] = true
      await page.route('**/printer/emergency_stop*', route => route.abort())
      await open('/wifi')
      const stop = headerStop(page)
      await stop.tap()
      await expect(page.getByTestId('stop-try-again')).toBeVisible()
      await enlarge(page)
      await page.getByTestId('printer-switch').first().tap()
      const find = page.getByTestId('find-printer')
      await whole(find, 1)
      await expect(page.getByTestId('stop-notice')).toBeVisible()
      await whole(stop)
      await page.keyboard.press('Escape')
      await expect(find).toBeHidden()
      await page.keyboard.press('Control+k')
      const input = page.getByTestId('command-bar').locator('input')
      await whole(input, 1)
      await input.fill('Emergency stop')
      const row = page.getByTestId('command-estop')
      await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await whole(row, 38)
      await whole(stop)
      await expect(page.getByTestId('stop-notice')).toBeVisible()
    })
  })
}
