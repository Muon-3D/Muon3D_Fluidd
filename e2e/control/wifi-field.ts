import type { Locator, Page } from '@playwright/test'
import { expect } from '../fixtures'

export async function checkPhoneField (page: Page, input: Locator, connect?: Locator) {
  await expect(input).toBeVisible()
  const widths = [320, 360, 390, 430]
  // The Bluetooth sheet remains narrow even on a wide screen.
  if (await page.getByTestId('ble-sheet').isVisible()) widths.push(1024)
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 })
    // Allow a dialog to finish resizing before comparing the two rows.
    await expect(async () => {
      const box = (await input.boundingBox())!
      expect(box.width, `Editable width at ${width}px`).toBeGreaterThanOrEqual(200)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      if (!connect) return
      const field = await input.evaluate(el => el.closest('.v-input')!.getBoundingClientRect().toJSON())
      const button = (await connect.boundingBox())!
      expect(button.y).toBeGreaterThanOrEqual(field.bottom)
      expect(button.x).toBeCloseTo(field.x, 0)
      expect(button.width).toBeCloseTo(field.width, 0)
      expect(button.x + button.width).toBeLessThanOrEqual(width)
    }).toPass({ timeout: 5000 })
  }
}
