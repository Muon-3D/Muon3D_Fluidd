/**
 * Journey (KAN-9549): set the material. A person on an idle M1 opens Filament, picks PETG, and the printer is asked to
 * remember it (the same SAVE_VARIABLE the panel sends); when the printer reports it, the page says PETG. The G-code
 * asserted is what this page sent to the fake printer (e2e/control/printer.ts records it; the shared mock is untouched).
 */
import { test, expect } from '../fixtures'
import { overlay, PRESETS, usePrinter } from '../control/printer'
import { openPage } from './helpers'

test('picking PETG for the loaded filament sends the material to the printer and the page then shows PETG', async ({ page }) => {
  const printer = await usePrinter(page, overlay(PRESETS.idleHomed(), {
    save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '2F63C6' } }
  }))
  await openPage(page, '/boxwood-367a/control')
  const card = page.getByTestId('control-filament')
  await expect(card.getByTestId('filament-detail')).toBeVisible()
  await card.getByTestId('filament-row').click()
  const picker = page.getByTestId('material-picker')
  await expect(picker).toBeVisible()

  await picker.getByTestId('material-PETG').click()
  await expect.poll(() => printer.gcode).toContain('SAVE_VARIABLE VARIABLE=muon_material VALUE=\'"PETG"\'')
  // Nothing else was asked of the printer: choosing a material does not heat or move it.
  expect(printer.gcode.filter(g => !g.startsWith('SAVE_VARIABLE'))).toEqual([])

  // The printer confirms, and that is what the page shows.
  printer.report({ save_variables: { variables: { muon_material: 'PETG', muon_material_colour: '2F63C6' } } })
  await expect(card).toContainText('PETG')
})
