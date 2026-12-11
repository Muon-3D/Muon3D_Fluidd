/**
 * Journey (KAN-9549): set the material. A person on an idle M1 opens Filament, picks PETG, and the printer is asked to
 * remember it (the same SAVE_VARIABLE the panel sends); when the printer reports it, the page says PETG. The G-code
 * asserted is what this page sent to the fake printer (e2e/control/printer.ts records it; the shared mock is untouched).
 */
import { test, expect } from '../fixtures'
import { overlay, PRESETS, usePrinter } from '../control/printer'
import { openPage } from './helpers'

test('a printer with no filament record: picking PETG sends SAVE_VARIABLE to the printer and the page then shows PETG', async ({ page }) => {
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

test('a printer with a valid muon_filament record: picking PLA sends exactly one MUON_SET_FILAMENT with the kept colour and no SAVE_VARIABLE', async ({ page }) => {
  test.fixme(true, 'after #694: Control sends MUON_SET_FILAMENT only once the picker reads the muon_filament record; switch this on when #694 has merged')
  const record = { v: 1, loaded: true, material: 'PETG', colour: '#2F63C6', name: null, source: 'user' }
  const printer = await usePrinter(page, overlay(PRESETS.idleHomed(), {
    save_variables: { variables: { muon_filament: record } }
  }))
  await openPage(page, '/boxwood-367a/control')
  const card = page.getByTestId('control-filament')
  await expect(card.getByTestId('filament-detail')).toBeVisible()
  await card.getByTestId('filament-row').click()
  await page.getByTestId('material-picker').getByTestId('material-PLA').click()
  await expect.poll(() => printer.gcode).toEqual(['MUON_SET_FILAMENT MATERIAL=PLA COLOUR="#2F63C6" SOURCE=user'])
  // Never the legacy writer on a printer that keeps the record, and nothing is sent twice.
  await page.waitForTimeout(500)
  expect(printer.gcode.filter(g => g.includes('SAVE_VARIABLE'))).toEqual([])
  expect(printer.gcode.filter(g => g.startsWith('MUON_SET_FILAMENT'))).toHaveLength(1)
})
