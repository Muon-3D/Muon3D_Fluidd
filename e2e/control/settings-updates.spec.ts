/**
 * Settings › Updates (KAN-1925, brief control-settings-1109): automatic
 * updates are on and the knob confirmation is off on a fresh printer; both
 * persist; a staged update says it installs on the next restart; "Restart
 * now to update" waits for an idle, cool printer. The printer's answers are
 * faked per test with page.route, so the shared mock never changes.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const COOL = { extruder: { temperature: 24, target: 0, power: 0 }, heater_bed: { temperature: 23, target: 0, power: 0 } }

const STAGED = {
  state: 'idle',
  current_version: '0.9.3',
  target_version: '0.9.4',
  update_available: true,
  last_checked: new Date().toISOString(),
  install: { phase: 'idle' },
  stage: { state: 'staged', version: '0.9.4', slot_fingerprint: { sha256: 'abc' } },
  session: null
}

/** The printer's update choices, kept for this test across reloads, as a fresh printer has them. */
async function printerChoices (page: Page, status: Record<string, unknown> = { state: 'idle', current_version: '0.9.3', session: null }) {
  const kept = { enabled: true, required: false }
  const posts: string[] = []
  await page.route('**/server/aux/update/status', route => route.fulfill({ json: status }))
  await page.route('**/server/aux/update/auto_install', route => {
    if (route.request().method() === 'POST') {
      kept.enabled = !!route.request().postDataJSON()?.enabled
      posts.push(`auto_install=${kept.enabled}`)
    }
    return route.fulfill({ json: { enabled: kept.enabled } })
  })
  await page.route('**/server/aux/update/presence', route => {
    if (route.request().method() === 'POST') {
      kept.required = !!route.request().postDataJSON()?.required
      posts.push(`presence=${kept.required}`)
    }
    return route.fulfill({ json: { required: kept.required } })
  })
  return { kept, posts }
}

const autoSwitch = (page: Page) => page.getByRole('switch', { name: 'Automatic updates' })
const presenceSwitch = (page: Page) => page.getByRole('switch', { name: 'Confirm on the printer before installing' })

test('a fresh printer has automatic updates on and the printer confirmation off, in the words the owner agreed', async ({ page, open }) => {
  await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
  await printerChoices(page)
  await open('/settings#versions')
  await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'true')
  await expect(presenceSwitch(page)).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('software-auto-text')).toHaveText('Automatic updates: On. New versions download in the background and install the next time the printer restarts.')
  const panel = page.getByTestId('software-settings')
  await expect(panel).not.toContainText(/install window|quiet hours|when idle|while idle/i)
})

test('both switches are sent to the printer and stay as set after a reload', async ({ page, open }) => {
  await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
  const { posts } = await printerChoices(page)
  await open('/settings#versions')
  await autoSwitch(page).click()
  await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('software-auto-text')).toContainText('Automatic updates: Off.')
  await presenceSwitch(page).click()
  await expect(presenceSwitch(page)).toHaveAttribute('aria-checked', 'true')
  expect(posts).toEqual(['auto_install=false', 'presence=true'])

  await page.reload()
  await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'false')
  await expect(presenceSwitch(page)).toHaveAttribute('aria-checked', 'true')
})

test('a printer that wants the knob pressed says so, with the Wi-Fi words', async ({ page, open }) => {
  await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
  await printerChoices(page)
  await page.route('**/server/aux/update/presence', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 202, json: { consent_required: true, challenge_id: 'c1' } })
    : route.fulfill({ json: { required: false } }))
  await open('/settings#versions')
  await presenceSwitch(page).click()
  await expect(page.getByTestId('software-policy-note')).toContainText('Press the knob on the printer to confirm')
  await expect(presenceSwitch(page)).toHaveAttribute('aria-checked', 'false')
})

test('a staged update says it installs on the next restart', async ({ page, open }) => {
  await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
  await printerChoices(page, STAGED)
  await open('/settings#versions')
  await expect(page.getByTestId('software-staged')).toHaveText('Installed in the background, applies on restart')
  await expect(page.getByTestId('software-state')).toHaveText('Installed in the background, applies on restart')
  await expect(page.getByTestId('software-restart')).toHaveText('Restart now to update')
  await expect(page.getByTestId('software-install')).toHaveCount(0)
})

test('Restart now to update is off and says why while printing or hot, and restarts once idle and cool', async ({ page, open }) => {
  const printer = await usePrinter(page, { ...PRESETS.idleHomed(), print_stats: { state: 'printing' }, idle_timeout: { state: 'Printing' } })
  await printerChoices(page, STAGED)
  await page.route('**/server/aux/update/install', route => route.fulfill({ status: 404 }))
  await page.route('**/server/aux/update/status', route => route.fulfill({
    json: printer.called('machine.update.client').length ? { ...STAGED, state: 'installing' } : STAGED
  }))
  await open('/settings#versions')
  const restart = page.getByTestId('software-restart')
  await expect(restart).toBeDisabled()
  await expect(page.getByTestId('software-restart-why')).toHaveText('Not while printing.')

  printer.report({ ...PRESETS.idleHomed(), extruder: { temperature: 180, target: 0 }, heater_bed: { temperature: 23, target: 0 } })
  await expect(page.getByTestId('software-restart-why')).toHaveText('Wait until the heaters have cooled.')
  await expect(restart).toBeDisabled()
  expect(printer.called('machine.update.client')).toEqual([])

  printer.report({ ...PRESETS.idleHomed(), ...COOL })
  await expect(restart).toBeEnabled()
  await restart.click()
  await page.getByRole('dialog').getByTestId('confirm-cancel').last().click()
  expect(printer.called('machine.update.client')).toEqual([])

  await restart.click()
  await page.getByRole('dialog').getByTestId('confirm-ok').last().click()
  await expect.poll(() => printer.called('machine.update.client').length).toBe(1)
  await expect(page).toHaveURL(/\/updating/)
})

test('no restart is offered when automatic updates are off: the update installs only when asked', async ({ page, open }) => {
  await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
  const { kept } = await printerChoices(page, STAGED)
  kept.enabled = false
  await open('/settings#versions')
  await expect(page.getByTestId('software-install')).toBeVisible()
  await expect(page.getByTestId('software-restart')).toHaveCount(0)
  await expect(page.getByTestId('software-settings')).not.toContainText('applies on restart')
})

test.describe('the update hero (ST-09b, KAN-1927)', () => {
  const READY = {
    state: 'idle',
    current_version: '20261030120000-aaaaaaa',
    target_version: '20261106120000-bbbbbbb',
    update_available: true,
    last_checked: new Date().toISOString(),
    release_notes: 'Smoother Edit mode, the filament panel opens straight away, a fix for "Verifying an update" staying on screen.',
    install: { phase: 'idle' },
    session: null
  }
  /** A look for an update that worked. */
  const CHECKED = { state: 'succeeded', last_success: new Date().toISOString(), error: null }
  const PRINTING = { print_stats: { state: 'printing', filename: 'M1_bracket.gcode' }, idle_timeout: { state: 'Printing' }, virtual_sdcard: { is_active: true, progress: 0.44 } }
  const hero = (page: Page) => page.getByTestId('software-hero')

  test('with an update ready: what is ready, what you have, what is new, how long, and one Install', async ({ page, open }) => {
    await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, { ...READY, channel: 'test', check: CHECKED })
    await open('/settings#versions')
    await expect(page.getByTestId('software-state')).toHaveText('Update ready')
    await expect(page.getByTestId('software-hero-title')).toHaveText('MuonOS 6 November 2026')
    await expect(page.getByTestId('software-hero-sub')).toContainText('You have 30 October 2026 · checked')
    await expect(page.getByTestId('software-whats-new')).toContainText('Smoother Edit mode')
    await expect(page.getByTestId('software-how-long')).toContainText('10 to 40 minutes')
    await expect(hero(page).getByTestId('software-install')).toHaveCount(1)
    await expect(page.getByTestId('software-install')).toHaveText('Install…')
    // How updates arrive: automatic updates stay on by default (#327), the channel is the one the printer reports, no channel picker.
    await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('software-channel')).toContainText('Test')
    await expect(page.getByTestId('software-channel').getByRole('radio')).toHaveCount(0)
    await expect(page.getByTestId('software-settings')).not.toContainText('Beta gets')
    await expect(page.getByTestId('software-history')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  test('with no update: Up to date, the version it has, and no Install', async ({ page, open }) => {
    await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, { ...READY, target_version: null, update_available: false, release_notes: null, check: CHECKED })
    await open('/settings#versions')
    await expect(page.getByTestId('software-state')).toHaveText('Up to date')
    await expect(page.getByTestId('software-hero-title')).toHaveText('MuonOS 30 October 2026')
    await expect(page.getByTestId('software-hero-sub')).toContainText('Up to date · checked')
    await expect(page.getByTestId('software-install')).toHaveCount(0)
    await expect(page.getByTestId('software-check')).toBeEnabled()
  })

  test('while installing: the hero shows progress and the bar at the top follows it', async ({ page, open }) => {
    await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, { ...READY, state: 'installing', progress: 58, install: { phase: 'installing', job_id: 'job-1', progress: 58 } })
    await open('/settings#versions')
    await expect(page.getByTestId('software-state')).toHaveText('Updating · 58%')
    await expect(page.getByTestId('software-progress')).toContainText('See progress')
    await expect(page.getByTestId('update-banner')).toContainText('Installing update')
    await expect(page.getByTestId('software-install')).toHaveCount(0)
    await page.getByTestId('update-banner').click()
    await expect(page).toHaveURL(/\/updating/)
    await expect(page.getByRole('status').filter({ hasText: 'Installing update' })).toContainText('Step 1 of 4')
  })

  test('an update the printer turned down is never "Up to date": it says so, why, and offers to check again', async ({ page, open }) => {
    await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    // As printers in use today report it: a check that worked, with the refusal only in its error.
    await printerChoices(page, { ...READY, target_version: null, update_available: false, release_notes: null, check: { ...CHECKED, error: { kind: 'fleet_refused', message: 'Fleet did not offer an update: unpromoted', retryable: false } } })
    await open('/settings#versions')
    await expect(page.getByTestId('software-state')).toHaveText("Couldn't check for updates")
    await expect(page.getByTestId('software-check-problem')).toContainText("This version isn't available for this printer right now. Try again later.")
    await expect(page.getByTestId('software-check-problem-again')).toHaveText('Check again')
    await expect(page.getByTestId('software-check-problem-code')).toHaveText('For support: unpromoted')
    await expect(page.getByTestId('software-settings')).not.toContainText(/up to date|fleet/i)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  for (const allowed of [true, false]) {
    test(`an update that only needs a restart: ${allowed ? 'Restart now asks the printer once' : 'no button for somebody the printer would refuse'}`, async ({ page, open }) => {
      await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
      await printerChoices(page, { ...READY, check: CHECKED, restart_ready: true })
      await page.route('**/server/aux/permissions', route => route.fulfill({
        json: { version: 1, claimed: false, can_change: allowed, change_refusal: allowed ? null : 'paired_only', knobs: [{ id: 'update_install', value: 'anyone' }], switches: [] }
      }))
      const sent: string[] = []
      await page.route(/\/server\/aux\/update\/(install|restart)$/, route => {
        sent.push(new URL(route.request().url()).pathname)
        return route.fulfill({ json: { result: { state: 'installing', install: { phase: 'installing' } } } })
      })
      await open('/settings#versions')
      await expect(page.getByTestId('software-state')).toHaveText('Ready. Restart to finish')
      const restart = page.getByTestId('software-restart')
      if (!allowed) {
        await expect(page.getByTestId('software-restart-elsewhere')).toHaveText('The printer restarts by itself when nobody has used it for 10 minutes. To restart now, use its screen.')
        await expect(restart).toHaveCount(0)
        await expect(page.getByTestId('software-install')).toHaveCount(0)
        return
      }
      await expect(restart).toHaveText('Restart now')
      await restart.click()
      await page.getByRole('dialog').getByTestId('confirm-ok').last().click()
      await expect.poll(() => sent).toEqual(['/server/aux/update/restart'])
    })
  }

  test('when the last one failed: the reason in plain words, and Install again', async ({ page, open }) => {
    await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, { ...READY, state: 'failed', error: 'OTA install failed', install: { phase: 'failed', finished_at: new Date().toISOString(), error: { kind: 'network', message: 'OTA install failed' } } })
    await open('/settings#versions')
    await expect(page.getByTestId('software-install-problem')).toContainText("The update didn't install. The download was cut off. Check the printer's internet connection, then try again.")
    await expect(page.getByTestId('software-install-problem-code')).toHaveText('For support: network')
    await expect(page.getByTestId('software-install')).toHaveText('Try again')
    await expect(page.getByTestId('software-install')).toBeEnabled()
  })

  test('shows the printer audit log and the remaining staging work in the confirmation', async ({ page, open }) => {
    await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, { ...READY, channel: null, release: { channel: 'stable' }, stage: { state: 'staging', progress: 42, last_attempt_at: new Date(Date.now() - 600000).toISOString() } })
    const entries = [
      { state: 'pending', to_version: '2.0', at: '2026-11-03T12:00:00Z' },
      { state: 'installed', to_version: '1.0', at: '2026-11-02T12:00:00Z', channel: 'beta' }
    ]
    await page.route('**/server/aux/update/history', route => route.fulfill({ json: { result: { entries } } }))
    await open('/settings#versions')
    await expect(page.getByTestId('software-channel-value')).toHaveText('Not reported')
    await expect(page.getByTestId('software-history-row')).toHaveCount(1)
    await expect(page.getByTestId('software-history-row')).toContainText('Installed · Beta')
    await expect(page.getByTestId('software-how-long')).toContainText('42% written')
    await page.getByTestId('software-install').click()
    await expect(page.getByTestId('software-install-dialog')).toContainText('42% written')
    await expect(page.getByTestId('software-install-dialog')).toContainText('minutes left at this rate')
  })

  test('a lost knob challenge stays on Settings and never starts another install', async ({ page, open }) => {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, READY)
    const requests: unknown[] = []
    await page.route('**/server/aux/update/install', route => {
      requests.push(route.request().postDataJSON())
      return requests.length === 1
        ? route.fulfill({ json: { result: { consent_required: true, challenge_id: 'c1' } } })
        : route.fulfill({ status: 404 })
    })
    await open('/settings#versions')
    await page.getByTestId('software-install').click()
    await page.getByTestId('software-install-go').click()
    await page.getByTestId('software-knob-pressed').click()
    await expect(page.getByTestId('software-install-refusal')).toContainText('Press Install again')
    await expect(page.getByTestId('software-install')).toBeEnabled()
    expect(requests).toEqual([{}, { challenge_id: 'c1' }])
    expect(printer.called('machine.update.client')).toEqual([])
    await expect(page).toHaveURL(/settings/)
  })

  test('an idle response reporting a failed install keeps the owner on Settings', async ({ page, open }) => {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, READY)
    const result = { state: 'idle', install: { phase: 'failed' }, error: 'No update available' }
    await page.route('**/server/aux/update/install', route => route.fulfill({ json: { result } }))
    await open('/settings#versions')
    await page.getByTestId('software-install').click()
    await page.getByTestId('software-install-dialog').getByTestId('software-install-go').click()
    await expect(page.getByTestId('software-install-refusal')).toContainText('Not started. No update available')
    await expect(page).toHaveURL(/settings#versions/)
    expect(printer.called('machine.update.client')).toHaveLength(0)
  })

  test('a delayed legacy start keeps Install disabled and sends only one command', async ({ page, open }) => {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, READY)
    await page.route('**/server/aux/update/install', route => route.fulfill({ status: 404 }))
    let acknowledged = false
    await page.route('**/server/aux/update/status', route => route.fulfill({
      json: acknowledged ? { ...READY, state: 'installing', progress: 58 } : READY
    }))
    await open('/settings#versions')
    const install = page.getByTestId('software-install')
    await install.click()
    const firstRead = page.waitForResponse('**/server/aux/update/status')
    await page.getByTestId('software-install-dialog').getByTestId('software-install-go').click()
    expect((await (await firstRead).json()).state).toBe('idle')
    await expect(page.getByTestId('software-install-why')).toContainText('has not confirmed')
    await expect(install).toBeDisabled()
    await install.evaluate(button => (button as HTMLButtonElement).click())
    await expect(page.getByTestId('software-install-dialog')).toBeHidden()
    acknowledged = true
    await page.getByTestId('software-check').click()
    await expect(page.getByTestId('software-state')).toHaveText('Updating · 58%')
    expect(printer.called('machine.update.client')).toHaveLength(1)
  })

  test('a reload before acknowledgement keeps one legacy install command', async ({ page, open }) => {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, READY)
    await page.route('**/server/aux/update/install', route => route.fulfill({ status: 404 }))
    await open('/settings#versions')
    const install = page.getByTestId('software-install')
    await install.click()
    await page.getByTestId('software-install-dialog').getByTestId('software-install-go').click()
    const why = page.getByTestId('software-install-why')
    await expect(why).toContainText('has not confirmed')
    await page.reload()
    await expect(install).toBeVisible()
    await install.evaluate(button => (button as HTMLButtonElement).click())
    await expect(page.getByTestId('software-install-dialog')).toBeHidden()
    await expect(install).toBeDisabled()
    await expect(why).toContainText('has not confirmed')
    expect(printer.called('machine.update.client')).toHaveLength(1)
  })

  test('Check now recovers a new undated rollback once while Settings stays open', async ({ page, open }) => {
    await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    const history: Record<string, unknown>[] = [
      { version: '1.0', outcome: 'updated', finished_at: '2026-11-02T12:00:00Z', channel: 'beta' }
    ]
    await printerChoices(page, { ...READY, history })
    let audits = 0
    await page.route('**/server/aux/update/history', route => {
      audits++
      const entries = [{ state: 'rolled_back', to_version: '2.0', at: '2026-11-03T12:00:00Z', finished_at: null }]
      return route.fulfill({ json: { result: { entries } } })
    })
    await open('/settings#versions')
    const rows = page.getByTestId('software-history-row')
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText('Installed · Beta')
    expect(audits).toBe(0)
    history.unshift({ version: '2.0', outcome: 'rolled_back', finished_at: null })
    const check = page.getByTestId('software-check')
    await check.click()
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toContainText('went back')
    await expect(rows.last()).toContainText('Installed · Beta')
    await check.click()
    await expect(check).toBeEnabled()
    expect(audits).toBe(1)
  })

  for (const unavailable of [false, true]) {
    test(`mixed history keeps the dated install when the audit log ${unavailable ? 'fails' : 'recovers a rollback'}`, async ({ page, open }) => {
      await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
      const at = '2026-11-02T12:00:00Z'
      const history = [
        { version: '2.0', outcome: 'rolled_back', finished_at: null },
        { version: '1.0', outcome: 'updated', finished_at: at, channel: 'beta' }
      ]
      await printerChoices(page, { ...READY, history })
      const entries = [
        { state: 'rolled_back', to_version: '2.0', at: '2026-11-03T12:00:00Z', finished_at: null },
        { state: 'installed', to_version: '1.0', at }
      ]
      await page.route('**/server/aux/update/history', route => unavailable
        ? route.fulfill({ status: 503 })
        : route.fulfill({ json: { result: { entries } } }))
      const audit = page.waitForResponse('**/server/aux/update/history')
      await open('/settings#versions')
      await audit
      const rows = page.getByTestId('software-history-row')
      await expect(rows).toHaveCount(unavailable ? 1 : 2)
      await expect(rows.last()).toContainText('Installed · Beta')
      if (!unavailable) await expect(rows.first()).toContainText('went back')
    })
  }

  test('Install now: the dialog offers now (after this print needs a print), Not now sends nothing, Install starts it', async ({ page, open }) => {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
    await printerChoices(page, READY)
    const requests: unknown[] = []
    await page.route('**/server/aux/update/install', route => {
      requests.push(route.request().postDataJSON())
      return route.fulfill({ json: { result: { state: 'installing' } } })
    })
    await open('/settings#versions')
    await page.getByTestId('software-install').click()
    const dialog = page.getByTestId('software-install-dialog')
    await expect(dialog).toContainText('Install MuonOS 6 November 2026?')
    await expect(dialog.getByTestId('software-install-now')).toHaveAttribute('aria-checked', 'true')
    await expect(dialog.getByTestId('software-install-after')).toBeDisabled()
    await expect(dialog.getByTestId('software-install-after')).toContainText('Nothing is printing.')
    await dialog.getByTestId('software-install-cancel').click()
    expect(requests).toEqual([])
    expect(printer.called('machine.update.client')).toEqual([])

    await page.getByTestId('software-install').click()
    await page.getByTestId('software-install-dialog').getByTestId('software-install-go').click()
    await expect.poll(() => requests.length).toBe(1)
    expect(printer.called('machine.update.client')).toEqual([])
    await expect(page).toHaveURL(/\/updating/)
  })

  test('Install after this print: kept across a reload, sent only once the print is over', async ({ page, open }) => {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL, ...PRINTING })
    await printerChoices(page, READY)
    await open('/settings#versions')
    await page.getByTestId('software-install').click()
    const dialog = page.getByTestId('software-install-dialog')
    await expect(dialog.getByTestId('software-install-now')).toBeDisabled()
    await expect(dialog.getByTestId('software-install-now')).toContainText('Not while printing.')
    await expect(dialog.getByTestId('software-install-after')).toHaveAttribute('aria-checked', 'true')
    await expect(dialog.getByTestId('software-install-after')).toContainText('When M1_bracket ends.')
    await dialog.getByTestId('software-install-go').click()
    await expect(page.getByTestId('software-queued')).toContainText('Installs after this print (M1_bracket)')
    expect(printer.called('machine.update.client')).toEqual([])

    await page.reload()
    await expect(page.getByTestId('software-queued')).toBeVisible()
    await page.waitForTimeout(1000)
    expect(printer.called('machine.update.client')).toEqual([])

    printer.report({ print_stats: { state: 'complete', filename: 'M1_bracket.gcode' }, idle_timeout: { state: 'Idle' }, virtual_sdcard: { is_active: false, progress: 1 } })
    await expect.poll(() => printer.called('machine.update.client').length).toBe(1)
    await expect(page.getByTestId('software-queued')).toHaveCount(0)
  })

  test('a queued install can be cancelled and is then never sent', async ({ page, open }) => {
    const printer = await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL, ...PRINTING })
    await printerChoices(page, READY)
    await open('/settings#versions')
    await page.getByTestId('software-install').click()
    await page.getByTestId('software-install-dialog').getByTestId('software-install-go').click()
    await page.getByTestId('software-queued-cancel').click()
    await expect(page.getByTestId('software-queued')).toHaveCount(0)
    printer.report({ print_stats: { state: 'complete' }, idle_timeout: { state: 'Idle' } })
    await page.waitForTimeout(1500)
    expect(printer.called('machine.update.client')).toEqual([])
  })

  test('other software is behind developer mode on a Muon printer', async ({ page, open }) => {
    await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL, muon_guard: { dev_mode: false } }, { components: ['file_manager', 'update_manager', 'machine', 'muon_protection'] })
    await printerChoices(page, READY)
    await open('/settings#versions')
    await expect(page.getByTestId('software-others-locked')).toContainText('Other software')
    await expect(page.getByTestId('software-others')).toHaveCount(0)
  })
})

test('who may install updates is in People and access: the page says so and links there', async ({ page, open }) => {
  await usePrinter(page, { ...PRESETS.idleHomed(), ...COOL })
  await printerChoices(page)
  await open('/settings#versions')
  const link = page.getByTestId('software-access-link')
  await expect(link).toContainText('Who may install updates')
  await expect(link).toContainText('People and access')
  await link.click()
  await expect(page).toHaveURL(/#access$/)
  await expect(page.getByTestId('page-title')).toHaveText('People and access')
})
