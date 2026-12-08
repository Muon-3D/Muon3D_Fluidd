/**
 * KAN-1695 (I-865): clicking a filament colour swatch in Control moves the
 * selection highlight to the clicked swatch right away instead of staying on
 * the old one while SAVE_VARIABLE is in flight or waiting for a status tick.
 */
import { test, expect } from '../fixtures'
import { overlay, usePrinter, PRESETS } from './printer'

test('Control: clicking a filament colour moves the selected swatch and clears the old one', async ({ page, open }) => {
  const printer = await usePrinter(page, overlay(PRESETS.idleHomed(), {
    save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '2F63C6' } }
  }))

  await open('/control')
  const card = page.getByTestId('control-filament')
  await card.getByTestId('filament-row').click()

  const panel = page.getByTestId('material-picker')
  await expect(panel).toBeVisible()

  const blue = panel.getByTestId('colour-Blue')
  const red = panel.getByTestId('colour-Red')
  const green = panel.getByTestId('colour-Green')

  await expect(blue).toHaveAttribute('aria-selected', 'true')
  await expect(blue).toHaveClass(/matp__colour--on/)
  await expect(red).toHaveAttribute('aria-selected', 'false')

  await red.click()

  await expect.poll(() => printer.gcode).toContain('SAVE_VARIABLE VARIABLE=muon_material_colour VALUE=\'"D13438"\'')
  await expect(red).toHaveAttribute('aria-selected', 'true')
  await expect(red).toHaveClass(/matp__colour--on/)
  await expect(blue).toHaveAttribute('aria-selected', 'false')
  await expect(blue).not.toHaveClass(/matp__colour--on/)
  await expect(card.getByTestId('filament-detail')).toHaveText('Red')

  // Confirmed status from Klipper remains the authority.
  printer.report({ save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '3A9F4F' } } })
  await expect(green).toHaveAttribute('aria-selected', 'true')
  await expect(green).toHaveClass(/matp__colour--on/)
  await expect(red).toHaveAttribute('aria-selected', 'false')
  await expect(red).not.toHaveClass(/matp__colour--on/)

  // Returning to the original baseline colour (ABA) must not resurrect stale Red.
  printer.report({ save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '2F63C6' } } })
  await expect(blue).toHaveAttribute('aria-selected', 'true')
  await expect(blue).toHaveClass(/matp__colour--on/)
  await expect(red).toHaveAttribute('aria-selected', 'false')
  await expect(red).not.toHaveClass(/matp__colour--on/)
})
