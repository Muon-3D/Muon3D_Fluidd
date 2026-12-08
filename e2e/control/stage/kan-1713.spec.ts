/**
 * KAN-1713 (Jack, 6 Nov): Extrude by hand has a Heat button beside it that
 * heats to the loaded material's extrusion temperature, and the temperature
 * can be changed before or after; the macros link reads "All macros", no count.
 */
import { test, expect } from '../../fixtures'
import { usePrinter, PRESETS } from '../printer'

const cold = () => ({ ...PRESETS.idleHomed(), extruder: { temperature: 24, target: 0, can_extrude: false } })

test('Heat sends the extruder target for the material, and an edited temperature is used before or after', async ({ page, open }) => {
  const printer = await usePrinter(page, cold() as never)
  await open('/control')
  const card = page.getByTestId('control-filament')
  await card.getByRole('button', { name: /Extrude by hand/ }).click()
  const temp = card.getByLabel('Extrude temperature').first()
  const first = Number(await temp.inputValue())
  expect(first).toBeGreaterThanOrEqual(170)
  await card.getByTestId('extrude-heat').click()
  await expect.poll(() => printer.gcode).toEqual([`SET_HEATER_TEMPERATURE HEATER=extruder TARGET=${first}`])
  await temp.fill('233')
  await temp.press('Enter')
  await card.getByTestId('extrude-heat').click()
  await expect.poll(() => printer.gcode.length).toBe(2)
  expect(printer.gcode[1]).toBe('SET_HEATER_TEMPERATURE HEATER=extruder TARGET=233')
})

test('a temperature edited before the first press is the one sent, and nothing moves', async ({ page, open }) => {
  const printer = await usePrinter(page, cold() as never)
  await open('/control')
  const card = page.getByTestId('control-filament')
  await card.getByRole('button', { name: /Extrude by hand/ }).click()
  const temp = card.getByLabel('Extrude temperature').first()
  await temp.fill('241')
  await temp.press('Enter')
  await card.getByTestId('extrude-heat').click()
  await expect.poll(() => printer.gcode).toEqual(['SET_HEATER_TEMPERATURE HEATER=extruder TARGET=241'])
  expect(printer.gcode.join('\n')).not.toMatch(/G1|G0|M83|G28/)
})

test('the Console macros link reads "All macros", with no count', async ({ page, open, isMobile }) => {
  await usePrinter(page, PRESETS.idleHomed())
  await open('/console')
  if (isMobile) {
    await expect(page.getByTestId('console-macros')).toHaveCount(0)
    return
  }
  const tile = page.getByTestId('console-macros')
  await expect(tile.getByRole('link', { name: 'All macros', exact: true })).toBeVisible()
  await expect(tile).not.toContainText(/All \d+/)
})
