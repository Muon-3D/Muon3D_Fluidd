/** Shift+H is the same Home as the Control page's button, on every page (KAN-13113). */
import { test, expect, goToAllPrinters } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

test.skip(({ isMobile }) => isMobile, 'no keyboard on a phone')

test('Shift+H homes an idle printer from its own pages, and nothing from All printers', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/system')
  await expect(async () => {
    await page.keyboard.press('Shift+H')
    expect(printer.gcode[0]).toBe('G28')
  }).toPass()
  const sent = printer.gcode.length

  await goToAllPrinters(page)
  await page.keyboard.press('Shift+H')
  await page.waitForTimeout(500)
  expect(printer.gcode).toHaveLength(sent)
})

test('Shift+H while a print is paused sends nothing and says why', async ({ page, open }) => {
  const printer = await usePrinter(page, {
    ...PRESETS.idleHomed(),
    print_stats: { state: 'paused', filename: 'part.gcode', message: '' },
    pause_resume: { is_paused: true }
  }, { ticks: false })
  await open('/system')
  await expect(async () => {
    await page.keyboard.press('Shift+H')
    await expect(page.getByTestId('flash-message')).toContainText('Not while a print is paused.', { timeout: 500 })
  }).toPass()
  expect(printer.gcode).toEqual([])
})
