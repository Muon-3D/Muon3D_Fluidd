/** Shift+H is the same Home as the Control page's button, on every page (KAN-13113). */
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

test('Shift+H homes an idle printer', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/system')
  await expect(async () => {
    await page.keyboard.press('Shift+H')
    expect(printer.gcode[0]).toBe('G28')
  }).toPass()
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
