/**
 * KAN-13866: while the page has to load again and waits for a stop, its toast stands over none of what a person may need
 * then: the emergency stop, what became of it, Pause and Stop print, and a phone's tabs. Asked as a finger would, by what
 * is on top at the middle of each button, wherever the page is scrolled to.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { headerStop, pressStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

/** Each button of `tids` that can be reached now, not behind the header, the stop's own notice or the tabs, and what is on top of it. */
const onTop = (page: Page, tids: string[]) => page.evaluate(names => {
  const edge = (selector: string, side: 'top' | 'bottom') => document.querySelector(selector)?.getBoundingClientRect()[side]
  const from = edge('.app-header', 'bottom') ?? 0
  const notice = document.querySelector('[data-tid="stop-notice"]')?.getBoundingClientRect()
  const to = Math.min(innerHeight, edge('.app-tab-bar__tabs', 'top') ?? Infinity)
  return names.flatMap(name => [...document.querySelectorAll(`[data-tid="${name}"]`)].flatMap(button => {
    const box = button.getBoundingClientRect()
    const y = box.top + box.height / 2
    if (!box.height || (name !== 'header-stop' && (y < from || y > to))) return []
    const x = box.left + box.width / 2
    if (notice && name !== 'stop-try-again' && name !== 'header-stop' &&
      x >= notice.left && x <= notice.right && y >= notice.top && y <= notice.bottom) return []
    const top = document.elementFromPoint(x, y)
    return [{ name, free: button.contains(top), by: top?.closest('[data-tid]')?.getAttribute('data-tid') ?? top?.className }]
  }))
}, tids)

for (const size of [{ width: 375, height: 667 }, { width: 375, height: 550 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  for (const printing of [true, false]) {
    test(`${size.width} x ${size.height}, ${printing ? 'a running print' : 'no print'}: the toast covers no button that matters`, async ({ page, open, isMobile }) => {
      test.skip(isMobile !== (size.width < 600), 'phone sizes on the phone, the wide one on the computer')
      await page.setViewportSize(size)
      const printer = await usePrinter(page, printing ? {} : PRESETS.idleHomed(), { ticks: false }) // the mock's own state is a running print
      printer.state.dropOn['printer.emergency_stop'] = true
      await page.route(new RegExp(`:${MOCK_PORT}/printer/emergency_stop$`), route => route.abort())
      await open('/')
      await expect(headerStop(page)).toBeEnabled()
      if (printing) await expect(page.getByTestId('job-stop')).toBeAttached()

      await pressStop(page)
      await expect(page.getByTestId('stop-notice')).toBeVisible()
      // What Vite says when a page's file cannot be fetched.
      await page.evaluate(() => { window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })) })
      const toast = page.getByTestId('needs-refresh')
      await expect(toast).toBeVisible()
      await expect(toast).toContainText('has to load again')

      const buttons = ['header-stop', 'stop-try-again', 'job-pause', 'job-stop', 'overview-pause', 'overview-stop']
      const seen = new Set<string>()
      const look = async (where: string) => {
        // It has moved by the next look of its own.
        await page.waitForTimeout(400)
        for (const { name, free, by } of await onTop(page, buttons)) {
          expect(free, `${name}, ${where}: ${by} is on top`).toBe(true)
          seen.add(name)
        }
      }
      await look('as the page opens')
      await expect(toast).toBeInViewport({ ratio: 1 })
      const reload = (await toast.getByTestId('needs-refresh-reload').boundingBox())!
      expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-tid="needs-refresh-reload"]'), [reload.x + reload.width / 2, reload.y + reload.height / 2])).toBe(true)

      if (printing) {
        for (let y = size.height - 90; y > 220; y -= 40) {
          await page.evaluate(want => {
            const box = document.querySelector('[data-tid="job-stop"]')!.getBoundingClientRect()
            window.scrollBy(0, box.top + box.height / 2 - want)
          }, y)
          await look(`the job's buttons at ${y}`)
        }
        expect([...seen]).toEqual(expect.arrayContaining(['header-stop', 'job-pause', 'job-stop']))
      }
      expect([...seen]).toContain('header-stop')
    })
  }
}
