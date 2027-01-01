/**
 * Settings sub-pages: Wi-Fi and network, System and Updating.
 *
 * What they have to show, that every destructive action (restart, shut down,
 * stop a service, join or forget a network, the hotspot) sends nothing
 * until it has been confirmed, and that Updating can be left without
 * stopping the update. The printer's answers are laid per test by
 * usePrinter and page.route, so nothing here changes the shared mock.
 */
import { test, expect } from '../fixtures'
import { stopOnTop } from './stop-press'
import { usePrinter, PRESETS } from './printer'
import { BOXWOOD_STAGED } from '../../src/services/updates/__tests__/fixtures/boxwood-staged'

const SYSTEM_INFO = {
  system_info: {
    cpu_info: { cpu_count: 4, bits: '64bit', processor: 'aarch64', model: 'Raspberry Pi CM4', total_memory: 4 * 1024 * 1024, memory_units: 'kB' },
    distribution: { name: 'MuonOS', id: 'muonos', release_info: { version_id: '1.4.2' } },
    available_services: ['klipper', 'moonraker', 'timelapse'],
    instance_ids: { klipper: 'klipper', moonraker: 'moonraker', timelapse: 'timelapse' },
    service_state: {
      klipper: { active_state: 'active', sub_state: 'running' },
      moonraker: { active_state: 'active', sub_state: 'running' },
      timelapse: { active_state: 'inactive', sub_state: 'dead' }
    },
    virtualization: { virt_type: 'none', virt_identifier: 'none' },
    network: { wlan0: { ip_addresses: [{ family: 'ipv4', address: '192.168.1.42' }] } }
  }
}

/** An idle printer whose services are known, so the page can be driven without touching the real one. */
async function system (page: import('@playwright/test').Page, status: Record<string, unknown> = {}) {
  // The shared stand-in is in the middle of a print, heaters on. A printer a test restarts at once is cold as well as
  // idle: a warm one is asked about in other words (KAN-15200). A test of a warm one says HOT.
  const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COLD, ...status })
  printer.state.results['machine.system_info'] = SYSTEM_INFO
  for (const method of ['machine.reboot', 'machine.shutdown', 'machine.services.restart', 'machine.services.stop', 'machine.services.start', 'printer.restart', 'printer.firmware_restart', 'server.restart']) {
    printer.state.answers[method] = 'ok'
  }
  return printer
}

const COLD = { extruder: { temperature: 24, target: 0 }, heater_bed: { temperature: 24, target: 0 } }
const HOT = { extruder: { temperature: 210, target: 210 }, heater_bed: { temperature: 60, target: 60 } }

const sent = (printer: Awaited<ReturnType<typeof system>>) =>
  printer.calls.filter(c => /^(machine\.(reboot|shutdown|services\.)|printer\.(firmware_)?restart|server\.restart)/.test(c.method)).map(c => c.method)

/** Klipper stops and stays stopped: the page goes on holding what it said last. */
async function haltKlipper (page: import('@playwright/test').Page, printer: Awaited<ReturnType<typeof system>>) {
  const message = 'Shutdown due to webhooks request'
  printer.state.results['server.info'] = { klippy_state: 'shutdown', klippy_connected: true, state_message: message }
  printer.state.results['printer.info'] = { state: 'shutdown', state_message: message }
  printer.report({ ...printer.state.status, webhooks: { state: 'shutdown', state_message: message } })
  printer.notify('notify_klippy_shutdown')
  await expect(page.getByTestId('recovery-banner')).toBeVisible()
}

const PRINTING = {
  idle_timeout: { state: 'Printing' },
  print_stats: { state: 'printing', filename: 'M1_bracket.gcode', message: '' },
  virtual_sdcard: { is_active: true, progress: 0.44, file_path: 'M1_bracket.gcode' }
}

/** Since when the printer runs: how the page tells a restart from a connection that dropped (KAN-13065). */
const runsFor = (page: import('@playwright/test').Page, seconds: () => number) =>
  page.route('**/machine/proc_stats', route => route.fulfill({ json: { result: { system_uptime: seconds() } } }))

/** A press counts only where the rows have stood still for 600 ms (KAN-15200). */
const settle = (page: import('@playwright/test').Page) => page.waitForTimeout(700)

/** The two Klipper restarts are under Advanced (KAN-13065). */
const advanced = (page: import('@playwright/test').Page) => page.getByTestId('system-restart-advanced').click()
/** One of them, opened if it has to be. */
const klipperRow = (page: import('@playwright/test').Page, tid: string) => ({
  async click () {
    if (await page.getByTestId(tid).count() === 0) {
      await advanced(page)
      await settle(page)
    }
    await page.getByTestId(tid).click()
  }
})

/** One question, in the restart card or above the tabs. */
const dialog = (page: import('@playwright/test').Page) => page.getByTestId('system-question')
/** The yes takes nothing for 600 ms after the question appears. */
const ok = async (page: import('@playwright/test').Page) => {
  const yes = page.getByTestId('system-question-yes')
  await yes.scrollIntoViewIfNeeded()
  await expect(yes).toHaveAttribute('aria-disabled', 'false')
  await yes.click()
}
const cancel = async (page: import('@playwright/test').Page) => {
  await page.getByTestId('system-question-no').click()
  await settle(page)
}

test.describe('System', () => {
  test('is tiles: Restart and Shut down with the Klipper restarts under Advanced, the host, the load, the boards, programs with a ··· menu, and the logs', async ({ page, open }) => {
    await system(page)
    await open('/system')
    await expect(page.getByTestId('system-page')).toBeVisible()
    await expect(page.getByTestId('system-summary')).toContainText('1 service stopped')

    const rows = page.getByTestId('system-restart').locator('[data-row]')
    const ids = () => rows.evaluateAll(els => els.map(e => e.getAttribute('data-row')))
    await expect(rows).toHaveCount(2)
    expect(await ids()).toEqual(['computer', 'shutdown'])
    await expect(page.getByTestId('system-restart-advanced')).toHaveAttribute('aria-expanded', 'false')
    await advanced(page)
    await expect(page.getByTestId('system-restart-advanced')).toHaveAttribute('aria-expanded', 'true')
    expect(await ids()).toEqual(['computer', 'shutdown', 'klipper', 'boards'])
    // On the screen the Klipper rows come below the row that opened them.
    const top = async (tid: string) => (await page.getByTestId(tid).boundingBox())!.y
    expect(await top('system-shutdown')).toBeLessThan(await top('system-restart-advanced'))
    expect(await top('system-restart-advanced')).toBeLessThan(await top('system-restart-klipper'))
    // The emergency stop is in the printer's menu, not here.
    await expect(page.getByTestId('system-page').getByRole('button', { name: /emergency|^stop$/i })).toHaveCount(0)
    // Shut down is the only red one.
    await expect(page.getByTestId('system-shutdown')).toHaveClass(/cbtn--danger/)
    for (const id of ['system-restart-klipper', 'system-firmware-restart', 'system-reboot']) await expect(page.getByTestId(id)).not.toHaveClass(/cbtn--danger/)

    await expect(page.getByTestId('system-host')).toContainText('MuonOS 1.4.2')
    const load = page.getByTestId('system-usage')
    for (const bar of ['cpu', 'memory', 'disk', 'temperature']) await expect(load.locator(`[data-bar=${bar}]`)).toBeVisible()
    await expect(load.getByRole('meter')).toHaveCount(4)
    await expect(page.getByTestId('system-boards')).toBeVisible()

    // Programs: a state pill and one ··· menu; a stopped one has Start.
    const klipper = page.locator('[data-service=klipper]')
    await expect(klipper).toContainText('Runs the printer')
    await expect(klipper).toContainText('Running')
    await expect(page.getByTestId('system-svc-menu-klipper')).toBeVisible()
    await expect(page.locator('[data-service=timelapse]').getByRole('button', { name: 'Start' })).toBeVisible()

    const logs = page.getByTestId('system-logs')
    await expect(logs).toContainText('klippy.log')
    await expect(logs).toContainText('moonraker.log')
  })

  test('Networking information sits under Host, with the same row spacing (KAN-9221, KAN-9234)', async ({ page, open }) => {
    await system(page)
    await open('/system')
    const networking = page.getByTestId('system-networking')
    await expect(networking).toBeVisible()
    await expect(networking).toContainText('Networking information')
    await expect(networking).toContainText('Printer address')
    await expect(networking).toContainText('localhost')
    await expect(networking).toContainText('Current route')
    await expect(networking).toContainText('Connected locally')
    await expect(page.getByTestId('system-networking-copy-address')).toBeVisible()

    // Host rows stack like every other System list, not in a tiles grid.
    const hostRows = page.getByTestId('system-host').locator('.srow')
    expect(await hostRows.count()).toBeGreaterThan(1)
    const first = await hostRows.nth(0).boundingBox()
    const second = await hostRows.nth(1).boundingBox()
    expect(first && second).toBeTruthy()
    expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height - 1)
  })

  test('KAN-15200: idle but hot, Restart asks with the nozzle\'s temperature, and a Klipper restart asks first', async ({ page, open }) => {
    const printer = await system(page, HOT)
    await open('/system')
    await page.getByTestId('system-reboot').click()
    await expect(dialog(page)).toContainText('The nozzle is still at 210 °C. Its cooling fan can stop while the printer restarts.')
    await cancel(page)
    await expect(dialog(page)).toHaveCount(0)
    for (const row of ['system-restart-klipper', 'system-firmware-restart']) {
      await klipperRow(page, row).click()
      const question = dialog(page).filter({ hasText: 'The printer is busy or heating.' })
      await expect(question).toBeVisible()
      await cancel(page)
      await expect(question).toHaveCount(0)
    }
    expect(sent(printer)).toEqual([])
  })

  test('Restart Klipper runs at once when idle: a progress line, then it is back', async ({ page, open }) => {
    const printer = await system(page)
    await open('/system')
    await klipperRow(page, 'system-restart-klipper').click()
    const run = page.getByTestId('system-run-klipper')
    await expect(run).toHaveAttribute('data-phase', 'running')
    await expect(run).toContainText('Restarting Klipper…')
    await expect(page.getByTestId('system-restart-klipper')).toBeDisabled()
    await expect.poll(() => sent(printer)).toEqual(['printer.restart'])
    printer.notify('notify_klippy_disconnected')
    await expect(run).toHaveAttribute('data-phase', 'back', { timeout: 15_000 })
    await expect(run).toContainText('Klipper is back')
    await expect(run).toContainText(/took \d+ s/)
    await expect(page.getByTestId('system-restart-klipper')).toBeEnabled()
  })

  test('a restart that fails says so, with the reason in Klipper\'s words', async ({ page, open }) => {
    const printer = await system(page)
    await open('/system')
    await klipperRow(page, 'system-restart-klipper').click()
    await expect.poll(() => sent(printer)).toEqual(['printer.restart'])
    printer.state.results['server.info'] = { klippy_state: 'error' }
    printer.state.results['printer.info'] = { state: 'error', state_message: "MCU 'mcu' shutdown: Timer too close" }
    printer.notify('notify_klippy_disconnected')
    const run = page.getByTestId('system-run-klipper')
    await expect(run).toHaveAttribute('data-phase', 'failed', { timeout: 15_000 })
    await expect(run).toContainText("Klipper didn't come back")
    await expect(run).toContainText('Timer too close')
  })

  test('Restart Klipper and the boards sends a firmware restart, with its own progress line', async ({ page, open }) => {
    const printer = await system(page)
    await open('/system')
    await klipperRow(page, 'system-firmware-restart').click()
    await expect(page.getByTestId('system-run-boards')).toContainText('Restarting Klipper and the boards…')
    await expect.poll(() => sent(printer)).toEqual(['printer.firmware_restart'])
    printer.notify('notify_klippy_disconnected')
    await expect(page.getByTestId('system-run-boards')).toHaveAttribute('data-phase', 'back', { timeout: 15_000 })
  })

  test('Restart asks, says how long and what if not, shows progress while the page is cut off, and the page comes back', async ({ page, open }) => {
    const printer = await system(page)
    let uptime = 90_000
    await runsFor(page, () => uptime)
    await open('/system')
    await page.getByTestId('system-reboot').click()
    await expect(dialog(page).filter({ hasText: /Restart .+\?/ })).toBeVisible()
    await expect(dialog(page)).toContainText('1 to 2 minutes')
    await expect(dialog(page)).toContainText('switch it off and on at the printer')
    expect(sent(printer)).toEqual([])
    await cancel(page)
    expect(sent(printer)).toEqual([])

    await page.getByTestId('system-reboot').click()
    await ok(page)
    await expect.poll(() => sent(printer)).toEqual(['machine.reboot'])
    const run = page.getByTestId('system-run-computer')
    await expect(run).toContainText('Restarting')
    await expect(run).toContainText('Usually 1 to 2 minutes')
    // The connection drops and comes back while the printer goes on running: that is not "Back".
    await printer.offline()
    await page.waitForTimeout(1500)
    printer.online()
    await page.waitForTimeout(6000)
    await expect(run).toHaveAttribute('data-phase', 'running')
    uptime = 1
    await printer.offline()
    await page.waitForTimeout(1500)
    printer.online()
    await expect(run).toHaveAttribute('data-phase', 'back', { timeout: 60_000 })
    await expect(run).toContainText('Back')
  })

  test('Restart and Shut down in the command bar open this page, which asks: nothing is sent from there', async ({ page, open }) => {
    const printer = await system(page)
    await open('/')
    for (const [words, name] of [['Restart the printer', /^Restart .+\?$/], ['Shut down the printer', /^Shut down .+\?$/]] as const) {
      await page.keyboard.press('Control+k')
      const bar = page.getByTestId('command-bar')
      await expect(bar).toBeVisible()
      await bar.getByRole('textbox').fill(words)
      await bar.getByText(words, { exact: true }).click()
      await expect(page).toHaveURL(/\/system$/)
      await expect(dialog(page).getByRole('heading', { name })).toBeVisible()
      await cancel(page)
    }
    // Opened again later, the page asks nothing by itself.
    await open('/system')
    await expect(page.getByTestId('system-reboot')).toBeEnabled()
    await expect(dialog(page)).toHaveCount(0)
    expect(sent(printer)).toEqual([])
  })

  test('KAN-15200: during a print, the command bar and Quick actions lead to this page\'s question, and send nothing', async ({ page, open }) => {
    const printer = await system(page, PRINTING)
    await open('/')
    const question = async (name: RegExp) => {
      await expect(page).toHaveURL(/\/system$/)
      await expect(dialog(page).getByRole('heading', { name })).toBeVisible()
      await expect(dialog(page)).toContainText("M1_bracket stops at 44% and can't be resumed")
      await cancel(page)
      expect(sent(printer)).toEqual([])
    }
    // The first from another page; the next ones with this page already open.
    for (const [words, name] of [
      ['Restart Klipper', /^Restart Klipper on .+ during the print\?$/],
      ['Firmware restart', /^Restart Klipper and the boards on .+ during the print\?$/],
      ['Restart the printer', /^Restart .+ during the print\?$/],
      ['Shut down the printer', /^Shut down .+ during the print\?$/]
    ] as const) {
      await page.keyboard.press('Control+k')
      const bar = page.getByTestId('command-bar')
      await bar.getByRole('textbox').fill(words)
      await bar.getByText(words, { exact: true }).click()
      await question(name)
    }
    await page.getByTestId('quick-actions').first().click()
    await expect(page.getByTestId('quick-restart-reason')).toHaveCount(0)
    await page.getByTestId('quick-restart').click()
    await question(/^Restart Klipper on .+ during the print\?$/)
  })

  test.describe('a printer that checks itself before it restarts (KAN-13065)', () => {
    const COMPONENTS = ['klippy_connection', 'machine', 'muon_access', 'muon_restart']
    const COOLING = 'Still cooling, try again in a few minutes.'

    /** Its requests, and the answer to each. */
    async function checked (page: import('@playwright/test').Page, answer: () => { status: number, json: unknown }) {
      const printer = await system(page)
      printer.state.components = COMPONENTS
      const asked: string[] = []
      await page.route('**/machine/reboot', route => {
        asked.push(`${route.request().method()} ${route.request().postData() ?? ''}`.trim())
        return route.fulfill(answer())
      })
      return { printer, asked }
    }

    test('says why not, in the printer\'s own sentence, and can be asked again', async ({ page, open }) => {
      let answer: { status: number, json: unknown } = { status: 409, json: { error: { code: 409, message: COOLING }, reason: 'cooling', message: COOLING } }
      const { printer, asked } = await checked(page, () => answer)
      await runsFor(page, () => 1)
      await open('/system')
      await page.getByTestId('system-reboot').click()
      await expect(dialog(page).filter({ hasText: /Restart .+\?/ })).toBeVisible()
      expect(asked).toEqual([])
      await ok(page)
      const run = page.getByTestId('system-run-computer')
      await expect(run).toHaveAttribute('data-phase', 'failed')
      await expect(run).toContainText('Not restarted')
      await expect(run).toContainText(COOLING)
      expect(asked).toEqual(['POST'])

      answer = { status: 200, json: { result: 'ok' } }
      await settle(page)
      await page.getByTestId('system-reboot').click()
      await ok(page)
      await expect(run).toContainText('Restarting')
      await expect(run).toContainText('Usually 1 to 2 minutes')
      await expect(page.getByTestId('system-reboot')).toBeDisabled()
      await printer.offline()
      await page.waitForTimeout(1500)
      printer.online()
      await expect(run).toHaveAttribute('data-phase', 'back', { timeout: 60_000 })
      await expect(run).toContainText('Back')
      expect(asked).toEqual(['POST', 'POST'])
      expect(sent(printer), 'never the unchecked way').toEqual([])
    })

    test('Shut down is asked for in the same way, waits while the printer still cools, and says why not', async ({ page, open }) => {
      const printer = await system(page, { extruder: { temperature: 62, target: 0 } })
      printer.state.components = COMPONENTS
      const answers = [
        { status: 409, json: { error: { code: 409, message: COOLING }, reason: 'cooling', message: COOLING } },
        { status: 409, json: { error: { code: 409, message: 'x' }, reason: 'update_waiting', message: 'An update is ready.' } }
      ]
      let asked = 0
      await page.route('**/machine/shutdown', route => route.fulfill(answers[Math.min(asked++, 1)]))
      await open('/system')
      await page.getByTestId('system-shutdown').click()
      await ok(page)
      const run = page.getByTestId('system-run-shutdown')
      await expect(run).toHaveAttribute('data-phase', 'cooling')
      await expect(page.getByTestId('system-shutdown-now'), 'the printer would refuse it').toHaveCount(0)
      expect(asked).toBe(0)
      printer.report({ extruder: { temperature: 45, target: 0 } })
      await expect.poll(() => asked).toBe(1)
      await page.waitForTimeout(1500)
      await expect(run, 'its heat sink is still warm: it goes on waiting').toHaveAttribute('data-phase', 'cooling')
      await expect(run).toHaveAttribute('data-phase', 'failed', { timeout: 30_000 })
      await expect(run).toContainText('Not switched off')
      await expect(run).toContainText('An update is ready.')
      expect(asked).toBe(2)
      expect(sent(printer), 'never the unchecked way').toEqual([])
    })

    test('after five minutes says what to do and still finds it, and says so when it never went away', async ({ page, open }) => {
      await page.clock.install()
      const { printer } = await checked(page, () => ({ status: 200, json: { result: 'ok' } }))
      // Up for a day: it has not restarted, whatever was asked.
      let uptime = 86_400
      await runsFor(page, () => uptime)
      await open('/system')
      const run = page.getByTestId('system-run-computer')
      await page.getByTestId('system-reboot').click()
      await ok(page)
      await expect(run).toHaveAttribute('data-phase', 'running')
      await page.clock.runFor(95_000)
      await expect(run).toContainText("The printer didn't restart")
      await expect(run).toContainText('It is still on')

      await settle(page)
      await page.getByTestId('system-reboot').click()
      await ok(page)
      await expect(run).toHaveAttribute('data-phase', 'running')
      await printer.offline()
      await page.clock.runFor(200_000)
      await expect(run).toHaveAttribute('data-phase', 'running')
      await page.clock.runFor(110_000)
      await expect(run).toContainText('Not back yet')
      await expect(run).toContainText('switch it off and on at the printer')
      // Somebody did: it has just started.
      uptime = 20
      printer.online()
      await page.clock.runFor(60_000)
      await expect(run).toHaveAttribute('data-phase', 'back')
    })
  })

  test('while printing, Restart and Shut down are offered and ask first, saying what is lost (KAN-15200)', async ({ page, open }) => {
    const printer = await system(page, PRINTING)
    await open('/system')
    await expect(page.getByTestId('system-reboot')).toBeEnabled()
    await expect(page.getByTestId('system-shutdown')).toBeEnabled()
    await expect(page.getByTestId('system-refused-computer')).toHaveCount(0)
    await page.getByTestId('system-reboot').click()
    await expect(dialog(page)).toContainText("M1_bracket stops at 44% and can't be resumed")
    await expect(page.getByTestId('system-question-no')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
    expect(sent(printer)).toEqual([])
  })

  for (const [width, height] of [[1280, 800], [390, 844]]) {
    for (const [what, status, button] of [['during a print', PRINTING, 'Stop print and restart'], ['on an idle printer', {}, 'Restart']] as const) {
      test(`KAN-15200: a double press on Restart ${what} at ${width}x${height} sends nothing, a later yes sends once`, async ({ page, open }) => {
        await page.setViewportSize({ width, height })
        const printer = await system(page, status)
        await open('/system')
        const restart = page.getByTestId('system-reboot')
        await restart.scrollIntoViewIfNeeded()
        const box = (await restart.boundingBox())!
        const spot = [box.x + box.width / 2, box.y + box.height / 2] as const
        await page.mouse.click(...spot)
        await page.waitForTimeout(200)
        const outside = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.classList.contains('system-scrim'), spot)
        await page.mouse.click(...spot)
        if (outside) {
          await expect(dialog(page)).toHaveCount(0)
          await settle(page)
          await restart.click()
        }
        await expect(dialog(page)).toBeVisible()
        expect(sent(printer)).toEqual([])

        await expect(page.getByTestId('system-question-yes')).toHaveText(button)
        await ok(page)
        await expect.poll(() => sent(printer)).toEqual(['machine.reboot'])
      })
    }

    test(`KAN-15200: a press on the yes itself, 200 ms after it appears, at ${width}x${height} sends nothing, a later one sends once`, async ({ page, open }) => {
      await page.setViewportSize({ width, height })
      const printer = await system(page, PRINTING)
      await open('/system')
      const restart = page.getByTestId('system-reboot')
      const yes = page.getByTestId('system-question-yes')
      const middle = async (of: typeof yes) => {
        const box = (await of.boundingBox())!
        return [box.x + box.width / 2, box.y + box.height / 2] as const
      }
      // Asked once to learn where the yes is, so that the press needs no look at the page.
      await restart.click()
      await expect(page.getByTestId('system-question-no')).toBeFocused()
      await cancel(page)
      await expect(dialog(page)).toHaveCount(0)
      await restart.click()
      await expect(page.getByTestId('system-question-no')).toBeFocused()
      const place = await middle(yes)
      await cancel(page)
      await expect(dialog(page)).toHaveCount(0)

      // What the page saw: when the yes was there, and what was pressed when, by its own clock.
      await page.evaluate(() => {
        const seen = { shown: 0, presses: [] as Array<{ on: string | undefined, at: number }> }
        ;(window as any).__seen = seen
        new MutationObserver(() => {
          if (!seen.shown && document.querySelector('[data-tid=system-question-yes]')) seen.shown = performance.now()
        }).observe(document.body, { childList: true, subtree: true })
        window.addEventListener('click', event => {
          seen.presses.push({ on: (event.target as HTMLElement).closest<HTMLElement>('[data-tid]')?.dataset.tid, at: event.timeStamp })
        }, true)
      })
      await page.mouse.click(...await middle(restart))
      await page.waitForTimeout(200)
      await page.mouse.click(...place)
      const seen = await page.evaluate(() => (window as any).__seen)
      expect(seen.presses.map((p: any) => p.on)).toEqual(['system-reboot', 'system-question-yes'])
      expect(seen.presses[1].at - seen.shown, 'pressed while the yes takes nothing').toBeLessThan(600)

      await expect(dialog(page)).toBeVisible()
      expect(sent(printer)).toEqual([])
      await page.waitForTimeout(700)
      await page.mouse.click(...place)
      await expect.poll(() => sent(printer)).toEqual(['machine.reboot'])
    })
  }

  for (const [width, height] of [[1280, 800], [390, 844]]) {
    for (const where of ['at the same place', 'on "Shut down now"'] as const) {
      test(`KAN-15200: a double press on the yes to Shut down, hot, the second one ${where}, at ${width}x${height}: it cools, and nothing is sent`, async ({ page, open }) => {
        await page.setViewportSize({ width, height })
        const printer = await system(page, { extruder: { temperature: 210, target: 0 } })
        await open('/system')
        const middle = async (tid: string) => {
          const box = (await page.getByTestId(tid).boundingBox())!
          return [box.x + box.width / 2, box.y + box.height / 2] as const
        }
        const ask = async () => {
          await settle(page)
          await page.getByTestId('system-shutdown').click()
          await expect(page.getByTestId('system-question-no')).toBeFocused()
          // The same view both times, with room below the question for what comes after it.
          await page.getByTestId('system-restart').evaluate(card => card.scrollIntoView({ block: 'start', behavior: 'instant' }))
          await settle(page)
          return middle('system-question-yes')
        }
        // Once to learn where "Shut down now" will lie, then called off.
        await page.mouse.click(...await ask())
        await expect(page.getByTestId('system-shutdown-now')).toBeVisible()
        const now = await middle('system-shutdown-now')
        await settle(page)
        await page.getByTestId('system-keep-on').click()
        await expect(page.getByTestId('system-run-shutdown')).toContainText('You called it off')

        const yes = await ask()
        await page.evaluate(() => {
          const on: Array<string | undefined> = (window as any).__on = []
          window.addEventListener('click', event => { on.push((event.target as HTMLElement).closest<HTMLElement>('[data-tid]')?.dataset.tid) }, true)
        })
        await page.mouse.click(...yes)
        await page.waitForTimeout(200)
        await page.mouse.click(...(where === 'at the same place' ? yes : now))
        const on = await page.evaluate(() => (window as any).__on)
        expect(on[0]).toBe('system-question-yes')
        if (width < 600) expect(on.slice(1)).not.toContain('system-shutdown-now')
        else if (where !== 'at the same place') expect(on[1]).toBe('system-shutdown-now')
        await page.waitForTimeout(1500)
        expect(sent(printer)).toEqual([])
        await expect(dialog(page)).toHaveCount(0)
        await expect(page.getByTestId('system-run-shutdown')).toContainText('Cooling the hotend: 210 °C')
        // Its two buttons leave the line room: the temperature is not cut off.
        expect(await page.getByTestId('system-run-shutdown').locator('.srow__t').evaluate(line => line.scrollWidth - line.clientWidth)).toBeLessThanOrEqual(0)

        // Pressed on purpose, it asks, and names the heat.
        await page.getByTestId('system-shutdown-now').click()
        await expect(dialog(page)).toContainText('The nozzle is still at 210 °C. Its cooling fan can stop when the printer shuts down.')
        await ok(page)
        await expect.poll(() => sent(printer)).toEqual(['machine.shutdown'])
      })
    }
  }

  test('KAN-15200: "Stop print and shut down" cancels the print, waits until it has ended and cooled, then switches off', async ({ page, open }) => {
    const printer = await system(page, { ...PRINTING, ...HOT })
    printer.state.answers['printer.print.cancel'] = 'ok'
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await expect(page.getByTestId('system-question-yes')).toHaveText('Stop print and shut down')
    await expect(dialog(page)).toContainText(/Keep this page open until .+ has shut down\./)
    await ok(page)
    await expect.poll(() => printer.called('printer.print.cancel')).toHaveLength(1)
    await expect.poll(() => printer.gcode).toEqual(['TURN_OFF_HEATERS'])
    const run = page.getByTestId('system-run-shutdown')
    await expect(run).toHaveAttribute('data-phase', 'cooling')
    const ended = { ...printer.state.status, print_stats: { state: 'cancelled', filename: 'M1_bracket.gcode', message: '' }, idle_timeout: { state: 'Ready' }, virtual_sdcard: { is_active: false, progress: 0.44, file_path: 'M1_bracket.gcode' } }
    printer.report({ ...ended, extruder: { temperature: 120, target: 0 }, heater_bed: { temperature: 55, target: 0 } })
    await expect(run).toContainText('Cooling the hotend: 120 °C')
    expect(sent(printer)).toEqual([])
    printer.report({ ...ended, extruder: { temperature: 45, target: 0 }, heater_bed: { temperature: 40, target: 0 } })
    await expect.poll(() => sent(printer)).toEqual(['machine.shutdown'])
    await expect(run).toContainText('Shut down sent')
    expect(printer.called('printer.print.cancel')).toHaveLength(1)
  })

  test('KAN-15200: Restart while a shut down waits: nothing goes off under its question, and its yes ends the wait', async ({ page, open }) => {
    const printer = await system(page, { extruder: { temperature: 62, target: 0 } })
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await ok(page)
    const run = page.getByTestId('system-run-shutdown')
    await expect(run).toHaveAttribute('data-phase', 'cooling')
    // The row is scrolled to 600 ms after the yes, and takes presses a moment after that.
    await settle(page)
    await settle(page)
    await page.getByTestId('system-reboot').click()
    printer.report({ ...printer.state.status, extruder: { temperature: 40, target: 0 } })
    await page.waitForTimeout(1500)
    expect(sent(printer)).toEqual([])
    await ok(page)
    await expect.poll(() => sent(printer)).toEqual(['machine.reboot'])
    await expect(run).toContainText('You chose Restart')
    await page.waitForTimeout(1500)
    expect(sent(printer)).toEqual(['machine.reboot'])
  })

  for (const row of ['system-reboot', 'system-shutdown']) {
    test(`KAN-15200: the printer starts something under the question (${row}): the yes sends nothing, and the page says so`, async ({ page, open }) => {
      const printer = await system(page)
      await open('/system')
      await page.getByTestId(row).click()
      await expect(dialog(page)).toBeVisible()
      await expect(dialog(page)).not.toContainText('busy')
      printer.report({ ...printer.state.status, idle_timeout: { state: 'Printing' }, ...HOT })
      await ok(page)
      await expect(dialog(page)).toHaveCount(0)
      await expect(page.getByText('The printer started something, so nothing was sent. Press it again.')).toBeVisible()
      expect(sent(printer)).toEqual([])
      expect(printer.gcode).toEqual([])
      // Pressed again, the question says what goes on.
      await settle(page)
      await page.getByTestId(row).click()
      await expect(dialog(page)).toContainText('The printer is busy.')
    })
  }

  test('KAN-15200: the connection drops under the question: it closes, says that nothing was sent, and nothing is', async ({ page, open }) => {
    const printer = await system(page, PRINTING)
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await expect(dialog(page)).toBeVisible()
    await printer.dropSocket()
    await expect(page.getByText(/so nothing was sent/)).toBeVisible()
    await expect(dialog(page)).toHaveCount(0)
    await expect.poll(() => printer.socketOpens).toBeGreaterThan(1)
    expect(sent(printer)).toEqual([])
    expect(printer.called('printer.print.cancel')).toEqual([])
  })

  test('KAN-15200: a yes that the printer does not answer within 3 s lapses: nothing is sent, not later either', async ({ page, open }) => {
    const printer = await system(page, PRINTING)
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await expect(dialog(page)).toBeVisible()
    printer.state.dropOn['server.info'] = true
    await ok(page)
    await expect(page.getByTestId('system-checking')).toHaveText('Asking the printer…')
    await expect(page.getByText(/Control can't reach .+, so nothing was sent\. Try again when it answers\./)).toBeVisible()
    await expect(page.getByTestId('system-checking')).toHaveCount(0)
    expect(sent(printer)).toEqual([])
    // It answers again: the yes is over.
    delete printer.state.dropOn['server.info']
    await page.waitForTimeout(3000)
    expect(sent(printer)).toEqual([])
    expect(printer.called('printer.print.cancel')).toEqual([])
    expect(printer.gcode).toEqual([])
  })

  test('KAN-15200: Klipper has halted in the middle of a print: Shut down speaks of no print and goes', async ({ page, open }) => {
    const printer = await system(page, { ...PRINTING, ...HOT })
    await open('/system')
    await haltKlipper(page, printer)
    await page.getByTestId('system-shutdown').click()
    await expect(dialog(page).getByRole('heading', { name: /^Shut down .+\?$/ })).not.toContainText('print')
    await expect(dialog(page)).toContainText("Control can't see how hot it is.")
    await expect(dialog(page)).not.toContainText('M1_bracket')
    await ok(page)
    await expect.poll(() => sent(printer)).toEqual(['machine.shutdown'])
    expect(printer.called('printer.print.cancel')).toEqual([])
    await expect(page.getByTestId('system-run-shutdown')).toContainText('Shut down sent')
  })

  test('KAN-15200: "Shut down now" on a printer that cools and is busy asks once more, then goes', async ({ page, open }) => {
    const printer = await system(page, { idle_timeout: { state: 'Printing' }, extruder: { temperature: 210, target: 0 } })
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await ok(page)
    await settle(page)
    await settle(page)
    await page.getByTestId('system-shutdown-now').click()
    await expect(dialog(page)).toContainText("The printer is busy. What it's doing now stops.")
    await expect(page.getByTestId('system-question-no')).toHaveText('Keep waiting')
    await page.waitForTimeout(1500)
    expect(sent(printer)).toEqual([])
    await page.getByTestId('system-question-yes').click()
    await expect.poll(() => sent(printer)).toEqual(['machine.shutdown'])
  })

  test('KAN-15200: a question asked for from the services, far down the page, comes into view, and a second row points to it', async ({ page, open }) => {
    const printer = await system(page, PRINTING)
    await open('/system')
    await page.getByTestId('system-svc-menu-klipper').click()
    await page.getByTestId('system-svc-restart-klipper').click()
    const no = page.getByTestId('system-question-no')
    const inReach = () => page.evaluate(() => ['system-question', 'system-question-no', 'system-question-yes'].every(tid => {
      const box = document.querySelector(`[data-tid=${tid}]`)!.getBoundingClientRect()
      return [box.top + 2, box.bottom - 2].every(y => document.elementFromPoint(box.left + box.width / 2, y)?.closest('[data-tid=system-question]'))
    }))
    await expect(no).toBeFocused()
    await expect.poll(inReach).toBe(true)
    await page.waitForTimeout(700)
    if (await page.locator('.system-grip').count()) {
      expect(await page.getByTestId('system-shutdown').evaluate(el => !!el.closest('[inert]'))).toBe(true)
    } else {
      await page.getByTestId('system-shutdown').click()
      await expect(page.getByText('Answer the question first.')).toBeVisible()
    }
    await expect(no).toBeFocused()
    await cancel(page)
    expect(sent(printer)).toEqual([])
  })

  /** Seen and reachable: between the top bar and the tab bar, nothing lying over it. */
  const clear = (page: import('@playwright/test').Page, tids: string[]) => page.evaluate(tids => tids.filter(tid => {
    const el = document.querySelector(`[data-tid=${tid}]`)!
    const box = el.getBoundingClientRect()
    return ![box.top + 2, box.bottom - 2].every(y => el.contains(document.elementFromPoint(box.left + box.width / 2, y)))
  }), tids)

  for (const [width, height] of [[390, 844], [390, 560], [844, 330]]) {
    test(`KAN-15200: the question opens with its answers in view at ${width}x${height}, and so does the waiting row`, async ({ page, open }) => {
      await page.setViewportSize({ width, height })
      const printer = await system(page, { extruder: { temperature: 210, target: 210 } })
      await open('/system')
      await settle(page)
      // Pressed from as high up as the row can be, so the question grows downwards out of sight.
      await page.getByTestId('system-shutdown').evaluate(button => window.scrollBy(0, button.getBoundingClientRect().bottom - window.innerHeight + 90))
      await page.getByTestId('system-shutdown').click()
      await expect(page.getByTestId('system-question-no')).toBeFocused()
      const sheet = await page.locator('.system-grip').count()
      if (sheet) await dialog(page).evaluate(el => { el.scrollTop = el.scrollHeight })
      await expect.poll(() => clear(page, ['system-question-no', 'system-question-yes'])).toEqual([])
      if (sheet) await dialog(page).evaluate(el => { el.scrollTop = 0 })
      // Where more text follows below the answers, a soft edge says so.
      const edge = () => page.locator('.sys__ask-acts').evaluate(el => getComputedStyle(el, '::before').backgroundImage)
      const tall = await dialog(page).evaluate(q => {
        const bar = document.querySelector('.app-tab-bar__tabs')?.getBoundingClientRect()
        const room = window.innerHeight - document.querySelector('.app-header')!.getBoundingClientRect().bottom - (bar?.height ? window.innerHeight - bar.top : 0) - 16
        return (q as HTMLElement).offsetHeight > room
      })
      await expect.poll(edge).toContain(!sheet && tall ? 'linear-gradient' : 'none')
      // The title is under the top bar, not behind it; all of the question where it fits.
      const fits = await dialog(page).evaluate(q => (q as HTMLElement).offsetHeight < window.innerHeight - 160)
      await expect.poll(() => clear(page, fits ? ['system-question'] : [])).toEqual([])
      const header = (await page.locator('.app-header').boundingBox())!
      expect((await page.locator('#system-question-title').boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)
      expect(sent(printer)).toEqual([])
      await ok(page)
      await expect(page.getByTestId('system-run-shutdown')).toHaveAttribute('data-phase', 'cooling')
      await expect.poll(() => clear(page, ['system-keep-on', 'system-shutdown-now'])).toEqual([])
      // Its words keep a readable column beside, or above, the two buttons.
      expect((await page.locator('[data-tid=system-run-shutdown] .srow__text').boundingBox())!.width).toBeGreaterThanOrEqual(180)
    })
  }

  for (const [asked, other] of [['system-shutdown', 'system-reboot'], ['system-reboot', 'system-shutdown']]) {
    test(`KAN-15200: a question scrolled partly away, a double press on ${other}: the second press is not its yes`, async ({ page, open, hasTouch }) => {
      await page.setViewportSize({ width: hasTouch ? 390 : 1280, height: 844 })
      const printer = await system(page, PRINTING)
      await open('/system')
      if (hasTouch) await page.getByTestId(other).evaluate(row => window.scrollBy(0, row.getBoundingClientRect().top - 190))
      await page.getByTestId(asked).click()
      await expect(page.getByTestId('system-question-no')).toBeFocused()
      await settle(page)
      if (hasTouch) {
        const before = await dialog(page).boundingBox()
        await page.mouse.wheel(0, 500)
        await settle(page)
        expect(await dialog(page).boundingBox()).toEqual(before)
        const box = (await page.getByTestId(other).boundingBox())!
        const x = box.x + box.width / 2
        const y = box.y + box.height / 2
        await page.mouse.click(x, y)
        await page.waitForTimeout(150)
        await page.mouse.click(x, y)
        await page.waitForTimeout(500)
        // On the page behind, the press calls the question off. On the sheet's own words it does nothing.
        if (y < before!.y) await expect(dialog(page)).toHaveCount(0)
        else await expect(dialog(page)).toContainText(asked === 'system-reboot' ? 'Restart' : 'Shut down')
        expect(sent(printer)).toEqual([])
        expect(printer.called('printer.print.cancel')).toEqual([])
        return
      }
      // Scrolled on by as far as the row's button lies under the yes: brought back, the yes lands where it was.
      const at = await page.evaluate(([other]) => {
        const middle = (tid: string) => {
          const box = document.querySelector(`[data-tid=${tid}]`)!.getBoundingClientRect()
          return { x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.top }
        }
        const header = document.querySelector('.app-header')!.getBoundingClientRect().bottom
        const q = middle('system-question').top
        // First the question where the page puts one that was above the screen; then on by the distance.
        window.scrollBy(0, q - header - 8)
        const yes = middle('system-question-yes')
        window.scrollBy(0, middle(other).y - yes.y)
        return { ...middle(other), hidden: header - middle('system-question').top }
      }, [other])
      expect(at.hidden).toBeGreaterThan(50)
      expect(at.hidden).toBeLessThan(230)
      await page.mouse.click(at.x, at.y)
      await page.waitForTimeout(150)
      // The yes has come to where the finger is.
      expect(await page.evaluate(({ x, y }) => (document.elementFromPoint(x, y)?.closest('[data-tid]') as HTMLElement | null)?.dataset.tid, at)).toBe('system-question-yes')
      await page.mouse.click(at.x, at.y)
      await page.waitForTimeout(800)
      await expect(dialog(page)).toBeVisible()
      expect(sent(printer)).toEqual([])
      expect(printer.called('printer.print.cancel')).toEqual([])
    })
  }

  test('KAN-15200: the window grows by 50 px under a sheet above the tabs: a press right then is not its yes', async ({ page, open }) => {
    await page.setViewportSize({ width: 390, height: 600 })
    const printer = await system(page, PRINTING)
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await expect(page.getByTestId('system-question-no')).toBeFocused()
    await expect(page.locator('.system-grip')).toBeVisible()
    await settle(page)
    const yes = page.getByTestId('system-question-yes')
    const before = (await yes.boundingBox())!
    await page.setViewportSize({ width: 390, height: 650 })
    await expect.poll(async () => (await yes.boundingBox())!.y - before.y, { intervals: [5] }).toBeGreaterThan(30)
    const after = (await yes.boundingBox())!
    await page.mouse.click(after.x + after.width / 2, after.y + after.height / 2)
    await page.waitForTimeout(100)
    await expect(dialog(page)).toBeVisible()
    expect(printer.called('printer.print.cancel')).toEqual([])
    await page.waitForTimeout(700)
    await yes.click()
    await expect.poll(() => printer.called('printer.print.cancel')).toHaveLength(1)
  })

  test('while printing, Restart Klipper asks "Stop print and restart" and says where the print stops', async ({ page, open }) => {
    const printer = await system(page, PRINTING)
    await open('/system')
    await klipperRow(page, 'system-restart-klipper').click()
    await expect(dialog(page).getByRole('heading', { name: /^Restart Klipper on .+ during the print\?$/ })).toBeVisible()
    await expect(dialog(page)).toContainText("M1_bracket stops at 44% and can't be resumed")
    await expect(page.getByTestId('system-question-yes')).toHaveText('Stop print and restart')
    await expect(page.getByTestId('system-question-no')).toHaveText('Keep printing')
    await cancel(page)
    expect(sent(printer)).toEqual([])

    await klipperRow(page, 'system-restart-klipper').click()
    await ok(page)
    await expect.poll(() => sent(printer)).toEqual(['printer.restart'])
  })

  test('Shut down asks with the hotend\'s temperature, then the page says it was sent, not that it is off', async ({ page, open }) => {
    const printer = await system(page, { extruder: { temperature: 34, target: 0 } })
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await expect(dialog(page).getByRole('heading', { name: /Shut down .*\?/ })).toBeVisible()
    await expect(dialog(page)).toContainText('Hotend is 34 °C: safe to shut down.')
    expect(sent(printer)).toEqual([])
    await ok(page)
    await expect.poll(() => sent(printer)).toEqual(['machine.shutdown'])
    // This older printer gives no answer, so the page doesn't claim it is off.
    await expect(page.getByTestId('system-run-shutdown')).toContainText('Shut down sent')
    await printer.offline()
    await expect(page.getByTestId('system-off')).toHaveCount(0)
  })

  test('Shut down with a hot hotend waits for the fan to cool it below 50 °C, then powers off', async ({ page, open }) => {
    const printer = await system(page, { extruder: { temperature: 62, target: 0 } })
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await expect(dialog(page)).toContainText('Hotend is 62 °C: the fan cools it below 50 °C first')
    await ok(page)
    const run = page.getByTestId('system-run-shutdown')
    await expect(run).toHaveAttribute('data-phase', 'cooling')
    await expect(run).toContainText('Cooling the hotend: 62 °C')
    await page.waitForTimeout(1200)
    expect(sent(printer)).toEqual([])
    printer.report({ extruder: { temperature: 48, target: 0 } })
    await expect.poll(() => sent(printer)).toEqual(['machine.shutdown'])
  })

  test('a program\'s ··· menu: Restart shows progress then back; Stop asks first; Moonraker has no Stop', async ({ page, open }) => {
    const printer = await system(page)
    await open('/system')
    await page.getByTestId('system-svc-menu-klipper').click()
    await expect(page.getByTestId('system-svc-log-klipper')).toBeVisible()
    await page.getByTestId('system-svc-stop-klipper').click()
    await expect(dialog(page).getByRole('heading', { name: 'Stop klipper?' })).toBeVisible()
    await cancel(page)
    expect(sent(printer)).toEqual([])

    await page.getByTestId('system-svc-menu-klipper').click()
    await page.getByTestId('system-svc-restart-klipper').click()
    await expect.poll(() => printer.called('machine.services.restart')).toEqual([{ service: 'klipper' }])
    const run = page.getByTestId('system-run-svc-klipper')
    await expect(run).toContainText('Restarting klipper…')
    printer.notify('notify_klippy_disconnected')
    await expect(run).toHaveAttribute('data-phase', 'back', { timeout: 15_000 })
    expect(printer.called('machine.services.stop')).toEqual([])

    await page.getByTestId('system-svc-menu-moonraker').click()
    await expect(page.getByTestId('system-svc-restart-moonraker')).toBeVisible()
    await expect(page.getByTestId('system-svc-stop-moonraker')).toHaveCount(0)
  })

  test('a stopped program starts at once, as it did, and the logs are download rows', async ({ page, open }) => {
    const printer = await system(page)
    await open('/system')
    await page.locator('[data-service=timelapse]').getByRole('button', { name: 'Start' }).click()
    await expect.poll(() => printer.called('machine.services.start')).toEqual([{ service: 'timelapse' }])

    await expect(page.getByTestId('system-log-klippy.log')).toHaveText('Download')
    await expect(page.getByTestId('system-log-moonraker.log')).toHaveText('Download')
  })

  test('buttons are v3 pills: 40px on a desktop, 44px tap targets on a phone', async ({ page, open, isMobile }) => {
    await system(page)
    await open('/system')
    await advanced(page)
    for (const id of ['system-restart-klipper', 'system-shutdown', 'system-svc-menu-klipper']) {
      const box = await page.getByTestId(id).boundingBox()
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(isMobile ? 44 : 32)
    }
  })

  test('fits the screen with nothing cut off', async ({ page, open }) => {
    await system(page)
    await open('/system')
    await expect(page.getByTestId('system-power')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})

test.describe('Wi-Fi and network', () => {
  /** Every request that would change something on the printer's network, with its path. */
  function watchChanges (page: import('@playwright/test').Page) {
    const changes: string[] = []
    page.on('request', request => {
      if (/\/server\/aux\/(wifi|ap)/.test(request.url()) && request.method() !== 'GET') changes.push(`${request.method()} ${new URL(request.url()).pathname}`)
    })
    return changes
  }

  test('shows the network it is on as a tile, the others as a list, and the hotspot', async ({ page, open }) => {
    const printer = await usePrinter(page)
    printer.state.results['machine.system_info'] = SYSTEM_INFO
    await open('/wifi')
    await expect(page.getByTestId('wifi-page')).toBeVisible()

    const now = page.getByTestId('wifi-connected')
    await expect(now.getByTestId('wifi-connected-name')).toHaveText('Workshop')
    await expect(page.getByTestId('wifi-box')).toContainText('Online')
    await expect(now).toContainText('192.168.1.42')
    await expect(now.getByRole('button', { name: 'Forget this network' })).toBeVisible()

    const list = page.getByTestId('wifi-networks')
    await expect(list.locator('[data-ssid="Workshop-2G"]')).toContainText('Connect')
    // The network it is on is above the list, in the same box, not repeated in it.
    await expect(list.locator('[data-ssid="Workshop"]')).toHaveCount(0)
    // Scan sits in the Wi-Fi box header now (KAN-3607), not under the list.
    await expect(page.getByTestId('wifi-box').getByRole('button', { name: 'Scan' })).toBeVisible()

    const hotspot = page.getByTestId('hotspot-card')
    await expect(hotspot).toContainText('Hotspot')
    await expect(hotspot).toContainText('Turning it on drops the current connection')
    // No On/Off pill (KAN-9222): the switch shows the state.
    await expect(page.getByTestId('hotspot-state')).toHaveCount(0)
    await expect(hotspot.getByRole('switch', { name: 'Hotspot on' })).toHaveAttribute('aria-checked', 'false')

    await expect(page.getByTestId('wifi-ethernet')).toHaveCount(0)
  })

  test('has no Ethernet entry, and the Wi-Fi box, Bluetooth and Hotspot are stacked (KAN-2044, KAN-3607)', async ({ page, open }, testInfo) => {
    const printer = await usePrinter(page)
    printer.state.results['machine.system_info'] = SYSTEM_INFO
    await open('/wifi')
    await expect(page.getByTestId('wifi-page')).toBeVisible()
    await expect(page.getByTestId('hotspot-card')).toBeVisible()
    await expect(page.getByTestId('wifi-connected')).toBeVisible()
    await expect(page.getByTestId('wifi-page').getByText('Ethernet')).toHaveCount(0)
    await expect(page.getByRole('menuitem', { name: /ethernet/i })).toHaveCount(0)

    const wifi = await page.getByTestId('wifi-box').boundingBox()
    const hotspot = await page.getByTestId('hotspot-card').boundingBox()
    expect(wifi && hotspot).toBeTruthy()
    expect(hotspot!.y).toBeGreaterThanOrEqual(wifi!.y + wifi!.height - 1)

    await page.getByTestId('wifi-page').screenshot({ path: `e2e/control/screenshots/wifi-tidy-${testInfo.project.name}.png` })
  })

  test('joining a network asks first and sends nothing until Proceed', async ({ page, open }) => {
    await usePrinter(page)
    const changes = watchChanges(page)
    await page.route('**/server/aux/wifi/connect', route => route.fulfill({ json: {} }))
    await page.route('**/server/aux/wifi/switch_up**', route => route.fulfill({ json: {} }))
    await open('/wifi')
    await page.getByTestId('wifi-networks').locator('[data-ssid="Guest"]').getByRole('button', { name: 'Connect' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: /cancel/i }).click()
    expect(changes).toEqual([])

    await page.getByTestId('wifi-networks').locator('[data-ssid="Guest"]').getByRole('button', { name: 'Connect' }).click()
    await page.getByTestId('wifi-proceed').click()
    await expect.poll(() => changes.length).toBeGreaterThan(0)
  })

  test('the hotspot has its name and password as fields, the password readable until the eye hides it, and changing them is a separate step', async ({ page, open }) => {
    await usePrinter(page)
    const changes = watchChanges(page)
    await open('/wifi')
    const hotspot = page.getByTestId('hotspot-card')
    await expect(page.getByTestId('hotspot-state')).toHaveCount(0)
    await expect(hotspot.getByLabel('Name (SSID)')).toHaveValue('Muon-boxwood-367a')
    // The known key starts shown, readable (KAN-9222).
    const password = hotspot.getByLabel('Password', { exact: true })
    await expect(password).toHaveValue('muon-setup')
    await expect(password).toHaveAttribute('type', 'text')
    // Fields are read-only until "Change the name or password"; opening that sends nothing.
    await expect(hotspot.getByLabel('Name (SSID)')).toBeDisabled()
    await page.getByTestId('hotspot-edit').click()
    await expect(hotspot.getByLabel('Name (SSID)')).toBeEnabled()
    await expect(page.getByTestId('hotspot-apply')).toBeDisabled()
    expect(changes).toEqual([])
  })

  test('forgetting the current network is one red button on its tile', async ({ page, open }) => {
    await usePrinter(page)
    await open('/wifi')
    const forget = page.getByTestId('wifi-connected').getByTestId('wifi-forget')
    await expect(forget).toHaveClass(/cbtn--danger/)
  })

  test('fits the screen with nothing cut off', async ({ page, open }) => {
    await usePrinter(page)
    await open('/wifi')
    await expect(page.getByTestId('wifi-connected')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})

test.describe('Updating', () => {
  const INSTALLING = { state: 'installing', current_version: '0.9.3', target_version: '0.9.4', update_available: true, progress: 58, install: { phase: 'installing', job_id: 'job-1', progress: 58 } }

  /** What the page tried to install or activate: nothing here should ever do that. */
  function watchInstalls (page: import('@playwright/test').Page) {
    const installs: string[] = []
    page.on('request', request => {
      if (/\/server\/aux\/update\//.test(request.url()) && request.method() !== 'GET') installs.push(`${request.method()} ${new URL(request.url()).pathname}`)
    })
    return installs
  }

  test('shows the install in the frame: percent, step, bar, each step, and the warning', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/update/status', route => route.fulfill({ json: INSTALLING }))
    const installs = watchInstalls(page)
    await open('/updating')
    const screen = page.getByTestId('updating-installing')
    await expect(screen).toBeVisible()
    await expect(screen).toContainText('Installing update')
    await expect(screen.getByTestId('updating-percent')).toContainText('58')
    await expect(screen).toContainText('Step 1 of 4')
    await expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '58')
    for (const step of ['Installing', 'Restarting', 'Verifying', 'Complete']) await expect(screen).toContainText(step)
    await expect(screen.getByTestId('updating-warning')).toContainText('Do not power off.')
    // The frame is still there: the top bar and its E-STOP are not hidden by the update.
    await expect(page.getByTestId('page-title')).toBeVisible()
    expect(installs).toEqual([])
  })

  test('has a way back to Overview, and leaving does not stop or forget the update', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/update/status', route => route.fulfill({ json: INSTALLING }))
    const installs = watchInstalls(page)
    await open('/updating')
    await page.getByTestId('updating-leave').click()
    await expect(page).toHaveURL(/\/boxwood-367a\/?$/)
    expect(installs).toEqual([])
    // The page remembers the install, so the bar on every page still follows it.
    const remembered = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('muon3d.update.')).map(([, v]) => JSON.parse(v).phase))
    expect(remembered).toEqual(['installing'])
  })

  test('with no update under way it says so, offers the way back, and installs nothing', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/update/status', route => route.fulfill({ json: { state: 'idle', current_version: '0.9.3', update_available: true, target_version: '0.9.4' } }))
    const installs = watchInstalls(page)
    await open('/updating')
    await expect(page.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible()
    await expect(page.getByTestId('updating-leave')).toBeVisible()
    await expect(page.getByTestId('updating-warning')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /install|activate/i })).toHaveCount(0)
    expect(installs).toEqual([])
  })

  test('an install that never ended does not show a banner or the Updating screen on a load', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/update/status', route => route.fulfill({ json: { state: 'idle', current_version: '0.9.3', session: null } }))
    // Verifying, last heard of three hours ago: past any restart budget (the unit tests cover clearing it and a reload).
    await page.addInitScript(([k, seen]) => {
      localStorage.setItem(k, JSON.stringify({ jobId: null, phase: 'verifying', from: null, to: '0.9.4', progress: null, seenAt: seen, lostAt: null, budgetMs: 1_200_000 }))
    }, ['muon3d.update.boxwood-367a', Date.now() - 3 * 3_600_000] as const)
    await open('/')
    await expect(page.getByTestId('overview-page').or(page.getByTestId('page-title')).first()).toBeVisible()
    await expect(page.getByTestId('update-banner')).toHaveCount(0)
    await expect(page.getByText('Verifying update')).toHaveCount(0)
    await expect(page.getByRole('status').filter({ hasText: /Restarting|Restart delayed/ })).toHaveCount(0)
  })
})

/** The requests that would change the printer's network, with their query and body. */
function watchCalls (page: import('@playwright/test').Page) {
  const calls: Array<{ method: string, path: string, query: string, body: string }> = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (/\/server\/aux\/wifi\//.test(url.pathname) && request.method() !== 'GET') {
      calls.push({ method: request.method(), path: url.pathname.replace('/server/aux', ''), query: url.search, body: request.postData() ?? '' })
    }
  })
  return calls
}

test.describe('Wi-Fi: every change asks first and sends the right call', () => {
  test('Disconnect asks, sends nothing until confirmed, then POST /wifi/disconnect', async ({ page, open }) => {
    await usePrinter(page)
    const calls = watchCalls(page)
    await open('/wifi')
    await page.getByTestId('wifi-connected').getByTestId('wifi-disconnect').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    expect(calls).toEqual([])
    await dialog.getByRole('button', { name: /cancel/i }).click()
    expect(calls).toEqual([])

    await page.getByTestId('wifi-connected').getByTestId('wifi-disconnect').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}`)).toEqual(['POST /wifi/disconnect'])
  })

  test('Forget on the connected network warns that the page may be lost, and sends nothing until confirmed, then DELETE /wifi/forget', async ({ page, open }) => {
    await usePrinter(page)
    const calls = watchCalls(page)
    await open('/wifi')
    await page.getByTestId('wifi-connected').getByTestId('wifi-forget').click()
    const dialog = page.getByRole('dialog', { name: 'Forget Workshop?' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('You may lose this page')
    await expect(dialog).toContainText('drop off this network')
    expect(calls).toEqual([])
    await dialog.getByTestId('confirm-cancel').click()
    expect(calls).toEqual([])

    await page.getByTestId('wifi-connected').getByTestId('wifi-forget').click()
    await page.getByRole('dialog', { name: 'Forget Workshop?' }).last().getByTestId('confirm-ok').click()
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}${c.query}`)).toEqual(['DELETE /wifi/forget?ssid=Workshop'])
  })

  test('joining an open network sends POST /wifi/connect with its name, only after Proceed', async ({ page, open }) => {
    await usePrinter(page)
    // The printer has not saved Guest: asking for its details fails, so it is joined with a new connection.
    await page.route('**/server/aux/wifi/show**', route => (route.request().url().includes('ssid=Guest') ? route.fulfill({ status: 404, json: {} }) : route.fallback()))
    const calls = watchCalls(page)
    await open('/wifi')
    await expect(page.getByTestId('wifi-networks').locator('[data-ssid="Guest"]')).toBeVisible()
    await page.getByTestId('wifi-networks').locator('[data-ssid="Guest"]').getByRole('button', { name: 'Connect' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    expect(calls).toEqual([])
    await page.getByTestId('wifi-proceed').click()
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}`)).toEqual(['POST /wifi/connect'])
    expect(JSON.parse(calls[0].body)).toMatchObject({ ssid: 'Guest' })
  })

  test('joining a saved network sends POST /wifi/connect with no password, never /wifi/up, only after Proceed', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/wifi/connect', route => route.fulfill({ json: {} }))
    const calls = watchCalls(page)
    await open('/wifi')
    await page.getByTestId('wifi-networks').locator('[data-ssid="Workshop-2G"]').getByRole('button', { name: 'Connect' }).click()
    expect(calls).toEqual([])
    await page.getByTestId('wifi-proceed').click()
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}${c.query}`)).toEqual(['POST /wifi/connect'])
    const body = JSON.parse(calls[0].body)
    expect(body).toEqual({ ssid: 'Workshop-2G' })
  })

  test('the hotspot switch turns it on with POST /wifi/ap/up (it asks first only when this page is reached over the hotspot)', async ({ page, open }) => {
    await usePrinter(page)
    const calls = watchCalls(page)
    await open('/wifi')
    await expect(page.getByTestId('hotspot-state')).toHaveCount(0)
    await expect(page.getByTestId('hotspot-card').getByRole('switch', { name: 'Hotspot on' })).toHaveAttribute('aria-checked', 'false')
    expect(calls).toEqual([])
    await page.getByTestId('hotspot-switch').click()
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}`)).toEqual(['POST /wifi/ap/up'])
  })

  test('a row shows its channel, speed and frequency in sight, and Forget sits apart from Connect', async ({ page, open }) => {
    await usePrinter(page)
    await open('/wifi')
    const row = page.getByTestId('wifi-networks').locator('[data-ssid="Workshop-2G"]')
    await expect(row.getByTestId('wifi-detail')).toContainText(/channel 6 · 130 Mbps · 2437 MHz/)
    const [forget, connect] = [await row.getByTestId('wifi-forget').boundingBox(), await row.getByRole('button', { name: 'Connect' }).boundingBox()]
    expect(connect!.x - (forget!.x + forget!.width)).toBeGreaterThanOrEqual(12)
  })
})

const PANEL_NOTE = "Do this at the printer's screen"
const PANEL_ONLY = { error: { code: 403, message: 'panel_only' } }

test.describe('Wi-Fi on a printer with MuonOS #492 (KAN-1799): panel-only routes', () => {
  // The Aux API is plain HTTP, so these are answered with page.route, not usePrinter's websocket answers.
  const hotspotOn = (page: import('@playwright/test').Page) => page.route('**/server/aux/wifi/ap/device/status', route => route.fulfill({ json: { device: 'ap0', device_type: 'wifi', state: 'connected', connection: 'ap0-con' } }))

  test('Disconnect that the printer refuses says so, and the button gives way to the note', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/wifi/disconnect', route => route.fulfill({ status: 403, json: PANEL_ONLY }))
    const calls = watchCalls(page)
    await open('/wifi')
    await page.getByTestId('wifi-connected').getByTestId('wifi-disconnect').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}`)).toEqual(['POST /wifi/disconnect'])
    await expect(page.getByText(PANEL_NOTE, { exact: false }).first()).toBeVisible()
    await expect(page.getByTestId('wifi-disconnect-panel')).toHaveText(PANEL_NOTE)
    await expect(page.getByTestId('wifi-disconnect')).toHaveCount(0)
  })

  test('Disconnect on a printer without #492 still sends POST /wifi/disconnect and keeps its button', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/wifi/disconnect', route => route.fulfill({ json: {} }))
    const calls = watchCalls(page)
    await open('/wifi')
    await page.getByTestId('wifi-connected').getByTestId('wifi-disconnect').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}`)).toEqual(['POST /wifi/disconnect'])
    await expect(page.getByTestId('wifi-disconnect')).toBeVisible()
    await expect(page.getByTestId('wifi-disconnect-panel')).toHaveCount(0)
  })

  test('turning the hotspot off that the printer refuses says so, and the switch gives way to the note', async ({ page, open }) => {
    await usePrinter(page)
    await hotspotOn(page)
    await page.route('**/server/aux/wifi/ap/down', route => route.fulfill({ status: 403, json: PANEL_ONLY }))
    const calls = watchCalls(page)
    await open('/wifi')
    await expect(page.getByTestId('hotspot-state')).toHaveCount(0)
    await expect(page.getByTestId('hotspot-card').getByRole('switch', { name: 'Hotspot on' })).toHaveAttribute('aria-checked', 'true')
    await page.getByTestId('hotspot-switch').click()
    const proceed = page.getByRole('dialog').getByRole('button', { name: /proceed/i })
    if (await proceed.isVisible().catch(() => false)) await proceed.click()
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}`)).toEqual(['POST /wifi/ap/down'])
    await expect(page.getByTestId('hotspot-off-panel')).toHaveText(PANEL_NOTE)
    await expect(page.getByTestId('hotspot-switch')).toHaveCount(0)
    await expect(page.getByText(PANEL_NOTE, { exact: false }).first()).toBeVisible()
  })

  async function editHotspot (page: import('@playwright/test').Page) {
    await page.getByTestId('hotspot-edit').click()
    await page.getByTestId('hotspot-card').getByLabel('Password', { exact: true }).fill('a-new-passphrase')
    await page.getByTestId('hotspot-apply').click()
    const proceed = page.getByRole('dialog').getByRole('button', { name: /proceed/i })
    if (await proceed.isVisible().catch(() => false)) await proceed.click()
  }

  test('changing the hotspot falls back from a refused /wifi/ap/modify to POST /wifi/ap/change, and says to confirm at the printer', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/wifi/ap/modify', route => route.fulfill({ status: 403, json: PANEL_ONLY }))
    await page.route('**/server/aux/wifi/ap/change', route => route.fulfill({ status: 202, json: { challenge_id: 'c1', expires_at: 1 } }))
    const calls = watchCalls(page)
    await open('/wifi')
    await expect(page.getByTestId('hotspot-state')).toHaveCount(0)
    await expect(page.getByTestId('hotspot-card').getByRole('switch', { name: 'Hotspot on' })).toBeVisible()
    await editHotspot(page)
    await expect.poll(() => calls.map(c => `${c.method} ${c.path}`)).toEqual(['POST /wifi/ap/modify', 'POST /wifi/ap/change'])
    expect(JSON.parse(calls[1].body)).toEqual({ password: 'a-new-passphrase' })
    await expect(page.getByText('Press the knob on the printer to confirm', { exact: false })).toBeVisible()
  })

  test('a refused /wifi/connect (strict mode) shows the printer-screen note', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/wifi/connect', route => route.fulfill({ status: 403, json: PANEL_ONLY }))
    const calls = watchCalls(page)
    await open('/wifi')
    await page.getByTestId('wifi-networks').locator('[data-ssid="Workshop-2G"]').getByRole('button', { name: 'Connect' }).click()
    await page.getByTestId('wifi-proceed').click()
    await expect.poll(() => calls.map(c => c.path)).toEqual(['/wifi/connect'])
    await expect(page.getByText(PANEL_NOTE, { exact: false }).first()).toBeVisible()
  })

  test('a refused /wifi/ap/up (strict mode) shows the printer-screen note', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/wifi/ap/up', route => route.fulfill({ status: 403, json: PANEL_ONLY }))
    const calls = watchCalls(page)
    await open('/wifi')
    await expect(page.getByTestId('hotspot-state')).toHaveCount(0)
    await expect(page.getByTestId('hotspot-card').getByRole('switch', { name: 'Hotspot on' })).toHaveAttribute('aria-checked', 'false')
    await page.getByTestId('hotspot-switch').click()
    await expect.poll(() => calls.map(c => c.path)).toEqual(['/wifi/ap/up'])
    await expect(page.getByText(PANEL_NOTE, { exact: false }).first()).toBeVisible()
  })

  test('a refused /wifi/ap/change shows the note, never a silent failure', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/wifi/ap/modify', route => route.fulfill({ status: 403, json: PANEL_ONLY }))
    await page.route('**/server/aux/wifi/ap/change', route => route.fulfill({ status: 403, json: PANEL_ONLY }))
    const calls = watchCalls(page)
    await open('/wifi')
    await expect(page.getByTestId('hotspot-state')).toHaveCount(0)
    await expect(page.getByTestId('hotspot-card').getByRole('switch', { name: 'Hotspot on' })).toBeVisible()
    await editHotspot(page)
    await expect.poll(() => calls.map(c => c.path)).toEqual(['/wifi/ap/modify', '/wifi/ap/change'])
    await expect(page.getByText(PANEL_NOTE, { exact: false }).first()).toBeVisible()
  })

  test('changing the hotspot on a printer without #492 still sends only POST /wifi/ap/modify', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/wifi/ap/modify', route => route.fulfill({ json: {} }))
    await page.route('**/server/aux/wifi/ap/up', route => route.fulfill({ json: {} }))
    const calls = watchCalls(page)
    await open('/wifi')
    await expect(page.getByTestId('hotspot-state')).toHaveCount(0)
    await expect(page.getByTestId('hotspot-card').getByRole('switch', { name: 'Hotspot on' })).toBeVisible()
    await editHotspot(page)
    await expect.poll(() => calls.map(c => c.path)).toContain('/wifi/ap/modify')
    expect(calls.map(c => c.path)).not.toContain('/wifi/ap/change')
  })
})

test.describe('System: power devices, Klipper and activity', () => {
  async function withDevice (page: import('@playwright/test').Page) {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COLD }, { components: ['power'] })
    printer.state.results['machine.system_info'] = SYSTEM_INFO
    printer.state.answers['machine.device_power.devices'] = { devices: [{ device: 'printer_psu', status: 'on', locked_while_printing: false, type: 'gpio' }] }
    for (const method of ['machine.device_power.on', 'machine.device_power.off', 'printer.restart', 'printer.firmware_restart']) printer.state.answers[method] = 'ok'
    return printer
  }

  test('KAN-15414: two touches on Keep printing leave an unlocked switch underneath unchanged', async ({ page, open, hasTouch }) => {
    test.skip(!hasTouch, 'touch input')
    const printer = await withDevice(page)
    Object.assign(printer.state.status, PRINTING)
    await open('/system')
    await page.getByTestId('system-shutdown').tap()
    const no = page.getByTestId('system-question-no')
    await expect(no).toHaveText('Keep printing')
    const b = (await no.boundingBox())!
    const x = b.x + b.width - 28
    const y = b.y + b.height / 2
    const power = page.locator('[aria-label=printer_psu][role=switch]')
    await power.evaluate((el, { x, y }) => {
      Object.assign((el as HTMLElement).style, { position: 'fixed', left: x - 22 + 'px', top: y - 13 + 'px' })
    }, { x, y })
    await settle(page)
    await page.touchscreen.tap(x, y)
    await page.waitForTimeout(200)
    await page.touchscreen.tap(x, y)
    await settle(page)
    await expect(dialog(page)).toHaveCount(0)
    expect(printer.called('machine.device_power.off')).toEqual([])
    expect(printer.called('printer.print.cancel')).toEqual([])
    await page.touchscreen.tap(x, y)
    await expect.poll(() => printer.called('machine.device_power.off')).toHaveLength(1)
  })

  test('a power device switches at once when the setting is off, as it did', async ({ page, open }) => {
    const printer = await withDevice(page)
    await open('/system')
    await page.getByTestId('system-power-devices').getByRole('switch', { name: 'printer_psu' }).click()
    await expect.poll(() => printer.called('machine.device_power.off')).toEqual([{ printer_psu: null }])
  })

  test('Restart Klipper sends its one call', async ({ page, open }) => {
    const printer = await withDevice(page)
    await open('/system')
    expect(printer.called('printer.restart')).toEqual([])
    await klipperRow(page, 'system-restart-klipper').click()
    await expect.poll(() => printer.called('printer.restart').length).toBe(1)
    expect(printer.called('printer.firmware_restart')).toEqual([])
  })

  test('Restart the firmware sends its one call', async ({ page, open }) => {
    const printer = await withDevice(page)
    await open('/system')
    await klipperRow(page, 'system-firmware-restart').click()
    await expect.poll(() => printer.called('printer.firmware_restart').length).toBe(1)
    expect(printer.called('printer.restart')).toEqual([])
  })

  test('the activity tile still has the computer and its memory, with Klipper and Moonraker', async ({ page, open }) => {
    await withDevice(page)
    await open('/system')
    const activity = page.getByTestId('system-activity')
    for (const label of ['The computer', 'Memory', 'Klipper', 'Moonraker']) await expect(activity).toContainText(label)
  })
})

test.describe('Updating: following an install, and a refused route', () => {
  test('follows an install across a restart and an offline gap to "Updated"', async ({ page, open }) => {
    await usePrinter(page)
    type Phase = 'installing' | 'rebooting' | 'gap' | 'back'
    let phase: Phase = 'installing'
    const bodies: Record<Exclude<Phase, 'gap'>, unknown> = {
      installing: { state: 'installing', current_version: '0.9.3', target_version: '0.9.4', update_available: true, progress: 60, install: { phase: 'installing', job_id: 'job-1', progress: 60 } },
      rebooting: { state: 'rebooting', current_version: '0.9.3', target_version: '0.9.4', install: { phase: 'rebooting', job_id: 'job-1' } },
      back: { state: 'idle', current_version: '0.9.4', session: null }
    }
    await page.route('**/server/aux/update/status', route => (phase === 'gap' ? route.abort() : route.fulfill({ json: bodies[phase] })))
    await open('/updating')
    await expect(page.getByTestId('updating-installing')).toContainText('Installing update')
    await expect(page.getByTestId('updating-percent')).toContainText('60')
    // The printer restarts, goes quiet for a while, and comes back on the new version.
    phase = 'rebooting'
    await expect(page.getByTestId('updating-rebooting')).toBeVisible({ timeout: 30_000 })
    phase = 'gap'
    await page.waitForTimeout(11_000)
    phase = 'back'
    await expect(page.getByTestId('updating-updated')).toContainText('Updated', { timeout: 60_000 })
    await expect(page.getByTestId('updating-reload')).toBeVisible()
  })

  test('a refused route is not hammered, and shows no bar or restart screen', async ({ page, open }) => {
    await usePrinter(page)
    let asked = 0
    await page.route('**/server/aux/update/status', route => {
      asked++
      return route.fulfill({ status: 403, json: { error: { code: 403, message: 'Forbidden by policy' } } })
    })
    await open('/updating')
    await expect.poll(() => asked, { timeout: 30_000 }).toBeGreaterThan(0)
    await page.waitForTimeout(15_000)
    // Not hammered: the load, at most one more, then nothing every few seconds.
    expect(asked).toBeLessThanOrEqual(3)
    await expect(page.getByRole('status').filter({ hasText: /Restarting|Restart delayed/ })).toHaveCount(0)
    await expect(page.getByTestId('update-banner')).toHaveCount(0)
  })
})

test.describe('An update staged on the spare slot (real Boxwood status)', () => {
  test('shows no bar and no restart screen on load', async ({ page, open }) => {
    await usePrinter(page, {}, { components: ['update_manager', 'authorization'] })
    await page.route('**/server/aux/update/status', route => route.fulfill({ json: BOXWOOD_STAGED }))
    await open('/')
    // The page's own content, which is there at both sizes (the phone header has no page-title).
    await expect(page.getByTestId('overview-page')).toBeVisible()
    await expect(page.getByTestId('update-banner')).toHaveCount(0)
    await expect(page.getByText('Verifying update')).toHaveCount(0)
    await expect(page.getByRole('status').filter({ hasText: /Restarting|Restart delayed|Verifying/ })).toHaveCount(0)
  })

  test('the bar DOES show for a real install under way, so its absence elsewhere means something', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/update/status', route => route.fulfill({ json: { state: 'installing', current_version: '0.9.3', target_version: '0.9.4', update_available: true, progress: 58, install: { phase: 'installing', job_id: 'job-1', progress: 58 } } }))
    await open('/updating')
    await expect(page.getByTestId('updating-installing')).toBeVisible()
    await page.getByTestId('updating-leave').click()
    await expect(page.getByTestId('update-banner')).toBeVisible()
    await expect(page.getByTestId('update-banner')).toContainText('Installing update')
  })

  test('a stale entry with a refused route shows no bar after leaving the Updating page', async ({ page, open }) => {
    await usePrinter(page)
    await page.route('**/server/aux/update/status', route => route.fulfill({ status: 403, json: { error: { code: 403, message: 'Forbidden by policy' } } }))
    await page.addInitScript(([k, seen]) => {
      localStorage.setItem(k, JSON.stringify({ jobId: 'j1', phase: 'installing', from: '0.9.3', to: '0.9.4', progress: 40, seenAt: seen, lostAt: seen, budgetMs: 1_200_000 }))
    }, ['muon3d.update.boxwood-367a', Date.now() - 3 * 3_600_000] as const)
    await open('/updating')
    await page.getByTestId('updating-leave').click()
    // The page's own content, which is there at both sizes (the phone header has no page-title).
    await expect(page.getByTestId('overview-page')).toBeVisible()
    await expect(page.getByTestId('update-banner')).toHaveCount(0)
    await expect(page.getByRole('status').filter({ hasText: /Restart delayed|Restarting/ })).toHaveCount(0)
  })
})

test('System points to Updates for software versions and installing updates', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed())
  await open('/system')
  const link = page.getByTestId('system-updates-link')
  await expect(link).toContainText('Software versions and installing updates')
  await link.click()
  await expect(page).toHaveURL(/\/settings#versions$/)
  await expect(page.getByTestId('page-title')).toHaveText('Updates')
})

test.describe('KAN-15414: answering on System', () => {
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [844, 390], [820, 1180], [1280, 800]]) {
    test(`answers and header at ${width}x${height}`, async ({ page, open, hasTouch }) => {
      await page.setViewportSize({ width, height })
      const printer = await system(page, PRINTING)
      await page.route('**/server/aux/wifi/ap/stations', route => route.fulfill({ json: { up: true, count: 2, auto_off_at: null } }))
      await open('/system')
      await page.getByTestId('system-reboot').click()
      const q = dialog(page)
      await expect(q).toContainText('M1_bracket')
      if (width >= 600 && (!hasTouch || width > 1024)) {
        await expect(page.getByTestId('system-restart').getByRole('alertdialog')).toBeVisible()
        await expect(page.locator('[inert].muon-main, .system-scrim')).toHaveCount(0)
        await cancel(page)
        return
      }
      await expect(page.locator('.system-grip')).toBeVisible()
      await expect(page.locator('.muon-main')).toHaveAttribute('inert', '')
      await expect(page.getByTestId('hotspot-count')).toBeVisible()
      await page.evaluate(async () => {
        const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
        store.state.files.uploads = [{ filepath: 'part.gcode', percent: 42, loaded: 420, size: 1000 }]
        const { pageLoads } = await import(/* @vite-ignore */ ['', 'src', 'services', 'control', 'leave-page.ts'].join('/'))
        pageLoads.missed++
      })
      for (const id of ['upload-progress', 'needs-refresh', 'hotspot-count']) {
        await expect(page.getByTestId(id)).toBeVisible()
        expect(await page.getByTestId(id).evaluate(el => !!el.closest('[inert]'))).toBe(true)
      }
      const scroll = await page.evaluate(() => scrollY)
      await page.mouse.move(20, 90)
      await page.mouse.wheel(0, 400)
      for (let n = 0; n < 8; n++) {
        await page.keyboard.press('Tab')
        expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('.app-header, .system-sheet'))).toBe(true)
      }
      expect(await page.evaluate(() => scrollY)).toBe(scroll)
      expect(await stopOnTop(page)).toBe(true)
      await q.evaluate(el => { el.scrollTop = el.scrollHeight })
      const no = (await page.getByTestId('system-question-no').boundingBox())!
      const yes = (await page.getByTestId('system-question-yes').boundingBox())!
      expect(no.height).toBeGreaterThanOrEqual(44)
      expect(yes.height).toBeGreaterThanOrEqual(44)
      if (width > height) expect(no.x + no.width).toBeLessThan(yes.x)
      else expect(no.y + no.height).toBeLessThan(yes.y)
      const tabs = page.locator('.app-tab-bar__tabs')
      expect(yes.y + yes.height).toBeLessThanOrEqual(await tabs.count() ? (await tabs.boundingBox())!.y : height)
      expect(await page.getByTestId('system-question-yes').evaluate(el => {
        const b = el.getBoundingClientRect()
        return [b.x + 16, b.right - 16].every(x => el.contains(document.elementFromPoint(x, b.bottom - 8)))
      })).toBe(true)
      await page.keyboard.press('Escape')
      await expect(q).toHaveCount(0)
      expect(sent(printer)).toEqual([])
    })
  }

  test('touch starts before the wait ends, then a fresh touch sends once', async ({ page, open, hasTouch }) => {
    test.skip(!hasTouch, 'touch input')
    const printer = await system(page, PRINTING)
    await open('/system')
    const client = await page.context().newCDPSession(page)
    await page.getByTestId('system-reboot').tap()
    const yes = page.getByTestId('system-question-yes')
    await expect(yes).toHaveAttribute('aria-disabled', 'true')
    const box = (await yes.boundingBox())!
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] })
    await expect(yes).toHaveAttribute('aria-disabled', 'false')
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await settle(page)
    await expect(yes).toBeVisible()
    expect(sent(printer)).toEqual([])
    await yes.tap()
    await expect.poll(() => sent(printer)).toEqual(['machine.reboot'])
  })

  test('Back, pulling down, and tapping outside keep printing, then Stop is still available', async ({ page, open }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    const printer = await system(page, PRINTING)
    await open('/system')
    const url = page.url()
    for (const way of ['back', 'grip', 'outside', 'stop']) {
      await settle(page)
      await page.getByTestId('system-shutdown').click()
      await expect(dialog(page)).toBeVisible()
      if (way === 'back') await page.goBack()
      if (way === 'grip') {
        const b = (await page.locator('.system-grip').boundingBox())!
        await page.mouse.move(160, b.y + 12)
        await page.mouse.down()
        await page.mouse.move(160, b.y + 75)
        await page.mouse.up()
      }
      if (way === 'outside') await page.mouse.click(60, 100)
      if (way === 'stop') {
        await page.getByTestId('header-stop').click()
        await expect(page.getByTestId('stop-notice')).toBeVisible()
      } else await expect(dialog(page)).toHaveCount(0)
      expect(page.url()).toBe(url)
      expect(sent(printer)).toEqual([])
      expect(printer.called('printer.print.cancel')).toEqual([])
    }
  })

  test('from Services, the same question follows a tablet into the card and back', async ({ page, open, hasTouch }) => {
    test.skip(!hasTouch, 'touch tablet')
    await page.setViewportSize({ width: 820, height: 1180 })
    const printer = await system(page, PRINTING)
    await open('/system')
    await page.getByTestId('system-svc-menu-klipper').tap()
    await page.getByTestId('system-svc-restart-klipper').tap()
    await expect(page.locator('.system-grip')).toBeVisible()
    await expect(page.getByTestId('system-svc-items-klipper')).toBeHidden()
    const original = await dialog(page).elementHandle()
    await page.setViewportSize({ width: 1180, height: 820 })
    await expect(page.getByTestId('system-restart').getByRole('alertdialog')).toBeInViewport()
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(page.locator('.system-grip')).toBeVisible()
    expect(await dialog(page).evaluate((q, before) => before === q, original)).toBe(true)
    await settle(page)
    await page.getByTestId('system-question-no').tap()
    expect(sent(printer)).toEqual([])
  })

  test('a service menu closes before the question and two quick touches where Stop was send nothing', async ({ page, open, hasTouch }) => {
    test.skip(!hasTouch, 'touch input')
    await page.setViewportSize({ width: 844, height: 390 })
    const printer = await system(page, PRINTING)
    const info = SYSTEM_INFO.system_info
    printer.state.results['machine.system_info'] = {
      system_info: {
        ...info,
        available_services: [...info.available_services, 'crowsnest'],
        instance_ids: { ...info.instance_ids, crowsnest: 'crowsnest' },
        service_state: { ...info.service_state, crowsnest: { active_state: 'active', sub_state: 'running' } }
      }
    }
    await open('/system')
    await advanced(page)
    await settle(page)
    const more = page.getByTestId('system-svc-menu-crowsnest')
    await more.evaluate(button => {
      document.body.style.paddingBottom = '500px'
      window.scrollBy(0, button.getBoundingClientRect().bottom - 240)
    })
    await more.tap()
    const item = page.getByTestId('system-svc-stop-crowsnest')
    await expect(item).toBeVisible()
    await settle(page)
    const old = (await item.boundingBox())!
    // An incoming question, as from the command bar, while the menu stands.
    await page.evaluate(async () => {
      const { askOnSystemPage } = await import(/* @vite-ignore */ ['', 'src', 'services', 'system', 'restart.ts'].join('/'))
      const { activeSlug } = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'index.ts'].join('/'))
      const { openKeyNow } = await import(/* @vite-ignore */ ['', 'src', 'services', 'system', 'press.ts'].join('/'))
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      askOnSystemPage('klipper', activeSlug(), Date.now(), openKeyNow(store.state.config.apiUrl))
    })
    const yes = page.getByTestId('system-question-yes')
    await expect(yes).toBeVisible()
    const b = (await yes.boundingBox())!
    const x = Math.max(b.x, old.x) + 12
    const y = Math.max(b.y, old.y) + 8
    expect(x).toBeLessThan(Math.min(old.x + old.width, b.x + b.width))
    expect(y).toBeLessThan(Math.min(old.y + old.height, b.y + b.height))
    await page.touchscreen.tap(x, y)
    await page.waitForTimeout(200)
    await page.touchscreen.tap(x, y)
    await expect(item).toBeHidden()
    await expect(yes).toHaveAttribute('aria-disabled', 'false')
    expect(await more.evaluate(el => !!el.closest('[inert]'))).toBe(true)
    expect(sent(printer)).toEqual([])
    expect(printer.called('printer.print.cancel')).toEqual([])
  })

  test('a zoomed phone keeps the question and Stop in the visual viewport', async ({ page, open, hasTouch }) => {
    test.skip(!hasTouch, 'touch input')
    await page.setViewportSize({ width: 390, height: 844 })
    await system(page, PRINTING)
    await open('/system')
    await page.getByTestId('system-reboot').tap()
    const client = await page.context().newCDPSession(page)
    await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 })
    await expect.poll(() => page.evaluate(() => {
      const v = visualViewport!
      const panel = document.querySelector<HTMLElement>('[role=alertdialog]')!
      panel.scrollTop = panel.scrollHeight
      return v.scale > 1.9 && panel.scrollWidth <= panel.clientWidth &&
        ['header-stop', 'system-question-yes'].every(id => {
          const r = document.querySelector(`[data-tid="${id}"]`)!.getBoundingClientRect()
          return r.left >= v.offsetLeft - 1 && r.right <= v.offsetLeft + v.width + 1 &&
            r.top >= v.offsetTop - 1 && r.bottom <= v.offsetTop + v.height + 1
        })
    })).toBe(true)
  })

  test('large text in a short visual viewport scrolls from a readable line to both answers', async ({ page, open }) => {
    await page.setViewportSize({ width: 320, height: 480 })
    await system(page, { ...PRINTING, ...HOT })
    await open('/system')
    await page.getByTestId('system-shutdown').click()
    await page.addStyleTag({ content: '.sys__ask h3, .sys__ask p, .sys__ask button { font-size: 2rem !important; line-height: 1.3 !important }' })
    await page.evaluate(() => {
      Object.defineProperty(visualViewport!, 'height', { configurable: true, value: 235 })
      visualViewport!.dispatchEvent(new Event('resize'))
    })
    const q = dialog(page)
    expect(await q.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(235)
    for (const selector of ['#system-question-text', '[data-tid=system-question-no]', '[data-tid=system-question-yes]']) {
      expect(await page.locator(selector).evaluate(el => {
        const panel = el.closest<HTMLElement>('[role=alertdialog]')!
        panel.scrollTop += el.getBoundingClientRect().top - panel.getBoundingClientRect().top - 4
        const b = el.getBoundingClientRect()
        const r = panel.getBoundingClientRect()
        return panel.scrollWidth <= panel.clientWidth && b.top >= r.top && b.top + parseFloat(getComputedStyle(el).lineHeight) <= r.bottom &&
          el.contains(document.elementFromPoint(b.left + 20, b.top + 20))
      })).toBe(true)
    }
  })
})
