/**
 * KAN-2040 (Harry, 7 Dec): after Klipper shuts down, the console must still take
 * the commands that recover it. Klipper stops reporting at a shutdown, so the print
 * state it last sent ("printing") is stale and must not block FIRMWARE_RESTART,
 * which the System page asks about and sends (KAN-15204). Everything else stays blocked, with a reason that says what does work.
 */
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const PRINTING = {
  idle_timeout: { state: 'Printing' },
  print_stats: { state: 'printing', filename: 'M1_bracket.gcode', message: '' },
  virtual_sdcard: { is_active: true, progress: 0.44, file_path: 'M1_bracket.gcode' }
}

type Open = (path: string) => Promise<unknown>

/**
 * Open the console on a printer that is really printing (so the page holds the print state), then
 * shut Klipper down. Klipper stops reporting at a shutdown, so the page keeps "printing": the stale
 * state the restart gate used to trip on.
 */
async function shutDownMidPrint (page: import('@playwright/test').Page, open: Open, state: 'shutdown' | 'error' = 'shutdown') {
  const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...PRINTING })
  for (const method of ['printer.emergency_stop', 'printer.restart', 'printer.firmware_restart']) printer.state.answers[method] = 'ok'
  await open('/console')
  // While it really prints, a moving chip is off: the stale state is loaded.
  await expect(page.getByTestId('console-quick-G28')).toBeDisabled()
  const message = "MCU 'mcu' shutdown: Timer too close"
  printer.state.results['server.info'] = { klippy_state: state, klippy_connected: true, state_message: message }
  printer.state.results['printer.info'] = { state, state_message: message }
  printer.report({ webhooks: { state, state_message: message } })
  printer.notify('notify_klippy_shutdown')
  await expect(page.getByText('Klipper not ready').first()).toBeVisible()
  return printer
}

async function type (page: import('@playwright/test').Page, line: string) {
  await page.getByTestId('console-input').fill(line)
  await page.getByTestId('console-output').getByRole('button', { name: 'Send', exact: true }).click()
}

const ONLY = 'Only FIRMWARE_RESTART, RESTART, STATUS and M112 work until it restarts.'

/** The System page's question, then its yes, which takes nothing for 600 ms. */
async function yesOnSystem (page: import('@playwright/test').Page, heading: RegExp) {
  await expect(page).toHaveURL(/\/system$/)
  await expect(page.getByTestId('system-question').getByRole('heading', { name: heading })).toBeVisible()
  await page.waitForTimeout(700)
  await page.getByTestId('system-question-yes').click()
}
const BOARDS = /^Restart Klipper and the boards on .+\?$/

test('after a shutdown mid-print, typing FIRMWARE_RESTART asks on the System page and then sends it', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page, open)
  await type(page, 'FIRMWARE_RESTART')
  await expect(page).toHaveURL(/\/system$/)
  expect(printer.called('printer.firmware_restart')).toEqual([])
  await yesOnSystem(page, BOARDS)
  await expect.poll(() => printer.called('printer.firmware_restart')).toHaveLength(1)
  expect(printer.gcode).toEqual([])
})

test('after a shutdown, the FIRMWARE_RESTART chip works and a chip that moves the head stays off', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page, open)
  await expect(page.getByTestId('console-quick-G28')).toBeDisabled()
  await expect(page.getByTestId('console-quick-M105')).toBeDisabled()
  await expect(page.getByTestId('console-quick-STATUS')).toBeEnabled()
  await expect(page.getByTestId('console-quick-FIRMWARE_RESTART')).toBeEnabled()
  await page.getByTestId('console-quick-FIRMWARE_RESTART').click()
  await yesOnSystem(page, BOARDS)
  await expect.poll(() => printer.called('printer.firmware_restart')).toHaveLength(1)
})

test('after a shutdown, STATUS sends at once and M112 still stops the printer', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page, open)
  await type(page, 'STATUS')
  await expect.poll(() => printer.gcode).toEqual(['STATUS'])
  await type(page, 'M112')
  await expect.poll(() => printer.called('printer.emergency_stop')).toHaveLength(1)
  await expect(page.getByTestId('stop-notice')).toContainText('Boxwood stopped.')
  // It is an emergency stop, not also a line of G-code in the queue (KAN-12607).
  expect(printer.gcode).toEqual(['STATUS'])
})

test('after a shutdown, any other command is not sent, and the reason says which ones work', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page, open)
  await type(page, 'G28')
  await expect(page.getByRole('alert').filter({ hasText: 'Klipper has shut down.' })).toContainText(ONLY)
  // A script that mixes a restart with anything else is refused whole.
  await type(page, 'FIRMWARE_RESTART\nG28')
  await expect(page.getByRole('alert').filter({ hasText: 'Not sent. Send the restart on its own.' })).toBeVisible()
  await page.waitForTimeout(500)
  expect(printer.gcode).toEqual([])
})

test('after a Klipper error, typing RESTART is sent once confirmed', async ({ page, open }) => {
  const printer = await shutDownMidPrint(page, open, 'error')
  await type(page, 'G28')
  await expect(page.getByRole('alert').filter({ hasText: 'Klipper has stopped with an error.' })).toContainText(ONLY)
  await type(page, 'RESTART')
  await yesOnSystem(page, /^Restart Klipper on .+\?$/)
  await expect.poll(() => printer.called('printer.restart')).toHaveLength(1)
  expect(printer.gcode).toEqual([])
})
