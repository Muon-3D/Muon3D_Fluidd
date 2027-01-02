/**
 * Setting up a printer that comes out of its box, every way there is, from the first page to its ordinary one. The printer
 * keeps the rules of the real one (./new-printer-fake.ts): nobody has pressed its knob, and nothing but its set-up answers.
 */
import type { Page } from '@playwright/test'
import { capture, clickStep, expect, ready, test } from '../setup/screens'
import { lna } from '../fakes/lna'
import { listed } from '../connections/printer'
import { HOTSPOT, MALLOW_ID, NewPrinter, SETUP, WEB, carryOn, controlOnTheWeb, newPrinterOverBluetooth, printerAnswersAt, servedByNewPrinter } from './new-printer-fake'
import { PRESETS, usePrinter } from './printer'
import { MOCK_PORT } from '../ports'

test.use({ signedIn: false, serviceWorkers: 'block' })

/** The name every printer answers to: its front page is the list of them all. */
const SHARED = 'http://muon3d.local'

/** Pictures for a review: only with SHOT_DIR. */
const shot = async (page: Page, name: string) => {
  await capture(page)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}-${test.info().project.name}.png` })
}

const title = (page: Page) => page.locator('.setup-frame h1')

/** No refused request is shown as something that went wrong. */
async function noComplaint (page: Page) {
  await expect(page.getByText(/not available yet|nobody has pressed|only lets its own screen/)).toHaveCount(0)
  await expect(page.locator('.v-snack__content, [role="alert"]').filter({ hasText: /\S/ })).toHaveCount(0)
}

/** No stop is drawn in set-up, at any step. */
async function noStop (page: Page) {
  await expect(page.getByTestId('setup-estop')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /emergency stop/i })).toHaveCount(0)
}

const stops = (printer: NewPrinter) => printer.asked.filter(a => a.path === '/printer/emergency_stop').length
const STOPPED = /Mallow stopped\./
const NOT_CONFIRMED = /not confirmed/i

/** Ctrl+Shift+E reaches the printer that is being set up, and the notice, over everything, says what became of it. */
async function keyStops (page: Page, printer: NewPrinter, said = STOPPED) {
  const before = stops(printer)
  await page.keyboard.press('Control+Shift+E')
  await expect.poll(() => stops(printer)).toBeGreaterThan(before)
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toContainText(said, { timeout: 15_000 })
  await expect(notice).not.toContainText('Boxwood')
  expect(await notice.evaluate(el => {
    const box = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
  })).toBe(true)
  // Away, so that the next press says its own.
  await page.getByTestId('stop-close').click()
  await expect(notice).toHaveCount(0)
}

/** And on a set-up's own page Ctrl+Shift+E still reaches the printer that is being set up. */
async function noStopButKey (page: Page, printer: NewPrinter) {
  await noStop(page)
  await keyStops(page, printer)
}

async function chooseWifi (page: Page, options: { plain: boolean }) {
  await expect(title(page)).toHaveText('Choose your Wi-Fi')
  await clickStep(page, 'wifi-HomeWiFi')
  await page.getByTestId('wifi-key').fill('correct horse battery staple')
  await clickStep(page, 'wifi-connect')
  // On the printer's own page the password can be read on the way: the person is asked first (KAN-12698).
  if (options.plain) await clickStep(page, 'plain-send-anyway')
  await expect(title(page)).toHaveText('Mallow is online')
  await expect(page.getByTestId('join-done')).toHaveText('It is on HomeWiFi now.')
}

/** From the joined Wi-Fi to the last step, with everything that needs the printer's screen left for later. */
async function nameAndFinish (page: Page) {
  await expect(page.getByTestId('region-pick')).toHaveValue('DE')
  await page.getByTestId('region-pick').selectOption('GB')
  await clickStep(page, 'region-confirm')
  // This page's own join result stands until the person goes on.
  await clickStep(page, 'join-continue')
  await expect(title(page)).toHaveText('Name your printer')
  await clickStep(page, 'name-save')
  await expect(title(page)).toHaveText('Add Mallow to your account')
  await clickStep(page, 'remote-skip')
  await expect(title(page)).toHaveText('First calibration')
  await clickStep(page, 'ready-later')
}

test.describe('over the printer\'s hotspot', () => {
  test('its address opens the set-up by itself, says nothing in red, and shows no stop', async ({ page }) => {
    const { printer } = await servedByNewPrinter(page)
    await page.goto(`${HOTSPOT}/`)
    await ready(page)
    await expect(page.getByRole('heading', { name: 'Find your M1' })).toBeVisible()
    await expect(page.getByTestId('new-printer-connection')).toContainText('Connected on this network')
    await noComplaint(page)
    await shot(page, '1-start')
    await noStopButKey(page, printer)
    // The page has claimed nothing yet: whoever presses Start sets it up.
    expect(printer.posts).toEqual([])
  })

  test('Not now leads to its card, with Set up as the one thing to do, and back', async ({ page }) => {
    await servedByNewPrinter(page)
    await page.goto(`${HOTSPOT}/`)
    await ready(page)
    await clickStep(page, 'new-printer-not-now')
    const cards = page.locator('[data-tid^="printer-tile-"], .nearby-card')
    await expect(cards).toHaveCount(1)
    await expect(cards.first()).toContainText('Not set up yet')
    await expect(cards.first().getByTestId('card-set-up')).toHaveText('Set up')
    await shot(page, '6-its-card')
    // Also after a while: its refusals do not come up here, and the list stays where the person went.
    await page.waitForTimeout(4000)
    await noComplaint(page)
    await expect(cards).toHaveCount(1)
    await page.getByTestId('card-set-up').click()
    await expect(page.getByRole('heading', { name: 'Find your M1' })).toBeVisible()
  })

  test('a page of the printer opened by its address stays, with a line to its set-up', async ({ page }) => {
    await servedByNewPrinter(page)
    await page.goto(`${HOTSPOT}/mallow-8a7f/wifi`)
    await ready(page)
    await expect(page).toHaveURL(/mallow-8a7f\/wifi/)
    const opened = page.url()
    await expect(page.getByTestId('setup-line')).toBeVisible()
    await expect(page).toHaveURL(opened)
    await clickStep(page, 'setup-line-finish')
    await expect(page.getByRole('heading', { name: 'Find your M1' })).toBeVisible()
    await noComplaint(page)
  })

  test('half set up and nobody has pressed: its address opens its own page, with the line to its set-up', async ({ page }) => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    await servedByNewPrinter(page, printer)
    await page.goto(`${HOTSPOT}/`)
    await ready(page)
    await expect(page).toHaveURL(/mallow-8a7f/)
    await expect(page.getByTestId('setup-line')).toBeVisible()
    await expect(page.getByTestId('setup-line-finish')).toBeVisible()
    await noComplaint(page)
  })

  test('from the first page to the ordinary one', async ({ page }) => {
    const { printer } = await servedByNewPrinter(page)
    const done = carryOn(printer)
    await page.goto(`${HOTSPOT}/`)
    await ready(page)
    await clickStep(page, 'new-printer-start')
    await chooseWifi(page, { plain: true })
    await noStopButKey(page, printer)
    await nameAndFinish(page)

    // It is set up, and opens with the first press of its knob.
    await expect(title(page)).toHaveText('Press Mallow’s knob once')
    expect(printer.doc.state).toBe('complete')
    await expect(page.getByTestId('setup-press-waiting')).toBeVisible()
    await shot(page, '4-press-the-knob')
    await expect(page.getByTestId('new-printer-open')).toHaveCount(0)
    await noStopButKey(page, printer)
    await noComplaint(page)
    printer.press()
    await expect(title(page)).toHaveText('Mallow')
    // Its first calibration was left for later: that is what the page says, and nothing about being ready.
    await expect(page.locator('.setup-frame .sub')).toHaveText('Its first calibration is still to do. Its screen offers it.')
    await expect(page.locator('.setup-frame')).not.toContainText('ready for its first print')
    await shot(page, '5-set-up')
    await clickStep(page, 'new-printer-open')
    await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 60_000 })
    // Its ordinary page, with what the printer says now.
    await expect(page).not.toHaveURL(/setup|printers\/new/)
    await expect(page.getByText(/\d+\.\d\s*°/).first()).toBeVisible({ timeout: 30_000 })
    done()
  })

  test('/setup goes on from Start, with the claim before anything else', async ({ page }) => {
    const { printer } = await servedByNewPrinter(page)
    await page.goto(`${HOTSPOT}/setup`)
    await ready(page)
    await clickStep(page, 'setup-start')
    await expect(title(page)).toHaveText('Choose your Wi-Fi')
    expect(printer.posts[0]).toBe('driver')
    await noStopButKey(page, printer)
    // Loaded again in the middle: the same device, and no question at the printer.
    await page.reload()
    await ready(page)
    await expect(title(page)).toHaveText('Choose your Wi-Fi')
  })

  test('/setup: another printer is at the address by the time the password would go, and it is not sent', async ({ page }) => {
    const { printer } = await servedByNewPrinter(page)
    await page.goto(`${HOTSPOT}/setup`)
    await ready(page)
    await clickStep(page, 'setup-start')
    await expect(title(page)).toHaveText('Choose your Wi-Fi')
    await page.route(`${HOTSPOT}/server/muon/identity`, route => route.fulfill({ json: { result: { suffix: '367a', endpoint_id: 'ab'.repeat(32) } } }))
    await clickStep(page, 'wifi-HomeWiFi')
    await page.getByTestId('wifi-key').fill('correct horse battery staple')
    await clickStep(page, 'wifi-connect')
    await expect(page.getByText('This address now reaches a different printer. The password was not sent.')).toBeVisible()
    await expect(page.getByTestId('plain-send-anyway')).toHaveCount(0)
    expect(printer.posts).not.toContain('network')
  })

  test('set up, and nobody has pressed: every page of it says so, and goes on with the press', async ({ page }) => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/finish`, args: { rev: 2 } })
    await servedByNewPrinter(page, printer)
    await page.goto(`${HOTSPOT}/`)
    await ready(page)
    await expect(page.getByTestId('setup-press-waiting')).toBeVisible()
    await expect(title(page)).toHaveText('Press Mallow’s knob once')
    await noComplaint(page)
    printer.press()
    // Set up, and not by this visit: its own page takes this one's place.
    await expect(page).toHaveURL(/mallow-8a7f/, { timeout: 30_000 })
    await expect(page.getByTestId('setup-press-waiting')).toHaveCount(0)
  })

  test('another device is at it: who, and when it is free; then Start', async ({ page }) => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/driver`, args: { kind: 'phone', client_id: 'p', app_setup: 1, device: 'iphone' } })
    await servedByNewPrinter(page, printer)
    await page.goto(`${HOTSPOT}/setup`)
    await ready(page)
    await expect(page.getByTestId('setup-elsewhere')).toContainText('An iPhone is setting it up')
    printer.wait(31)
    await expect(page.getByTestId('setup-start')).toBeVisible()
  })

  test('a set-up another device began: the yes at the printer is waited for with its time, and ends', async ({ page }) => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    printer.wait(31)
    await servedByNewPrinter(page, printer)
    await page.goto(`${HOTSPOT}/setup`)
    await ready(page)
    await clickStep(page, 'setup-start')
    await expect(page.getByTestId('setup-gate-ask')).toContainText(/\d+ s left/)
    await shot(page, '7-asked-at-the-printer')
    printer.wait(61)
    await expect(page.getByTestId('setup-gate-no_answer')).toContainText('Nobody answered at Mallow')
    await expect(page.getByTestId('setup-gate-again')).toBeDisabled()
    await noComplaint(page)
  })

  test('a printer that has not found out yet whether it is new is preparing, not set up', async ({ page }) => {
    const printer = new NewPrinter()
    printer.undecided = true
    await page.clock.install()
    await servedByNewPrinter(page, printer)
    await page.goto(`${HOTSPOT}/setup`)
    await ready(page)
    await expect(page.getByTestId('setup-connecting')).toContainText('Preparing the printer')
    // Younger than 15 s.
    await page.clock.runFor(8_000)
    await expect(page.getByTestId('setup-connecting')).toContainText('Preparing the printer')
    // After that it counts as set up, and the page goes on as for any such printer: this one still waits for its first press.
    await page.clock.runFor(8_000)
    await expect(title(page)).toHaveText(/knob once/)
    await expect(page.getByTestId('setup-connecting')).toHaveCount(0)
  })
})

test.describe('from Control on the web', () => {
  const nearby = async (page: Page, options: { advertise?: boolean } = {}) => {
    const printer = await newPrinterOverBluetooth(page, undefined, options)
    await page.goto('/')
    await ready(page)
    await page.getByRole('button', { name: 'Look nearby' }).click()
    return printer
  }

  /** This server's mock is Control's own printer: the fake radio leaves it with none. */
  const withOwnPrinter = (page: Page) => page.route('**/config.json', async route => {
    const config = await (await route.fetch()).json()
    await route.fulfill({ json: { ...config, hosted: false, endpoints: [`http://localhost:${MOCK_PORT}`], blacklist: (config.blacklist ?? []).filter((host: string) => host !== 'localhost') } })
  })
  /** Somebody started the self-test at the printer's screen. */
  const calibrates = (printer: NewPrinter) =>
    Object.assign(printer.doc, { cursor: 'ready', rev: printer.doc.rev + 1, op: { kind: 'ready_item', item: 'self_test', id: 'op_1', started: 1, phase: 'running', progress: null } })

  // A printer's own page keeps the key for its printer, whatever window is open over it.
  test('Ctrl+Shift+E in the Bluetooth window over another printer\'s own page stops that page\'s printer, and the window names no key', async ({ page }) => {
    const open = await usePrinter(page, PRESETS.idleHomed())
    open.state.answers['printer.emergency_stop'] = 'ok'
    const printer = await newPrinterOverBluetooth(page)
    await withOwnPrinter(page)
    await page.goto('/boxwood-367a')
    await ready(page)
    await page.getByTestId('printer-switch').click()
    await page.getByRole('link', { name: 'Look nearby' }).click()
    await page.getByTestId('switcher-found').locator('.muon-card').click()
    const sheet = page.getByTestId('ble-setup')
    await clickStep(page, 'ble-sas-match', sheet)
    await expect(sheet.getByRole('progressbar', { name: 'Wi-Fi' })).toBeVisible()
    calibrates(printer)
    await expect(sheet.getByTestId('setup-moving')).toContainText('To stop it, use the stop on the printer\'s screen if it shows one, or switch it off at the power.', { timeout: 15_000 })
    await expect(sheet).not.toContainText('Ctrl+Shift+E')
    await expect(page).toHaveURL(/boxwood-367a/)
    await page.keyboard.press('Control+Shift+E')
    await expect(page.getByTestId('stop-notice')).toContainText(/Boxwood stopped\./, { timeout: 15_000 })
    expect(stops(printer)).toBe(0)
  })

  for (const [width, height] of [[320, 640], [390, 844], [800, 600], [1280, 800]]) {
    test(`over a printer's page the Bluetooth window stands below its bar at ${width} px: Close closes it, and the stop is that page's`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      const open = await usePrinter(page, PRESETS.idleHomed())
      open.state.answers['printer.emergency_stop'] = 'ok'
      const printer = await newPrinterOverBluetooth(page)
      await withOwnPrinter(page)
      await page.goto('/boxwood-367a')
      await ready(page)
      await page.getByTestId('printer-switch').click()
      await page.getByRole('link', { name: 'Look nearby' }).click()
      await page.getByTestId('switcher-found').locator('.muon-card').click()
      const sheet = page.getByTestId('ble-setup')
      await expect(sheet.getByTestId('ble-sas')).toBeVisible()
      if (process.env.CLOSE_PICTURES) {
        await page.waitForTimeout(3000)
        await page.screenshot({ path: `${process.env.CLOSE_PICTURES}/close-${width}.png` })
      }
      const bar = (await page.locator('.app-header--stop-space').first().boundingBox())!
      const close = (await page.getByTestId('ble-setup-close').boundingBox())!
      expect(close.y).toBeGreaterThanOrEqual(bar.y + bar.height)
      const frame = (await sheet.boundingBox())!
      expect(Math.round(frame.y + frame.height)).toBeLessThanOrEqual(height)
      await page.mouse.click(close.x + close.width / 2, close.y + close.height / 2)
      await expect(sheet).toBeHidden()
      expect(open.called('printer.emergency_stop')).toHaveLength(0)
      expect(stops(printer)).toBe(0)
      await expect(page).toHaveURL(/boxwood-367a/)
    })
  }

  // Over the list the window's printer has the key while it is open, not the one Control has open.
  for (const own of [true, false]) {
    test(`Ctrl+Shift+E in the Bluetooth window stops the new printer, ${own ? 'not the app\'s own' : 'with no printer open'}; closed, the key is the page's again`, async ({ page }) => {
      const open = await usePrinter(page, PRESETS.idleHomed())
      open.state.answers['printer.emergency_stop'] = 'ok'
      const printer = await newPrinterOverBluetooth(page)
      if (own) await withOwnPrinter(page)
      await page.goto('/')
      await ready(page)
      // With a printer of its own the list has the Bluetooth button; without one, the welcome's.
      await (own ? page.getByTestId('connect-bluetooth') : page.getByRole('button', { name: 'Look nearby' })).click()
      if (!own) await page.getByTestId('found-set-up').click()
      const sheet = page.getByTestId('ble-setup')
      await expect(sheet.getByTestId('ble-sas')).toBeVisible()
      // Before the characters were compared its answer proves nothing.
      await keyStops(page, printer, NOT_CONFIRMED)
      await clickStep(page, 'ble-sas-match', sheet)
      await expect(sheet.getByRole('progressbar', { name: 'Wi-Fi' })).toBeVisible()
      await keyStops(page, printer)
      await clickStep(page, 'ble-setup-close')
      await expect(sheet).toBeHidden()
      const before = stops(printer)
      await page.keyboard.press('Control+Shift+E')
      await expect(page.getByTestId('stop-notice')).toContainText(own ? 'Boxwood' : 'Nothing was stopped')
      expect(stops(printer)).toBe(before)
    })
  }

  test('over Bluetooth: the characters on both screens, the Wi-Fi, and the first press', async ({ page }) => {
    const printer = await nearby(page)
    const done = carryOn(printer)
    await page.getByTestId('found-set-up').click()
    const sheet = page.getByTestId('ble-setup')
    const question = sheet.getByTestId('ble-sas')
    await expect(question).toBeVisible()
    // What this page asks about is what stands on the printer's screen.
    expect(printer.onScreen).toMatch(/^.{8}$/)
    expect((await question.getAttribute('aria-label'))!.replace(/^Characters: /, '').replace(/zero/g, '0').replace(/\s/g, '')).toBe(printer.onScreen)
    await shot(page, '2-characters')
    // Before the characters were compared its answer proves nothing.
    await noStop(page)
    await keyStops(page, printer, NOT_CONFIRMED)
    expect(printer.doc.state).toBe('new')
    await clickStep(page, 'ble-sas-match', sheet)
    await expect(sheet.getByRole('progressbar', { name: 'Wi-Fi' })).toBeVisible()
    await chooseWifi(page, { plain: false })
    await noStopButKey(page, printer)
    await nameAndFinish(page)
    await expect(title(page)).toHaveText('Press Mallow’s knob once')
    await expect(sheet.getByRole('progressbar', { name: 'Ready' })).toBeVisible()
    await clickStep(page, 'setup-press-done', sheet)
    await expect(sheet).toBeHidden()
    done()
  })

  test('calibrating, over Bluetooth alone: the line names the key, and the key stops it', async ({ page }) => {
    const printer = await nearby(page)
    await page.getByTestId('found-set-up').click()
    const sheet = page.getByTestId('ble-setup')
    await clickStep(page, 'ble-sas-match', sheet)
    await expect(sheet.getByRole('progressbar', { name: 'Wi-Fi' })).toBeVisible()
    calibrates(printer)
    const line = sheet.getByTestId('setup-moving')
    await expect(line).toContainText('The printer may move and heat up now.', { timeout: 15_000 })
    // A phone is told of no key.
    await expect(line).toContainText(test.info().project.name === 'phone' ? 'To stop it, use the stop on the printer\'s screen' : 'To stop it, press Ctrl+Shift+E')
    await expect(sheet.getByTestId('setup-moving-open')).toHaveCount(0)
    await shot(page, '9-moving-bluetooth')
    await keyStops(page, printer)
  })

  test('its screen is dark: the way over its own Wi-Fi, by its four characters, and nobody is asked there', async ({ page }) => {
    const printer = await nearby(page)
    await page.getByTestId('found-set-up').click()
    await clickStep(page, 'ble-sas-dark')
    await expect(page.getByTestId('setup-own-wifi-name')).toContainText('starts with Muon- and ends with 8a7f')
    await expect(page.getByTestId('setup-own-wifi-name')).not.toContainText(/mallow/i)
    await shot(page, '3-dark-screen')
    await expect(page.getByTestId('setup-own-wifi-open')).toHaveAttribute('href', `${HOTSPOT}/setup`)
    await expect.poll(() => printer.doc.driver).toBeNull()
    expect(printer.ask({ who: 'the same laptop on its Wi-Fi', method: 'POST', path: `${SETUP}/driver`, args: { kind: 'phone', client_id: 'x', app_setup: 1 } }).body.ok).toBe(true)
  })

  test('a new printer that is heard has one entry, in its card, and one button: Set up Wi-Fi', async ({ page }) => {
    await nearby(page, { advertise: true })
    const list = page.getByTestId('found-list')
    await expect(list.locator('.nearby-card')).toHaveCount(1)
    await expect(list.locator('.nearby-card').getByTestId('found-set-up')).toHaveText('Set up Wi-Fi')
    await expect(list.locator('.nearby-card').locator('button.btn')).toHaveCount(1)
  })

  test('found on this network, in a browser without Bluetooth: the way over its own Wi-Fi, by name', async ({ page }) => {
    const { printer } = await printerAnswersAt(page, 'http://192.168.1.37', undefined, { via: 'lan', serves: false })
    await page.addInitScript(() => { Object.defineProperty(navigator, 'bluetooth', { value: undefined }) })
    await lna(page, 'granted', '192.168.1.37')
    await listed(page, { printer_id: MALLOW_ID, name: 'Mallow · 8A7F', local_addrs: ['192.168.1.37'], secure_name: undefined })
    await controlOnTheWeb(page)
    await page.goto(`${WEB}/printers/new/8a7f`)
    await ready(page)
    await expect(page.getByTestId('setup-own-wifi')).toContainText('Muon-mallow-8a7f')
    await expect(page.getByTestId('new-printer-start')).toHaveCount(0)
    await noStopButKey(page, printer)
    // Nothing of a set-up was posted, which the printer would have refused.
    expect(printer.posts).toEqual([])
  })
})

test('a printer that joins networks only at its own screen says so before one is picked', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed())
  await page.route('**/server/aux/permissions', route => route.fulfill({
    json: { claimed: true, knobs: [{ id: 'wifi_change', value: 'owner_at_printer', values: ['anyone', 'owner', 'owner_at_printer'] }], switches: [] }
  }))
  await open('/wifi')
  await expect(page.getByTestId('wifi-join-elsewhere').first()).toContainText('joins a network only at its own screen')
})

test.describe('a set-up page\'s address, typed or bookmarked', () => {
  const finished = () => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/finish`, args: { rev: 2 } })
    printer.press()
    return printer
  }

  // Nobody is signed in: the printer's own page cannot open here, so the set-up page stays, with the stop drawn.
  for (const path of ['/setup', '/printers/new/8a7f']) {
    test(`${path} on a finished printer whose page cannot open here: a press on the button stops it`, async ({ page }) => {
      const { printer } = await servedByNewPrinter(page, finished())
      await page.route(`${HOTSPOT}/server/info`, route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }))
      await page.goto(`${HOTSPOT}${path}`)
      await ready(page)
      const stop = page.getByTestId('setup-estop')
      await expect(stop).toBeVisible()
      const before = stops(printer)
      await stop.click()
      await expect(page.getByTestId('setup-estop-said')).toHaveText('Stopped')
      expect(stops(printer)).toBeGreaterThan(before)
    })
  }

  for (const path of ['/setup', '/printers/new/8a7f']) {
    for (const idle of [true, false]) {
      test(`${path} on a finished ${idle ? 'idle' : 'printing'} printer: its own page with the stop, and Back does not return`, async ({ page }) => {
        await servedByNewPrinter(page, finished(), HOTSPOT, { idle })
        await page.goto('about:blank')
        await page.goto(`${HOTSPOT}${path}`)
        await expect(page).toHaveURL(`${HOTSPOT}/mallow-8a7f`, { timeout: 30_000 })
        await ready(page)
        await expect(page.locator('[data-tid="estop"]:visible').first()).toBeVisible()
        await expect(page.getByTestId('setup-estop')).toHaveCount(0)
        await shot(page, `8-moved-${idle ? 'idle' : 'printing'}`)
        await page.goBack()
        await expect(page).toHaveURL('about:blank')
      })
    }

    test(`${SHARED}${path} on a finished printer: that printer's own page with the stop, not the list`, async ({ page }) => {
      await servedByNewPrinter(page, finished(), SHARED)
      await page.goto(`${SHARED}${path}`)
      await ready(page)
      await expect(page).toHaveURL(`${SHARED}/mallow-8a7f`, { timeout: 30_000 })
      await ready(page)
      await expect(page.locator('[data-tid="estop"]:visible').first()).toBeVisible()
      await shot(page, `8-moved-shared${path.replace(/\//g, '-')}`)
    })

    test(`${path} on a finished printer: Ctrl+Shift+E before the page moves is sent and answered here, and the stop is drawn`, async ({ page }) => {
      const { printer } = await servedByNewPrinter(page, finished())
      let answer = () => {}
      const held = new Promise<void>(resolve => { answer = resolve })
      await page.route(`${HOTSPOT}/server/info`, async route => { await held; await route.fallback() })
      await page.goto(`${HOTSPOT}${path}`)
      await expect(page.getByTestId(path === '/setup' ? 'setup-connecting' : 'new-printer-moving')).toBeVisible({ timeout: 30_000 })
      await expect.poll(() => printer.asked.some(a => a.path === '/server/muon/setup')).toBe(true)
      const before = stops(printer)
      await page.keyboard.press('Control+Shift+E')
      answer()
      const notice = page.getByTestId('stop-notice')
      await expect(notice).toContainText(STOPPED, { timeout: 15_000 })
      expect(stops(printer)).toBeGreaterThan(before)
      await expect(page).toHaveURL(`${HOTSPOT}${path}`)
      await page.getByTestId('stop-close').click()
      await expect(notice).toHaveCount(0)
      await expect(page.getByTestId('setup-estop')).toBeVisible()
      await expect(page.getByTestId('new-printer-moving')).toHaveCount(0)
      await expect(page).toHaveURL(`${HOTSPOT}${path}`)
    })

    test(`${path} on a new printer: its set-up, with no stop button`, async ({ page }) => {
      const { printer } = await servedByNewPrinter(page)
      await page.goto(`${HOTSPOT}${path}`)
      await ready(page)
      await expect(page.getByRole('heading', { name: 'Find your M1' })).toBeVisible()
      await expect(page.getByTestId(path === '/setup' ? 'setup-start' : 'new-printer-start')).toBeEnabled()
      await expect(page).toHaveURL(`${HOTSPOT}${path}`)
      await noStopButKey(page, printer)
    })
  }
})

test.describe('while the printer in set-up calibrates', () => {
  for (const from of [`${HOTSPOT}/setup`, `${HOTSPOT}/printers/new/8a7f`, `${SHARED}/setup`, `${SHARED}/printers/new/8a7f`]) {
    const { origin, pathname: path } = new URL(from)
    test(`${origin === HOTSPOT ? path : from} says it may move, shows no stop of its own, and opens the printer's page with the stop`, async ({ page }) => {
      const printer = new NewPrinter()
      printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
      printer.press()
      // Somebody started the self-test at the printer's screen.
      Object.assign(printer.doc, { cursor: 'ready', op: { kind: 'ready_item', item: 'self_test', id: 'op_1', started: 1, phase: 'running', progress: null } })
      await servedByNewPrinter(page, printer, origin)
      await page.goto(from)
      await ready(page)
      // A phone is told of no key.
      const key = test.info().project.name === 'phone' ? '' : ' or press Ctrl+Shift+E,'
      await expect(page.getByTestId('setup-moving')).toContainText(`The printer may move and heat up now. To stop it, open the printer page,${key} or switch it off at the power.`)
      await expect(page.getByTestId('setup-estop')).toHaveCount(0)
      await shot(page, `9-moving${path.replace(/\//g, '-')}`)
      const wide = page.viewportSize()!
      await page.setViewportSize({ width: 320, height: wide.height })
      await expect(page.getByTestId('setup-moving-open')).toBeInViewport()
      expect(await page.getByTestId('setup-moving').evaluate(el => el.getBoundingClientRect().right <= window.innerWidth && el.scrollWidth <= el.clientWidth)).toBe(true)
      await shot(page, `9-moving-320${path.replace(/\//g, '-')}`)
      await page.setViewportSize(wide)
      await page.getByTestId('setup-moving-open').click()
      await expect(page).toHaveURL(`${origin}/mallow-8a7f`, { timeout: 30_000 })
      await ready(page)
      await expect(page.locator('[data-tid="estop"]:visible').first()).toBeVisible()
      await expect(page).toHaveURL(`${origin}/mallow-8a7f`)
    })
  }
})
