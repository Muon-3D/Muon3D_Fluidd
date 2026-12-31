/**
 * KAN-13070: Updates and System are there over Bluetooth, not only at the printer's own address.
 *
 * Over Bluetooth muon-link refuses /server/aux/ and serves the update jobs itself under /muon-link/update/. A printer
 * from before its newer routes (history, automatic updates, check) has the first three only. The radio and the wasm
 * client are the managedBluetooth fake, which answers the update routes the way muon-link does; Control's own driver,
 * transport and pages are real. Desktop and phone run it.
 *
 * SHOTS_DIR=<folder> keeps a picture of each state there.
 */
import type { Page } from '@playwright/test'
import { test, expect, PRINTER } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'

test.use({ serviceWorkers: 'block' })

const STATUS = {
  state: 'idle',
  // KAN-14835: use fixed builds to exercise the normal update flow.
  current_version: '20261225120000-aaaaaaa',
  target_version: '20261228120000-bbbbbbb',
  update_available: true,
  last_checked: new Date().toISOString(),
  release_notes: 'Smoother Edit mode and a fix for the filament panel.',
  install: { phase: 'idle' },
  session: null
}

const SYSTEM_INFO = {
  system_info: {
    cpu_info: { cpu_count: 4, bits: '64bit', processor: 'aarch64', model: 'Raspberry Pi CM4', total_memory: 4 * 1024 * 1024, memory_units: 'kB' },
    distribution: { name: 'MuonOS', id: 'muonos', release_info: { version_id: '1.4.2' } },
    available_services: ['klipper', 'moonraker'],
    instance_ids: { klipper: 'klipper', moonraker: 'moonraker' },
    service_state: { klipper: { active_state: 'active', sub_state: 'running' }, moonraker: { active_state: 'active', sub_state: 'running' } },
    virtualization: { virt_type: 'none', virt_identifier: 'none' },
    network: { wlan0: { ip_addresses: [{ family: 'ipv4', address: '192.168.1.42' }] } }
  }
}

async function shoot (page: Page, name: string, testInfo: { project: { name: string } }) {
  const dir = process.env.SHOTS_DIR
  if (dir) await page.screenshot({ path: `${dir}/${name}-${testInfo.project.name}.png`, fullPage: true })
}

/** The printer's own answers, behind the fake: what the update routes carry through when the version has them. */
async function printerAnswers (page: Page) {
  await page.route('**/server/aux/update/status', route => route.fulfill({ json: STATUS }))
  await page.route('**/server/aux/update/auto_install', route => route.fulfill({ json: { enabled: true } }))
  await page.route('**/server/aux/update/presence', route => route.fulfill({ json: { required: false } }))
  await page.route('**/server/aux/update/history', route => route.fulfill({ json: { entries: [{ id: '1', at: '2026-10-30T10:00:00Z', from_version: '1', to_version: STATUS.current_version, state: 'installed', finished_at: '2026-10-30T10:20:00Z' }] } }))
  await page.route('**/server/aux/update/check', route => route.fulfill({ json: { ok: true } }))
}

async function overBluetooth (page: Page, open: (path: string) => Promise<void>, options: { updates: 'old' | 'new', asks?: boolean }) {
  // Idle and cold, as these tests mean it: the shared stand-in is mid-print, and a warm one is asked about (KAN-15200).
  const cold = { extruder: { temperature: 24, target: 0 }, heater_bed: { temperature: 24, target: 0 } }
  await usePrinter(page, { ...PRESETS.idleHomed(), ...cold }, { ticks: false }).then(printer => {
    printer.state.results['machine.system_info'] = SYSTEM_INFO
    // A printer that can be asked to restart over any way (KAN-13065).
    if (options.asks) printer.state.components = ['klippy_connection', 'machine', 'muon_access', 'muon_restart']
    return printer
  })
  await printerAnswers(page)
  await open('/system')
  await page.evaluate(async ({ port, prefix, options }) => {
    const fixture = await import(/* @vite-ignore */ new URL('/e2e/fakes/managedBluetooth.ts', location.origin).href)
    ;(window as any).managedBle = await fixture.managedBluetooth(`http://localhost:${port}`, { operator: true, ...options })
    const { default: router } = await import(/* @vite-ignore */ new URL('/src/router/index.ts', location.origin).href)
    await router.push(`${prefix}/settings#versions`)
  }, { port: MOCK_PORT, prefix: PRINTER, options })
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Via Bluetooth')
}

test('a newer printer: Updates shows what is ready and Check now is asked of the printer, not the socket', async ({ page, open }, testInfo) => {
  await overBluetooth(page, open, { updates: 'new' })
  await expect(page.getByTestId('software-state')).toHaveText('Update ready')
  await expect(page.getByTestId('software-auto-text')).toContainText('Automatic updates: On.')
  await expect(page.getByTestId('software-history-row')).toHaveCount(1)
  await page.getByTestId('software-check').click()
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.counts.linkUpdates)).toContain('POST check')
  await expect(page.getByTestId('software-check-note')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).managedBle.counts.rpc)).not.toContain('machine.update.refresh')
  await shoot(page, 'updates-bluetooth-new', testInfo)
})

test('an older printer: what it has shows, and what it lacks is said in a line each, never as up to date', async ({ page, open }, testInfo) => {
  await overBluetooth(page, open, { updates: 'old' })
  await expect(page.getByTestId('software-state')).toHaveText('Update ready')
  await expect(page.getByTestId('software-auto-unavailable')).toHaveText(/Automatic updates need a newer version on .+\./)
  await expect(page.getByRole('switch', { name: 'Confirm on the printer before installing' })).toBeVisible()
  await expect(page.getByTestId('software-presence-unavailable')).toHaveCount(0)
  await expect(page.getByTestId('software-history-note')).toHaveText(/The full update history needs a newer version on .+\./)
  await page.getByTestId('software-check').click()
  await expect(page.getByTestId('software-check-note')).toHaveText(/Check now needs a newer version on .+\./)
  await expect(page.getByTestId('software-check')).toBeEnabled()
  await expect(page.getByTestId('software-state')).not.toHaveText('Up to date')
  await shoot(page, 'updates-bluetooth-old', testInfo)
})

test('System shows what the printer gives; on a printer too old to be asked, restart is said to be at the printer', async ({ page, open }, testInfo) => {
  await overBluetooth(page, open, { updates: 'new' })
  await page.evaluate(async prefix => {
    const { default: router } = await import(/* @vite-ignore */ new URL('/src/router/index.ts', location.origin).href)
    await router.push(`${prefix}/system`)
  }, PRINTER)
  await expect(page.getByTestId('system-page')).toBeVisible()
  // Klipper's restarts are under Advanced (KAN-13065).
  await page.getByTestId('system-restart-advanced').click()
  await expect(page.getByTestId('system-restart')).toContainText('Restart Klipper')
  await expect(page.getByTestId('system-page')).toContainText('MuonOS')
  // Said before any press: it is not tried and refused (KAN-13065).
  await expect(page.getByTestId('system-refused-computer')).toHaveText('At the printer or on its Wi-Fi')
  await expect(page.getByTestId('system-reboot')).toBeDisabled()
  await expect(page.getByTestId('system-run-computer')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).managedBle.counts.rpc)).not.toContain('machine.reboot')
  await expect(page.locator('body')).not.toContainText('muon-link policy')
  await shoot(page, 'system-bluetooth', testInfo)
})

test('a question that names a printer is only for that printer: if another is opened before the press, nothing is sent', async ({ page, open }) => {
  const asked: string[] = []
  page.on('request', r => { if (r.url().includes('/muon-link/restart')) asked.push(r.url()) })
  await overBluetooth(page, open, { updates: 'new', asks: true })
  await page.evaluate(async prefix => {
    const { default: router } = await import(/* @vite-ignore */ new URL('/src/router/index.ts', location.origin).href)
    await router.push(`${prefix}/system`)
  }, PRINTER)
  await page.getByTestId('system-reboot').click()
  const dialog = page.getByTestId('system-question')
  await expect(dialog).toContainText(/Restart .+\?/)
  // A shortcut or Back opens another printer while the question is open.
  await page.evaluate(async () => {
    const { cloudState } = await import(/* @vite-ignore */ new URL('/src/services/muon-cloud/state.ts', location.origin).href)
    cloudState.activePrinterId = 'another-printer'
  })
  // The question goes with its printer, so there is no yes left to press (KAN-15200).
  await expect(dialog).toHaveCount(0)
  // The page's own words for it since KAN-13065: the connection, or the printer, changed under the question.
  await expect(page.getByText(/so nothing was sent/)).toBeVisible()
  expect(asked).toEqual([])
  expect(await page.evaluate(() => (window as any).managedBle.counts.rpc)).not.toContain('machine.reboot')
})
