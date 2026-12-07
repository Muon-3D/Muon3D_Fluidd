/**
 * KAN-2040 (Harry, 7 Dec): after Klipper shuts down, the console must still take
 * the commands that recover it. Klipper stops reporting at a shutdown, so the print
 * state it last sent ("printing") is stale and must not block FIRMWARE_RESTART.
 * Everything else stays blocked, with a reason that says what does work.
 */
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

/** Klipper shut down mid-print: its last print state still says printing. */
async function shutDownMidPrint (page: import('@playwright/test').Page, state: 'shutdown' | 'error' = 'shutdown') {
  const printer = await usePrinter(page, {
    ...PRESETS.idleHomed(),
    webhooks: { state, state_message: "MCU 'mcu' shutdown: Timer too close" },
    idle_timeout: { state: 'Printing' },
    print_stats: { state: 'printing', filename: 'M1_bracket.gcode', message: '' },
    virtual_sdcard: { is_active: true, progress: 0.44, file_path: 'M1_bracket.gcode' }
  })
  printer.state.results['server.info'] = { klippy_state: state, klippy_connected: true }
  printer.state.results['printer.info'] = { state, state_message: "MCU 'mcu' shutdown: Timer too close" }
  printer.state.answers['printer.emergency_stop'] = 'ok'
  return printer
}

async function type (page: import('@playwright/test').Page, line: string) {
  await page.getByTestId('console-input').fill(line)
  await page.getByTestId('console-output').getByRole('button', { name: 'Send', exact: true }).click()
}

const BUSY = 'Wait until the printer has finished and is no longer paused or busy.'
const ONLY = 'Only FIRMWARE_RESTART, RESTART, STATUS and M112 work until it restarts.'

test('after a shutdown mid-print, typing FIRMWARE_RESTART asks once and then sends it', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page)
  await open('/console')
  await type(page, 'FIRMWARE_RESTART')
  await expect(page.getByText('Restart Klipper?')).toBeVisible()
  await expect(page.getByText(BUSY)).toHaveCount(0)
  await page.getByTestId('confirm-ok').click()
  await expect.poll(() => printer.gcode).toEqual(['FIRMWARE_RESTART'])
})

test('after a shutdown, the FIRMWARE_RESTART chip works and a chip that moves the head stays off', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page)
  await open('/console')
  await expect(page.getByTestId('console-quick-G28')).toBeDisabled()
  await expect(page.getByTestId('console-quick-FIRMWARE_RESTART')).toBeEnabled()
  await page.getByTestId('console-quick-FIRMWARE_RESTART').click()
  await page.getByTestId('confirm-ok').click()
  await expect.poll(() => printer.gcode).toEqual(['FIRMWARE_RESTART'])
})

test('after a shutdown, STATUS sends at once and M112 still stops the printer', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page)
  await open('/console')
  await type(page, 'STATUS')
  await expect.poll(() => printer.gcode).toEqual(['STATUS'])
  await type(page, 'M112')
  await expect.poll(() => printer.calls.some(c => c.method === 'printer.emergency_stop')).toBe(true)
})

test('after a shutdown, any other command is not sent, and the reason says which ones work', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page)
  await open('/console')
  await type(page, 'G28')
  await expect(page.getByRole('alert').filter({ hasText: 'Klipper has shut down.' })).toContainText(ONLY)
  // A script that mixes a restart with anything else is refused whole.
  await type(page, 'FIRMWARE_RESTART\nG28')
  await expect(page.getByRole('alert').filter({ hasText: 'Klipper has shut down.' })).toBeVisible()
  await page.waitForTimeout(500)
  expect(printer.gcode).toEqual([])
})

test('after a Klipper error, typing RESTART is sent once confirmed', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page, 'error')
  await open('/console')
  await type(page, 'G28')
  await expect(page.getByRole('alert').filter({ hasText: 'Klipper has stopped with an error.' })).toContainText(ONLY)
  await type(page, 'RESTART')
  await page.getByTestId('confirm-ok').click()
  await expect.poll(() => printer.gcode).toEqual(['RESTART'])
})

test('while Klipper is ready and really printing, a restart is still refused', async ({ page, open }) => {
  const printer = await usePrinter(page, {
    ...PRESETS.idleHomed(),
    idle_timeout: { state: 'Printing' },
    print_stats: { state: 'printing', filename: 'M1_bracket.gcode', message: '' },
    virtual_sdcard: { is_active: true, progress: 0.44, file_path: 'M1_bracket.gcode' }
  })
  await open('/console')
  await type(page, 'FIRMWARE_RESTART')
  await expect(page.getByRole('alert').filter({ hasText: BUSY })).toBeVisible()
  await page.waitForTimeout(500)
  expect(printer.gcode).toEqual([])
})
