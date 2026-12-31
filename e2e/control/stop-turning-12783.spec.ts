/**
 * KAN-12783: turning a phone must not cut STOP off. After a turn from sideways to upright, a page that is wider than the
 * screen keeps its wide layout, zoomed out, and a STOP held by the page (not by the bar) then ends outside the screen.
 */
import { expect, test } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })

const TURNS = [[844, 390], [390, 844], [667, 375], [375, 667], [932, 430], [360, 740]]

for (const crowded of [false, true]) {
  test(`STOP stays whole and sends after each turn, ${crowded ? 'with the save and power buttons' : 'with the usual buttons'}`, async ({ page, open, isMobile }) => {
    test.skip(!isMobile, 'only a phone is turned')
    test.setTimeout(200_000)
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    const sent = () => printer.calls.filter(call => call.method === 'printer.emergency_stop').length
    for (const path of ['/wifi', '/control', '/history', '/settings', '/jobs']) {
      await page.setViewportSize({ width: 390, height: 844 })
      await open(path)
      // KAN-15082: the splash can leave while the printer is still loading.
      await expect(page.getByTestId('header-stop')).toBeVisible()
      if (crowded) {
        printer.report({ configfile: { save_config_pending: true, save_config_pending_items: { extruder: { z_offset: '1' } } } })
        await page.evaluate(async () => {
          const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
          const state = store.state as any
          state.power.devices = [{ device: 'plug', status: 'on', type: 'gpio', locked_while_printing: false }]
          state.config.uiSettings.general.topNavPowerToggle = 'plug'
          state.config.uiSettings.general.showSaveConfigAndRestart = true
        })
      }
      for (const [width, height] of TURNS) {
        await page.setViewportSize({ width, height })
        const at = `${path} at ${width}x${height}`
        const stop = () => page.evaluate(() => {
          const button = document.querySelector('[data-tid="header-stop"]') as HTMLElement
          const seen = window.visualViewport!
          const box = button.getBoundingClientRect()
          const y = box.y + box.height / 2
          const pressable = [4, box.width / 4, box.width / 2, box.width * 3 / 4, box.width - 4]
            .every(x => button.contains(document.elementFromPoint(box.x + x, y)))
          return { x: box.x + box.width / 2, y, whole: pressable && box.left >= -0.5 && box.right <= seen.width + 0.5 }
        })
        // The page takes a moment to lay itself out after a turn: whole, and standing still.
        let last = ''
        await expect.poll(async () => {
          const { x, y, whole } = await stop()
          const now = `${Math.round(x)},${Math.round(y)}`
          const still = now === last
          last = now
          return whole && still
        }, { message: `STOP is whole and still on ${at}`, timeout: 5000, intervals: [300] }).toBe(true)
        const before = sent()
        const { x, y } = await stop()
        await page.touchscreen.tap(x, y)
        await expect.poll(sent, { message: `one press sends on ${at}`, timeout: 3000 }).toBeGreaterThan(before)
      }
    }
  })
}
