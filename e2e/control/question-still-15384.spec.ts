import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter } from './printer'
import { headerStop, stopOnTop } from './stop-press'

async function checkPanel (page: Page) {
  const question = page.getByTestId('system-question')
  await expect(question).toHaveCSS('position', 'fixed')
  const bar = (await page.locator('.app-header').boundingBox())!
  const { width, height } = page.viewportSize()!
  const nav = page.locator('.app-tab-bar__tabs')
  await expect(nav).toHaveCount(width < 600 ? 1 : 0)
  // Right after a turn the tab bar comes or goes one drawing later than the page's new size.
  await expect.poll(async () => {
    const edge = width < 600 ? (await nav.boundingBox())!.y : height
    const box = (await question.boundingBox())!
    return Math.abs(box.y + box.height - edge)
  }, { timeout: 2000 }).toBeLessThan(0.05)
  const panel = (await question.boundingBox())!
  expect(panel.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  expect(panel.x).toBeGreaterThanOrEqual(0)
  expect(panel.x + panel.width).toBeLessThanOrEqual(width)
  expect(await stopOnTop(page)).toBe(true)
  for (const id of ['system-question-no', 'system-question-yes']) {
    const button = page.getByTestId(id)
    const box = (await button.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.x).toBeGreaterThanOrEqual(panel.x)
    expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width)
    expect(box.y).toBeGreaterThanOrEqual(panel.y)
    expect(box.y + box.height).toBeLessThanOrEqual(panel.y + panel.height)
    expect(await button.evaluate(el => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })).toBe(true)
  }
  return (await page.getByTestId('system-question-yes').boundingBox())!
}

for (const [width, height] of [[390, 844], [320, 640], [360, 640], [390, 664], [844, 390]]) {
  test(`System answers stay by the bottom bar at ${width} × ${height}`, async ({ page, open, isMobile }) => {
    test.skip(!isMobile, 'Touch layout')
    await page.setViewportSize({ width, height })
    const printer = await usePrinter(page, {
      idle_timeout: { state: 'Printing' },
      print_stats: { state: 'printing', filename: 'Bracket.gcode' },
      virtual_sdcard: { is_active: true, progress: 0.44, file_path: 'Bracket.gcode' }
    }, { ticks: false })
    printer.state.answers['printer.emergency_stop'] = 'ok'
    await open('/system')
    if (width < 600) await expect(page.locator('.app-tab-bar__tabs')).toBeVisible()
    const row = page.getByTestId('system-shutdown')
    await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await page.waitForTimeout(700)
    const scroll = () => page.evaluate(() => window.scrollY)
    const before = await scroll()
    await row.click()
    await expect(page.getByTestId('system-question-no')).toBeFocused()
    expect(await scroll()).toBe(before)
    const place = await checkPanel(page)
    await page.getByTestId('system-facts').evaluate(el => { el.style.paddingBottom = '300px' })
    expect(await checkPanel(page)).toEqual(place)
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    expect(await scroll()).toBeGreaterThan(before)
    // The last row can be brought whole between the top bar and the panel, sideways too, where the end lies further on.
    const bar = (await page.locator('.app-header').boundingBox())!.height
    const under = (await page.getByTestId('system-updates-link').boundingBox())!.y - bar
    if (under < 0) await page.evaluate(by => window.scrollBy(0, by - 8), under)
    const last = (await page.getByTestId('system-updates-link').boundingBox())!
    expect(last.y).toBeGreaterThanOrEqual(bar)
    expect(last.y + last.height).toBeLessThanOrEqual((await page.getByTestId('system-question').boundingBox())!.y)
    expect(await checkPanel(page)).toEqual(place)
    await page.evaluate(() => window.scrollTo(0, 0))
    expect(await checkPanel(page)).toEqual(place)

    // A turn or a keyboard changes the bottom edge. At each size the answers follow that edge exactly.
    for (const size of [{ width: height, height: width }, { width, height }, { width, height: Math.max(300, height - 260) }, { width, height }]) {
      await page.setViewportSize(size)
      const here = await checkPanel(page)
      if (size.width === width) expect(here).toEqual({ ...place, y: place.y + size.height - height })
      await page.evaluate(() => window.scrollBy(0, 100))
      expect(await checkPanel(page)).toEqual(here)
    }

    await page.getByTestId('system-question').evaluate(q => {
      for (const el of q.querySelectorAll<HTMLElement>('h3, p, button')) {
        el.style.fontSize = 2 * parseFloat(getComputedStyle(el).fontSize) + 'px'
      }
      const text = q.querySelector('p')!
      text.textContent = (text.textContent + ' ').repeat(12)
    })
    const large = await checkPanel(page)
    const words = page.locator('#system-question-text')
    expect(await words.evaluate(el => {
      const box = el.parentElement!
      box.scrollTop = box.scrollHeight
      return box.scrollTop
    })).toBeGreaterThan(0)
    expect(await checkPanel(page)).toEqual(large)
    const stop = (await headerStop(page).boundingBox())!
    await page.touchscreen.tap(stop.x + stop.width / 2, stop.y + stop.height / 2)
    await expect.poll(() => printer.called('printer.emergency_stop')).toHaveLength(1)
  })
}
