import { test, expect } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

for (const width of [390, 1280]) {
  test(`heater state stays readable during cooldown at ${width}px`, async ({ page, open }) => {
    await page.setViewportSize({ width, height: 900 })
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await open('/')
    for (const [kind, key] of [['hotend', 'extruder'], ['bed', 'heater_bed']] as const) {
      const tile = page.locator(`[data-tile="${kind}"].ht`)
      const label = tile.getByTestId('tile-state')
      await expect(tile).toBeVisible()
      for (const [temperature, expected] of [[51, 'Cooling'], [50, 'Cooling'], [49, 'Cooling'], [48, 'Off'], [47, 'Off'], [null, 'Unknown']] as const) {
        printer.report({ [key]: { temperature, target: 0 } })
        await expect(tile.getByTestId('heater-value')).toHaveText(temperature === null ? '—' : `${temperature}.0°`)
        await expect(label).toBeVisible()
        await expect(label).toHaveText(expected)
        await expect(tile.getByTestId('tile-door')).toHaveAccessibleDescription(expected)
        expect(await tile.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      }
    }
    printer.report({ extruder: { temperature: 66, target: 0 } })
    const state = page.locator('[data-tile="hotend"].ht').getByTestId('tile-state')
    await expect(state).toHaveText('Cooling')
    await printer.offline()
    await expect(state).toContainText('Unknown · Old 66.0°')
  })
}
