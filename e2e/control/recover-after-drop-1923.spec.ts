/**
 * KAN-1923: every Control page recovers after the printer connection drops and
 * comes back, on the same route, without a reload.
 *
 * Per page: open it, drop the printer's websocket (Moonraker reaping it) for a
 * few seconds, let Control reconnect, then have the printer report something new
 * and expect the page to show it. No reload, no navigation, no error left on screen.
 */
import { test, expect } from '../fixtures'
import { usePrinter, overlay, PRESETS, type PrinterHandle } from './printer'

test.use({ serviceWorkers: 'block' })

const IDLE = PRESETS.idleHomed()

/** Drops the socket, keeps it down a few seconds, then lets Control reconnect and re-subscribe. */
async function dropAndRecover (page: import('@playwright/test').Page, printer: PrinterHandle, whileDown: () => void = () => {}, how: 'unreachable' | 'closed' = 'unreachable') {
  await expect.poll(() => printer.called('printer.objects.subscribe').length).toBeGreaterThan(0)
  const opens = printer.socketOpens
  const subscriptions = printer.called('printer.objects.subscribe').length
  const marker = await page.evaluate(() => {
    const w = window as unknown as { dropMarker: string }
    w.dropMarker = crypto.randomUUID()
    return w.dropMarker
  })
  const navigations: string[] = []
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations.push(frame.url()) })
  if (how === 'unreachable') {
    await printer.offline()
    await page.waitForTimeout(3000)
    // What changed while Control could not hear the printer: no notification of it will ever arrive.
    whileDown()
    printer.online()
  } else {
    // Moonraker closes this one socket cleanly (code 1000) and takes the next one at once.
    whileDown()
    await printer.dropSocket()
  }
  await expect.poll(() => printer.socketOpens, { timeout: 40_000 }).toBeGreaterThan(opens)
  await expect.poll(() => printer.called('printer.objects.subscribe').length, { timeout: 20_000 }).toBeGreaterThan(subscriptions)
  return async () => {
    expect(navigations).toEqual([])
    expect(await page.evaluate(() => (window as unknown as { dropMarker: string }).dropMarker)).toBe(marker)
  }
}

// Pause a listed job. An unlisted active file can appear as a fourth row.
const PAUSED = { print_stats: { state: 'paused', filename: 'bravo.gcode' }, idle_timeout: { state: 'Printing' }, pause_resume: { is_paused: true } }

test('Overview shows live data again after a drop', async ({ page, open }) => {
  const printer = await usePrinter(page, IDLE, { ticks: false })
  await open('/')
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible()
  const same = await dropAndRecover(page, printer, () => { printer.state.status = overlay(IDLE, PAUSED) })
  await expect(page.getByTestId('printer-switch')).toContainText('Paused')
  await expect(page.getByTestId('connection-reconnecting')).toBeHidden()
  printer.report({ print_stats: { state: 'printing', filename: 'again.gcode' } })
  await expect(page.getByTestId('printer-switch')).toContainText('Printing')
  await same()
})

/** The gcodes folder: `names` are the files on the printer. */
function listing (names: () => string[]) {
  return () => ({
    dirs: [],
    files: names().map((filename, i) => ({ filename, size: 1_000_000, modified: Date.now() / 1000 - i * 86400, permissions: 'rw' })),
    disk_usage: { total: 29_000_000_000, used: 6_100_000_000, free: 22_900_000_000 },
    root_info: { name: 'gcodes', permissions: 'rw' }
  })
}

test('Jobs shows what changed while the printer was out of reach', async ({ page, open }) => {
  const printer = await usePrinter(page, IDLE, { ticks: false })
  let names = ['alpha.gcode', 'bravo.gcode']
  printer.state.answers['server.files.get_directory'] = listing(() => names)
  await open('/jobs')
  await expect(page.getByTestId('jobs-row')).toHaveCount(2)
  const same = await dropAndRecover(page, printer, () => {
    names = ['alpha.gcode', 'bravo.gcode', 'charlie.gcode']
    printer.state.status = overlay(IDLE, PAUSED)
  })
  await expect(page.getByTestId('jobs-row')).toHaveCount(3)
  await expect(page.getByTestId('jobs-row').filter({ hasText: 'Charlie' })).toBeVisible()
  await expect(page.getByTestId('printer-switch')).toContainText('Paused')
  await expect(page.getByTestId('connection-reconnecting')).toBeHidden()
  await same()
})

test("Console takes the printer's lines again after a drop", async ({ page, open }) => {
  const printer = await usePrinter(page, IDLE, { ticks: false })
  await open('/console')
  await expect(page.getByRole('heading', { name: 'Console', exact: true })).toBeVisible()
  const same = await dropAndRecover(page, printer, () => { printer.state.status = overlay(IDLE, PAUSED) })
  await expect(page.getByTestId('printer-switch')).toContainText('Paused')
  printer.say('Recovered: first line')
  await expect(page.getByTestId('console-log').getByText('Recovered: first line', { exact: true })).toHaveCount(1)
  await expect(page.getByTestId('connection-reconnecting')).toBeHidden()
  await same()
})

test('Settings shows what changed while the printer was out of reach', async ({ page, open }) => {
  const printer = await usePrinter(page, IDLE, { ticks: false })
  await open('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  const same = await dropAndRecover(page, printer, () => { printer.state.status = overlay(IDLE, PAUSED) })
  await expect(page.getByTestId('printer-switch')).toContainText('Paused')
  await expect(page.getByTestId('connection-reconnecting')).toBeHidden()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await same()
})

test('All printers shows what changed while the printer was out of reach', async ({ page }) => {
  const printer = await usePrinter(page, IDLE, { ticks: false })
  await page.goto('/')
  await expect(page.getByTestId('page-title')).toHaveText('All printers', { timeout: 60_000 })
  await expect(page.getByTestId('printers-summary')).toContainText('1 ready')
  const same = await dropAndRecover(page, printer, () => {
    printer.state.status = overlay(IDLE, {
      idle_timeout: { state: 'Printing' },
      print_stats: { state: 'printing', filename: 'recovered.gcode', message: '' },
      virtual_sdcard: { is_active: true, progress: 0.4, file_path: 'recovered.gcode' }
    })
  })
  await expect(page.getByTestId('printers-summary')).toContainText('1 printing')
  await expect(page.getByTestId('printing-now')).toContainText('Boxwood')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await same()
})

for (const section of ['/', '/jobs', '/console', '/settings']) {
  test(`${section}: a clean close from Moonraker, with the printer changed meanwhile, shows the new state`, async ({ page, open }) => {
    const printer = await usePrinter(page, IDLE, { ticks: false })
    let names = ['alpha.gcode', 'bravo.gcode']
    printer.state.answers['server.files.get_directory'] = listing(() => names)
    await open(section)
    if (section === '/jobs') await expect(page.getByTestId('jobs-row')).toHaveCount(2)
    const same = await dropAndRecover(page, printer, () => {
      names = ['alpha.gcode', 'bravo.gcode', 'charlie.gcode']
      printer.state.status = overlay(IDLE, PAUSED)
    }, 'closed')
    await expect(page.getByTestId('printer-switch')).toContainText('Paused')
    if (section === '/jobs') {
      await expect(page.getByTestId('jobs-row')).toHaveCount(3)
      await expect(page.getByTestId('jobs-row').filter({ hasText: 'Charlie' })).toBeVisible()
    }
    await expect(page.getByTestId('connection-reconnecting')).toBeHidden()
    await same()
  })
}

test('History lists the print that finished while the printer was out of reach', async ({ page, open }) => {
  const printer = await usePrinter(page, IDLE, { ticks: false })
  const job = (id: string, file: string) => ({
    job_id: id,
    filename: file,
    status: 'completed',
    start_time: Date.now() / 1000 - 7200,
    end_time: Date.now() / 1000 - 3600,
    print_duration: 3000,
    total_duration: 3600,
    filament_used: 3000,
    exists: true,
    metadata: { size: 1_000_000, filament_type: 'PLA' }
  })
  let jobs = [job('a1', 'first_PLA_0.2mm.gcode')]
  printer.state.answer['server.history.list'] = () => ({ count: jobs.length, jobs })
  printer.state.answer['server.history.totals'] = { job_totals: { total_jobs: 1, total_time: 3600, total_print_time: 3000, total_filament_used: 3000, longest_job: 3600, longest_print: 3000 } }
  await open('/history')
  await expect(page.getByTestId('history-row')).toHaveCount(1)
  const same = await dropAndRecover(page, printer, () => { jobs = [job('b2', 'second_PLA_0.2mm.gcode'), ...jobs] })
  await expect(page.getByTestId('history-row')).toHaveCount(2)
  await same()
})
