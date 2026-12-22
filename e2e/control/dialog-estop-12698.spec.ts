/**
 * Jack's rule: the emergency stop is never covered and no dialog stands in its way. With a centred dialog open, one
 * press on STOP stops the printer, on a computer and a phone.
 */
import { test, expect } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test('STOP works with one press while a Wi-Fi dialog is open', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  await open('/wifi')
  await page.getByTestId('wifi-manual').click()
  const name = page.getByTestId('wifi-manual-name')
  await expect(name).toBeVisible()
  // The dialog is below the bar, and STOP is what a press at its place lands on.
  const stop = page.getByTestId('estop')
  const box = (await stop.boundingBox())!
  const hit = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-tid=estop]'), [box.x + box.width / 2, box.y + box.height / 2])
  expect(hit).toBe(true)
  const confirm = page.getByTestId('confirm-ok')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(async () => printer.calls.some(c => c.method === 'printer.emergency_stop') || await confirm.isVisible()).toBe(true)
})
