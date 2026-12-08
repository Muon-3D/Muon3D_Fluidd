/**
 * KAN-9069: Control recovers Klipper, the boards and Moonraker on its own.
 *
 * Uses per-page mocked Moonraker (`usePrinter`) and Playwright's fake clock
 * (`page.clock`) so grace periods, retry backoffs, and timeouts run quickly
 * without touching the shared mock printer. Runs on both desktop and phone.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, useDatabase, PRESETS, type PrinterHandle } from './printer'

const RECOVERY_METHODS = new Set([
  'printer.firmware_restart',
  'printer.restart',
  'machine.services.restart'
])

function recoveryCalls (printer: PrinterHandle) {
  return printer.calls.filter(c => RECOVERY_METHODS.has(c.method))
}

async function setupPrinter (page: Page, options: { database?: boolean } = {}) {
  await page.clock.install()
  const printer = await usePrinter(page, PRESETS.idleHomed())
  printer.state.answers['printer.firmware_restart'] = 'ok'
  printer.state.answers['printer.restart'] = 'ok'
  printer.state.answers['machine.services.restart'] = 'ok'
  if (options.database) await useDatabase(page, printer)
  return printer
}

/**
 * Advances Playwright's clock in <= 8 s steps with a brief real yield between
 * steps so loopback WebSocket replies reach the page and refresh the socket
 * client's 30 s dead-connection timer.
 */
async function advance (page: Page, totalMs: number, stepMs = 8_000) {
  let remaining = totalMs
  while (remaining > 0) {
    const step = Math.min(stepMs, remaining)
    await page.clock.runFor(step)
    remaining -= step
    if (remaining > 0) {
      await new Promise(resolve => setTimeout(resolve, 25))
    }
  }
}

function triggerFault (
  printer: PrinterHandle,
  serverInfo: Record<string, unknown>,
  stateMessage: string,
  notifyMethod: 'notify_klippy_shutdown' | 'notify_klippy_disconnected' = 'notify_klippy_shutdown'
) {
  printer.state.results['server.info'] = serverInfo
  printer.state.results['printer.info'] = {
    state: serverInfo.klippy_state ?? 'shutdown',
    state_message: stateMessage
  }
  printer.notify(notifyMethod)
}

function reportReady (printer: PrinterHandle, notify = true) {
  printer.state.results['server.info'] = { klippy_state: 'ready', klippy_connected: true }
  printer.state.results['printer.info'] = { state: 'ready', state_message: 'Printer is ready' }
  if (notify) printer.notify('notify_klippy_ready')
}

test.describe('Control auto-recovery (KAN-9069)', () => {
  test('1. shutdown with "Timer too close" sends printer.firmware_restart once, shows back on ready, then hides', async ({ page, open }) => {
    const printer = await setupPrinter(page)
    await open('/')

    triggerFault(
      printer,
      { klippy_state: 'shutdown', klippy_connected: true },
      "MCU 'mcu' shutdown: Timer too close"
    )

    const banner = page.getByTestId('recovery-banner')
    await expect(banner).toBeVisible()
    await expect(banner).toHaveAttribute('data-phase', 'waiting')
    expect(printer.called('printer.firmware_restart')).toHaveLength(0)

    // Past 5 s grace + up to 2 s jitter -> 1st firmware_restart fires.
    await advance(page, 8_000)
    await expect.poll(() => printer.called('printer.firmware_restart').length).toBe(1)
    await expect(banner).toHaveAttribute('data-phase', 'restarting')
    await expect(banner).toContainText('Restarting Klipper and the boards')

    // Mock reports ready -> banner shows back, then auto-hides after 4 s.
    reportReady(printer, true)
    await expect(banner).toHaveAttribute('data-phase', 'back')
    await expect(banner).toContainText('Klipper is back.')
    expect(printer.called('printer.firmware_restart')).toHaveLength(1)

    await advance(page, 4_500)
    await expect(banner).toHaveCount(0)
  })

  test('2. shutdown that never recovers sends 3 backed-off calls, fails in banner and bell, and manual confirm sends a 4th', async ({ page, open }) => {
    const printer = await setupPrinter(page)
    await open('/')

    triggerFault(
      printer,
      { klippy_state: 'shutdown', klippy_connected: true },
      "MCU 'mcu' shutdown: Timer too close"
    )

    const banner = page.getByTestId('recovery-banner')
    await expect(banner).toHaveAttribute('data-phase', 'waiting')

    // Still inside 5 s grace period -> nothing sent yet.
    await advance(page, 4_000)
    expect(printer.called('printer.firmware_restart')).toHaveLength(0)

    // Attempt 1 fires after 5..7 s.
    await advance(page, 4_000)
    await expect.poll(() => printer.called('printer.firmware_restart').length).toBe(1)
    await expect(banner).toHaveAttribute('data-phase', 'restarting')
    await expect(banner).toContainText('try 1 of 3')

    // Attempt 1 times out at 60 s; still inside 15 s backoff -> still 1 call.
    await advance(page, 70_000)
    expect(printer.called('printer.firmware_restart')).toHaveLength(1)

    // Past 15 s + up to 2 s jitter -> attempt 2 fires.
    await advance(page, 10_000)
    await expect.poll(() => printer.called('printer.firmware_restart').length).toBe(2)
    await expect(banner).toContainText('try 2 of 3')

    // Attempt 2 times out at 60 s; still inside 45 s backoff -> still 2 calls.
    await advance(page, 95_000)
    expect(printer.called('printer.firmware_restart')).toHaveLength(2)

    // Past 45 s + up to 2 s jitter -> attempt 3 fires.
    await advance(page, 15_000)
    await expect.poll(() => printer.called('printer.firmware_restart').length).toBe(3)
    await expect(banner).toContainText('try 3 of 3')

    // Attempt 3 times out at 60 s -> failed, button in banner and bell.
    await advance(page, 62_000)
    await expect(banner).toHaveAttribute('data-phase', 'failed')
    await expect(banner).toContainText("Klipper didn't come back after 3 tries")
    const bannerBtn = page.getByTestId('recovery-restart')
    await expect(bannerBtn).toBeVisible()
    await expect(bannerBtn).toHaveText('Restart Klipper and the boards')

    // Check notification bell also carries the incident and restart button.
    await page.getByTestId('notices-bell').click()
    const notifBtn = page.getByTestId('recovery-notification-restart')
    await expect(notifBtn).toBeVisible()
    await expect(notifBtn).toHaveText('Restart Klipper and the boards')
    await page.keyboard.press('Escape')
    await page.clock.runFor(300)

    // Clicking the banner button asks to confirm, then sends a 4th call.
    await bannerBtn.click()
    const confirm = page.getByTestId('confirm')
    await expect(confirm).toBeVisible()
    expect(printer.called('printer.firmware_restart')).toHaveLength(3)
    await confirm.getByTestId('confirm-ok').click()
    await page.clock.runFor(300)
    await expect.poll(() => printer.called('printer.firmware_restart').length).toBe(4)
    await expect(banner).toHaveAttribute('data-phase', 'restarting')
  })

  test('3. "Shutdown due to M112 command" sends nothing and holds with the restart button', async ({ page, open }) => {
    const printer = await setupPrinter(page)
    await open('/')

    triggerFault(
      printer,
      { klippy_state: 'shutdown', klippy_connected: true },
      'Shutdown due to M112 command'
    )

    const banner = page.getByTestId('recovery-banner')
    await expect(banner).toHaveAttribute('data-phase', 'held')
    await expect(banner).toContainText('emergency stop')
    await expect(page.getByTestId('recovery-restart')).toHaveText('Restart Klipper and the boards')

    await advance(page, 15_000)
    expect(recoveryCalls(printer)).toEqual([])
  })

  test('4. a heater fault sends nothing and holds with the restart button', async ({ page, open }) => {
    const printer = await setupPrinter(page)
    await open('/')

    triggerFault(
      printer,
      { klippy_state: 'shutdown', klippy_connected: true },
      'Heater extruder not heating at expected rate'
    )

    const banner = page.getByTestId('recovery-banner')
    await expect(banner).toHaveAttribute('data-phase', 'held')
    await expect(banner).toContainText('Heater extruder not heating at expected rate')
    await expect(page.getByTestId('recovery-restart')).toBeVisible()

    await advance(page, 15_000)
    expect(recoveryCalls(printer)).toEqual([])
  })

  test('5. Klippy not connected sends machine.services.restart for klipper', async ({ page, open }) => {
    const printer = await setupPrinter(page)
    await open('/')

    triggerFault(
      printer,
      { klippy_state: 'disconnected', klippy_connected: false },
      'Klippy not connected.',
      'notify_klippy_disconnected'
    )

    // An ordinary restart drops Klippy for a few seconds: nothing for the first 30 s.
    await advance(page, 25_000)
    expect(printer.called('machine.services.restart')).toEqual([])

    const banner = page.getByTestId('recovery-banner')
    await advance(page, 6_000)
    await expect(banner).toBeVisible()
    await advance(page, 8_000)
    await expect.poll(() => printer.called('machine.services.restart')).toEqual([{ service: 'klipper' }])
    await expect(banner).toContainText('Restarting the Klipper service')
    expect(printer.called('printer.firmware_restart')).toEqual([])
    expect(printer.called('printer.restart')).toEqual([])
  })

  test('5b. a Klipper service someone stopped is held: the button shows, nothing is sent on its own', async ({ page, open }) => {
    const printer = await setupPrinter(page)
    await open('/')
    printer.state.results['machine.system_info'] = { system_info: { service_state: { klipper: { active_state: 'inactive', sub_state: 'dead' }, moonraker: { active_state: 'active', sub_state: 'running' } } } }
    triggerFault(printer, { klippy_state: 'disconnected', klippy_connected: false }, 'Klippy not connected.', 'notify_klippy_disconnected')

    const banner = page.getByTestId('recovery-banner')
    await advance(page, 40_000)
    await expect(banner).toHaveAttribute('data-phase', 'held')
    await expect(banner).toContainText("Klipper's service was stopped")
    await expect(banner.getByTestId('recovery-restart')).toBeVisible()
    expect(printer.called('machine.services.restart')).toEqual([])
  })

  test('6. a non-MCU error sends printer.restart', async ({ page, open }) => {
    const printer = await setupPrinter(page)
    await open('/')

    triggerFault(
      printer,
      { klippy_state: 'error', klippy_connected: true },
      "Option 'foo' is not valid in section 'bar'"
    )

    const banner = page.getByTestId('recovery-banner')
    await expect(banner).toBeVisible()

    await advance(page, 8_000)
    await expect.poll(() => printer.called('printer.restart').length).toBe(1)
    await expect(banner).toContainText('Restarting Klipper')
    expect(printer.called('printer.firmware_restart')).toEqual([])
  })

  test('7. with the auto-recovery setting off, nothing is sent and the button shows at once', async ({ page, open }) => {
    const printer = await setupPrinter(page, { database: true })
    await open('/settings#general')

    const toggle = page.getByTestId('setting-auto-recovery')
    await expect(toggle).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')

    triggerFault(
      printer,
      { klippy_state: 'shutdown', klippy_connected: true },
      "MCU 'mcu' shutdown: Timer too close"
    )

    const banner = page.getByTestId('recovery-banner')
    await expect(banner).toHaveAttribute('data-phase', 'held')
    await expect(page.getByTestId('recovery-restart')).toBeVisible()

    await advance(page, 15_000)
    expect(recoveryCalls(printer)).toEqual([])
  })

  test('8. another client fixes it before the first attempt: nothing is sent', async ({ page, open }) => {
    const printer = await setupPrinter(page)
    await open('/')

    triggerFault(
      printer,
      { klippy_state: 'shutdown', klippy_connected: true },
      "MCU 'mcu' shutdown: Timer too close"
    )

    const banner = page.getByTestId('recovery-banner')
    await expect(banner).toHaveAttribute('data-phase', 'waiting')

    // Still inside the 5 s grace period; another client brings Klipper back to ready.
    await advance(page, 2_500)
    expect(recoveryCalls(printer)).toEqual([])

    reportReady(printer, false)

    // Advance past grace + jitter; pre-attempt server.info sees ready and sends nothing.
    await advance(page, 6_000)
    expect(recoveryCalls(printer)).toEqual([])

    await advance(page, 5_000)
    await expect(banner).toHaveCount(0)
  })

  test('9. banner and button fit without horizontal overflow, and wrap cleanly on phone', async ({ page, open, isMobile }) => {
    const printer = await setupPrinter(page)
    await open('/')

    triggerFault(
      printer,
      { klippy_state: 'shutdown', klippy_connected: true },
      'Shutdown due to M112 command'
    )

    const banner = page.getByTestId('recovery-banner')
    const button = page.getByTestId('recovery-restart')
    await expect(banner).toBeVisible()
    await expect(button).toBeVisible()

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)

    if (isMobile) {
      const textBox = await page.getByTestId('recovery-text').boundingBox()
      const btnBox = await button.boundingBox()
      const viewport = page.viewportSize()
      expect(textBox && btnBox && viewport).toBeTruthy()
      expect(btnBox!.y).toBeGreaterThanOrEqual(textBox!.y + textBox!.height - 2)
      expect(btnBox!.x + btnBox!.width).toBeLessThanOrEqual(viewport!.width + 1)
    }
  })
})
