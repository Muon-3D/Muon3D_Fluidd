/**
 * KAN-15204: a restart typed or picked from anywhere leads to the System page's
 * question. Nothing reaches the printer before a yes, a batch that mixes a restart
 * with anything else is refused whole, and a typed M112 stops at once.
 */
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS, type PrinterHandle } from './printer'

const PRINTING = {
  idle_timeout: { state: 'Printing' },
  print_stats: { state: 'printing', filename: 'M1_bracket.gcode', message: '' },
  virtual_sdcard: { is_active: true, progress: 0.44, file_path: 'M1_bracket.gcode' }
}

type Page = import('@playwright/test').Page

async function printing (page: Page) {
  const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...PRINTING })
  for (const method of ['printer.restart', 'printer.firmware_restart', 'printer.emergency_stop']) printer.state.answers[method] = 'ok'
  return printer
}

async function type (page: Page, line: string) {
  await page.getByTestId('console-input').fill(line)
  await page.getByTestId('console-output').getByRole('button', { name: 'Send', exact: true }).click()
}

/** Every way a restart could have reached the printer. */
const restarts = (printer: PrinterHandle) => [
  ...printer.calls.filter(c => /^printer\.(firmware_)?restart$/.test(c.method)).map(c => c.method),
  ...printer.gcode.filter(script => /RESTART/i.test(script))
]

async function asksOnSystem (page: Page, heading: RegExp) {
  await expect(page).toHaveURL(/\/system$/)
  const question = page.getByTestId('system-question')
  await expect(question.getByRole('heading', { name: heading })).toBeVisible()
  await expect(question).toContainText("M1_bracket stops at 44% and can't be resumed")
}

test('typed RESTART during a print lands on the System page with its question open', async ({ page, open }) => {
  const printer = await printing(page)
  await open('/console')
  await type(page, 'RESTART')
  await asksOnSystem(page, /^Restart Klipper on .+ during the print\?$/)
  await page.waitForTimeout(500)
  expect(restarts(printer)).toEqual([])
})

test('FIRMWARE_RESTART from the command bar\'s Send row asks about Klipper and the boards', async ({ page, open }) => {
  const printer = await printing(page)
  await open('/console')
  await expect(page.getByTestId('console-input')).toBeVisible()
  await page.keyboard.press('Control+k')
  const bar = page.getByTestId('command-bar')
  await bar.getByRole('textbox').fill('>FIRMWARE_RESTART')
  // Its label also holds the printer's name ("Send FIRMWARE_RESTART · Boxwood"), so the row is found by its id.
  const send = bar.getByTestId('command-send-gcode')
  await expect(send).toContainText('Send FIRMWARE_RESTART')
  await send.click()
  await asksOnSystem(page, /^Restart Klipper and the boards on .+ during the print\?$/)
  await page.waitForTimeout(500)
  expect(restarts(printer)).toEqual([])
})

test('a restart mixed with another command is refused whole', async ({ page, open }) => {
  const printer = await printing(page)
  await open('/console')
  await type(page, 'RESTART\nG28')
  await expect(page.getByRole('alert').filter({ hasText: 'Not sent. Send the restart on its own.' })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page).toHaveURL(/\/console$/)
  expect(restarts(printer)).toEqual([])
  expect(printer.gcode).toEqual([])
})

test('typed M112 during a print stops at once', async ({ page, open }) => {
  const printer = await printing(page)
  await open('/console')
  await type(page, 'M112')
  await expect.poll(() => printer.called('printer.emergency_stop')).toHaveLength(1)
  await expect(page).toHaveURL(/\/console$/)
  await expect(page.getByTestId('system-question')).toHaveCount(0)
})
