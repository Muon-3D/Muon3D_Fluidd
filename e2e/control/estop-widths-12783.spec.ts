/**
 * KAN-12783: STOP is wholly on the screen and takes a press at every width, also with the save and power buttons in the
 * bar, and with the print check open. From 600 px Control draws the computer's top bar, which did not fit.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })

const WIDTHS = [320, 360, 568, 600, 640, 667, 700, 736, 768, 800, 1280]

/** A change to save and a power switch, so the bar carries every button it can. */
async function crowdTheBar (page: Page, report: (next: Record<string, unknown>) => void) {
  report({ configfile: { save_config_pending: true, save_config_pending_items: { extruder: { z_offset: '1' } } } })
  await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const state = store.state as any
    state.power.devices = [{ device: 'plug', status: 'on', type: 'gpio', locked_while_printing: false }]
    state.config.uiSettings.general.topNavPowerToggle = 'plug'
    state.config.uiSettings.general.showSaveConfigAndRestart = true
  })
}

/** The bar's other controls that lie under STOP, by name. */
function underStop (page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const stop = document.querySelector('[data-tid=estop]')!.getBoundingClientRect()
    return [...document.querySelectorAll<HTMLElement>('.app-header button, .app-header a')].filter(el => {
      const r = el.getBoundingClientRect()
      return el.dataset.tid !== 'estop' && r.width > 0 && r.right > stop.left && r.left < stop.right
    }).map(el => el.dataset.tid || el.getAttribute('aria-label') || el.textContent!.trim())
  })
}

/** STOP is wholly inside the screen, and a press at its middle and near each end lands on it. */
async function expectStop (page: Page, width: number) {
  // The bar is swapped at 600 px: wait for the one this width gets before looking at or pressing anything.
  await expect(page.locator('.app-header.app-header--phone')).toHaveCount(width < 600 ? 1 : 0)
  await expect.poll(() => page.getByTestId('estop').evaluate(el => {
    const r = el.getBoundingClientRect()
    const hit = [4, r.width / 2, r.width - 4].every(x => el.contains(document.elementFromPoint(r.x + x, r.y + r.height / 2)))
    return r.x >= 0 && r.right <= document.documentElement.clientWidth && r.width >= 56 && hit
  }), { message: `STOP at ${width} px` }).toBe(true)
}

async function pressStop (page: Page, calls: Array<{ method: string }>) {
  const before = calls.filter(c => c.method === 'printer.emergency_stop').length
  const box = (await page.getByTestId('estop').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => calls.filter(c => c.method === 'printer.emergency_stop').length).toBeGreaterThan(before)
}

test('STOP is in view and pressable at every width', async ({ page, open }) => {
  test.setTimeout(150_000)
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/wifi')
  await crowdTheBar(page, printer.report)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 375 })
    await expectStop(page, width)
    await expect.poll(() => underStop(page), { message: `under STOP at ${width} px` }).toEqual([])
    await pressStop(page, printer.calls)
  }
})

test('STOP is in view and pressable at every width with the print check open', async ({ page, open }) => {
  test.setTimeout(150_000)
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/wifi')
  await crowdTheBar(page, printer.report)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 375 })
    // The print check as Jobs asks it, without the way through Jobs, which differs by width. Persistent: it is still
    // open when STOP has been pressed, so each width gets it open.
    if (width === WIDTHS[0]) {
      await page.evaluate(() => {
        const app = (document.querySelector('.v-application') as any).__vue__
        app.$confirm('', { persistent: true, buttonTrueText: 'Start print', width: 620, preprint: { printer: 'Boxwood', file: 'cube.gcode', wants: 'PLA', loaded: null } })
      })
    }
    await expect(page.locator('.v-dialog--active.m3-confirm-preprint-frame')).toBeVisible()
    await expectStop(page, width)
    await pressStop(page, printer.calls)
  }
})
