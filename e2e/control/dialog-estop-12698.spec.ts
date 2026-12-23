/**
 * Jack's rule: the emergency stop is never covered and no dialog stands in its way. With an ordinary, a persistent, a
 * full-screen or a hand-made dialog open, one press on STOP reaches STOP, on a computer and a phone. A page without STOP
 * keeps its dialogs above the top bar, so their titles and close buttons stay in reach.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { overlay, PRESETS, usePrinter } from './printer'
import { stopEntry, stopMenu } from './stop-press'

/** Whether a press at the middle of `target` lands on it. */
async function onTop (target: Locator): Promise<boolean> {
  return target.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })
}

/** The menu's button and then its entry are each what a press at their middle lands on. */
async function pressOnTop (page: Page) {
  for (const stop of [stopMenu(page), stopEntry(page)]) {
    await expect.poll(() => onTop(stop)).toBe(true)
    const box = (await stop.boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
}

async function pressStop (page: Page, calls: Array<{ method: string }>) {
  await pressOnTop(page)
  const confirm = page.getByTestId('confirm-ok')
  await expect.poll(async () => calls.some(c => c.method === 'printer.emergency_stop') || await confirm.isVisible()).toBe(true)
}

test('STOP works with one press under an ordinary dialog', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/wifi')
  await page.getByTestId('wifi-manual').click()
  await expect(page.getByTestId('wifi-manual-name')).toBeVisible()
  await pressStop(page, printer.calls)
})

test('STOP works with one press under a persistent dialog, full-screen on a phone', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/maintenance')
  // Klipper starts a probe: Control opens its dialog by itself.
  printer.report({ manual_probe: { is_active: true, z_position: 5, z_position_lower: null, z_position_upper: null } })
  await expect(page.locator('.v-dialog--active')).toBeVisible()
  await pressStop(page, printer.calls)
})

test('STOP works with one press under a full-screen dialog', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await page.route('**/server/files/config/printer.cfg**', route => route.fulfill({ body: '[printer]\n' }))
  await open('/configure?open=config%2Fprinter.cfg')
  await expect(page.locator('.v-dialog--active.v-dialog--fullscreen')).toBeVisible()
  await pressStop(page, printer.calls)
})

test('STOP works with one press under a hand-made panel', async ({ page, open }) => {
  const printer = await usePrinter(page, overlay(PRESETS.idleHomed(), {
    'gcode_macro LED_MODE': { mode: 'solid', h: 0, h2: 240, bright: 80, speed: 55 }
  }), { database: true })
  printer.database.fluidd = {
    lights: { library: { presets: Array.from({ length: 6 }, (_, i) => ({ id: `u${i}`, name: `Mine ${i}`, effect: 'gradient', colors: ['#ff0000', '#0000ff'] })) } }
  }
  await open('/lighting')
  await page.getByTestId('presets-more').click()
  await expect(page.getByTestId('presets-popup')).toBeVisible()
  await pressStop(page, printer.calls)
})

test('with "Ask before an emergency stop" on, STOP under a hand-made panel sends at once', async ({ page, open }) => {
  const printer = await usePrinter(page, overlay(PRESETS.idleHomed(), {
    'gcode_macro LED_MODE': { mode: 'solid', h: 0, h2: 240, bright: 80, speed: 55 }
  }), { database: true })
  printer.database.fluidd = {
    lights: { library: { presets: Array.from({ length: 6 }, (_, i) => ({ id: `u${i}`, name: `Mine ${i}`, effect: 'gradient', colors: ['#ff0000', '#0000ff'] })) } }
  }
  await open('/lighting')
  await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    ;(store.state as any).config.uiSettings.general.confirmOnEstop = true
  })
  await page.getByTestId('presets-more').click()
  await expect(page.getByTestId('presets-popup')).toBeVisible()
  await pressOnTop(page)
  await expect.poll(() => printer.calls.some(c => c.method === 'printer.emergency_stop')).toBe(true)
  await expect(page.getByTestId('confirm-ok')).toHaveCount(0)
})

// The printers page has no Add button of its own (KAN-12443): the sheet opens from the find popup.
for (const [name, openers, dialog, close] of [
  ['Add a printer', ['find-printer-link', 'find-setup'], 'add-printer-sheet', '.sheet__close'],
  ["Don't see your printer?", ['find-printer-link'], 'find-printer', '[data-tid="find-close"]']
] as const) {
  test.describe(name, () => {
    test.use({ signedIn: true, serviceWorkers: 'block' })

    test('on a page without STOP, its title and close button are above the top bar', async ({ page }, info) => {
      await page.goto('/')
      await ready(page)
      await expect(page.locator('[data-stop-menu]')).toHaveCount(0)
      for (const opener of openers) await page.getByTestId(opener).first().click()
      const shown = page.getByTestId(dialog)
      await expect(shown).toBeVisible()
      const button = page.locator(close)
      await expect.poll(() => onTop(button)).toBe(true)
      await expect.poll(() => onTop(shown.getByRole('heading').first())).toBe(true)
      await page.waitForTimeout(500) // the opening animation, for the picture
      await page.screenshot({ path: info.outputPath(`${dialog}.png`) })
      await button.click()
      await expect(shown).toBeHidden()
    })
  })
}
