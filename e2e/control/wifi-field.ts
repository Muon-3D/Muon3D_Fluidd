import type { Locator, Page } from '@playwright/test'
import { expect } from '@playwright/test'

export async function checkKeyName (input: Locator, state: 'shown' | 'hidden') {
  await expect(input).toHaveAccessibleName(/Wi-Fi key/)
  await expect(input).not.toHaveAccessibleName(/pass/i)
  await expect(input).toHaveAccessibleName(new RegExp(`, ${state}$`))
  const { labels, attributes } = await input.evaluate(el => ({
    labels: Array.from((el as HTMLInputElement).labels ?? [], label => label.textContent),
    attributes: Array.from(el.attributes)
      .filter(a => /^(data-|id$|name$|placeholder$|title$)/.test(a.name))
      .map(a => `${a.name}=${a.value}`)
  }))
  expect(labels).toEqual([expect.stringMatching(/Wi-Fi key/)])
  expect([...labels, ...attributes].join(' ')).not.toMatch(/pass/i)
}

export async function checkMaskedKey (input: Locator) {
  await expect(input).toHaveAttribute('type', 'text')
  await expect(input).toHaveCSS('-webkit-text-security', 'disc')
  await checkKeyName(input, 'hidden')
  await expect(input).toHaveAttribute('autocomplete', 'off')
  await expect(input).toHaveAttribute('autocapitalize', 'none')
  await expect(input).toHaveAttribute('autocorrect', 'off')
  await expect(input).toHaveAttribute('spellcheck', 'false')
  await expect(input).toHaveAttribute('inputmode', 'text')
  expect(await input.getAttribute('name')).toBeNull()
  expect(await input.getAttribute('id') ?? '').not.toMatch(/pass|user|login/i)
  expect(await input.evaluate(el => el.closest('form') === null)).toBe(true)
}

export async function checkPhoneField (page: Page, input: Locator, connect?: Locator) {
  await expect(input).toBeVisible()
  await checkMaskedKey(input)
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
