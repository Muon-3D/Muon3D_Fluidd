/**
 * KAN-15204: parts that are not fetched with the first page: the printer login's rows at the end of the signed-in account
 * menu, the way to the System page, and two dialogs with nothing to type into (pending changes, ask for access). Each is
 * held back here, on the dev server's module, while the person goes on.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE, serveConsoleHere } from '../fakes/console'
import { usePrinter, PRESETS } from './printer'
import { pressSystemYes } from './system-yes'

test.use({ serviceWorkers: 'block' })

/** Holds a module back until `arrive`. `asked` counts the requests for it. */
async function held (page: Page, module: string) {
  let arrive = () => {}
  const gate = new Promise<void>(resolve => { arrive = resolve })
  const seen = { asked: 0, arrive: () => arrive() }
  await page.route(module, async route => {
    seen.asked++
    await gate
    await route.fallback()
  })
  return seen
}

test.describe('the printer login\'s rows come to the open account menu (KAN-15204)', () => {
  test.use({ signedIn: true })

  /** A stock Moonraker host with a login of its own, so the signed-in account menu ends with that login's rows. */
  async function openAccountMenu (page: Page) {
    await usePrinter(page, PRESETS.idleHomed(), { components: ['database', 'file_manager', 'klippy_apis', 'machine', 'data_store', 'webcam', 'update_manager', 'history', 'authorization'] })
    await page.route(/\/access\/user(\?|$)/, route => route.fulfill({ json: { result: { username: 'workshop', source: 'moonraker', created_on: 1 } } }))
    await page.route(/\/access\/users\/list/, route => route.fulfill({ json: { result: { users: [] } } }))
    const rows = await held(page, '**/src/components/layout/AppUserMenu.vue*')
    await page.goto('/settings/appearance', { waitUntil: 'commit' })
    await ready(page)
    const button = page.locator('[data-tid="account"]:visible').first()
    await expect(button).toBeVisible()
    expect(rows.asked, 'not fetched with the page').toBe(0)
    await button.click()
    await expect(page.getByTestId('account-card').first()).toBeVisible()
    return { rows, button }
  }

  const login = (page: Page) => page.locator('.acct-menu .v-subheader', { hasText: 'workshop' })

  test.beforeEach(async ({ page, account, baseURL }) => {
    account.staffRole = null
    await serveConsoleHere(page, account, new URL(baseURL!).origin)
  })

  test('they arrive at the end: nothing above them moves and the focus stays', async ({ page }) => {
    const { rows, button } = await openAccountMenu(page)
    const above = [page.getByTestId('account-card'), page.getByTestId('account-sign-out')]
    const places = async () => Promise.all(above.map(part => part.first().boundingBox()))
    // The menu has finished opening before its places are read.
    await page.waitForTimeout(500)
    const before = await places()
    await page.keyboard.press('ArrowDown')
    await expect(button).toBeFocused()
    await expect.poll(() => rows.asked).toBeGreaterThan(0)
    await expect(login(page)).toHaveCount(0)
    rows.arrive()
    await expect(login(page)).toBeVisible()
    await page.waitForTimeout(500)
    expect(await places()).toEqual(before)
    await expect(button).toBeFocused()
  })

  test('keys pressed before they are there activate nothing', async ({ page }) => {
    const { rows, button } = await openAccountMenu(page)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(button).toBeFocused()
    rows.arrive()
    await page.waitForTimeout(500)
    await expect(page).toHaveURL(/\/settings\/appearance$/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // Enter on the menu's own button may have closed it; it is still signed in, with the rows at its end.
    if (!await page.getByTestId('account-card').first().isVisible()) await button.click()
    await expect(page.getByTestId('account-sign-out').first()).toBeVisible()
    await expect(login(page)).toBeVisible()
  })
})

test('a restart pressed before its way to the System page has arrived asks there once, and sends nothing before the yes (KAN-15204)', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  printer.state.answers['printer.restart'] = 'ok'
  const lead = await held(page, '**/src/services/system/lead.ts*')
  const restarts = () => printer.calls.filter(c => /^(printer\.(firmware_)?restart|machine\.services\.restart)$/.test(c.method)).map(c => c.method)
  // The way to the System page may already be asked for by the command bar, which is fetched after the start on every
  // page and brings it: what counts is that the press waits for it, held back here.
  await open('/jobs')
  await page.getByTestId('quick-actions').first().click()
  await expect(page.getByTestId('quick-restart')).toBeVisible()
  await page.getByTestId('quick-restart').click()
  await expect.poll(() => lead.asked).toBeGreaterThan(0)
  await page.waitForTimeout(2000)
  await expect(page).toHaveURL(/\/jobs$/)
  await expect(page.getByTestId('system-question')).toHaveCount(0)
  expect(restarts()).toEqual([])
  lead.arrive()
  await expect(page).toHaveURL(/\/system$/)
  await expect(page.getByTestId('system-question')).toHaveCount(1)
  await page.waitForTimeout(500)
  expect(restarts()).toEqual([])
  await pressSystemYes(page)
  await expect.poll(restarts).toEqual(['printer.restart'])
  await page.waitForTimeout(500)
  expect(restarts()).toEqual(['printer.restart'])
})

test('Enter, a letter and Shift+H pressed before the pending changes dialog is there do nothing; it arrives with the title focused (KAN-15204)', async ({ page, open, isMobile }) => {
  test.skip(isMobile, 'the button is in the computer\'s top bar')
  const printer = await usePrinter(page, { ...PRESETS.idleHomed(), configfile: { save_config_pending: true, save_config_pending_items: { extruder: { z_offset: '1' } } } })
  const dialog = await held(page, '**/src/components/settings/PendingChangesDialog.vue*')
  await open('/jobs')
  const button = page.getByRole('button', { name: 'Save config & restart' })
  await expect(button).toBeEnabled()
  expect(dialog.asked, 'not fetched with the page').toBe(0)
  const moves = () => printer.calls.filter(c => /^(printer\.(gcode\.script|(firmware_)?restart|emergency_stop)|machine\.services\.restart)$/.test(c.method)).length
  // Shift+H homes from this page: it reaches the page's shortcuts here, so it is the key that must be held back below.
  await expect(async () => {
    await page.keyboard.press('Shift+H')
    expect(printer.gcode).toEqual(['G28'])
  }).toPass()
  const before = moves()
  await button.click()
  await expect.poll(() => dialog.asked).toBeGreaterThan(0)
  // The button may give up the focus after a click: the keys go to the page, and the wait holds them from every shortcut.
  await page.keyboard.press('Enter')
  await page.keyboard.press('a')
  await page.keyboard.press('Shift+H')
  await page.waitForTimeout(500)
  expect(printer.gcode, 'Shift+H homed nothing while the dialog was on its way').toEqual(['G28'])
  expect(moves()).toBe(before)
  await expect(page).toHaveURL(/\/jobs$/)
  await expect(page.locator('.v-dialog--active')).toHaveCount(0)
  await expect(page.getByTestId('pending-changes-save')).toHaveCount(0)
  dialog.arrive()
  await expect(page.getByTestId('pending-changes-save')).toBeVisible()
  await expect(page.locator('.m3-dlg__title', { hasText: 'Save the changes and restart Klipper?' })).toBeFocused()
  // The keys are let go half a second after it is drawn: an Enter then answers nothing either.
  await page.waitForTimeout(1000)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
  expect(printer.gcode).toEqual(['G28'])
  await page.getByTestId('pending-changes-save').click()
  await expect.poll(() => printer.gcode).toEqual(['G28', 'SAVE_CONFIG'])
})

test.describe('asking a printer for access, with the dialog held back (KAN-15204)', () => {
  test.use({ signedIn: true })
  const FOUND_HOST = '192.168.77.6'
  const json = { status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }

  test('Enter and a letter pressed while it is on its way ask nothing; it arrives with the focus in it and asks once', async ({ page }) => {
    let asked = 0
    await page.route(`${CONSOLE}/v1/printers`, route => route.fulfill({ ...json, body: JSON.stringify({ printers: [] }) }))
    await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
      ...json,
      body: JSON.stringify({ printers: [{ printer_id: 'larch-41c2', name: 'muon-larch-41c2', model: 'M1', linked: true, local_addrs: [FOUND_HOST] }] })
    }))
    await page.route(`http://${FOUND_HOST}/**`, route => {
      const { pathname } = new URL(route.request().url())
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: json.headers })
      if (pathname.startsWith('/server/muon/access/')) {
        asked++
        return route.abort('failed')
      }
      if (pathname === '/server/muon/link') return route.fulfill({ ...json, body: JSON.stringify({ result: { phase: 'linked', account: 'someone.else@example.com' } }) })
      if (pathname === '/server/muon/identity') {
        return route.fulfill({ ...json, body: JSON.stringify({ name: 'muon-larch-41c2', display: 'muon-larch-41c2', endpoint_id: 'larch-41c2', derived_name: 'larch', suffix: '41c2', entry: 'protected' }) })
      }
      return route.fulfill({ ...json, body: JSON.stringify({ result: { status: { webhooks: { state: 'ready' }, print_stats: { state: 'standby' } } } }) })
    })
    const dialog = await held(page, '**/src/components/muon-access/AccessRequestDialog.vue*')
    await page.goto('/')
    await ready(page)
    const found = page.getByTestId('found')
    await expect(found).toContainText('Larch', { timeout: 30_000 })
    await found.getByRole('button', { name: /More actions/ }).click()
    await page.getByTestId('card-menu-connection').click()
    expect(dialog.asked, 'not fetched with the page').toBe(0)
    await page.getByRole('button', { name: 'Ask for access' }).click()
    await expect.poll(() => dialog.asked).toBeGreaterThan(0)
    await page.keyboard.press('Enter')
    await page.keyboard.press('a')
    await page.waitForTimeout(500)
    await expect(page.locator('.app-dlg')).toHaveCount(0)
    expect(asked, 'the printer is asked by the dialog only').toBe(0)
    dialog.arrive()
    await expect(page.getByText("couldn't reach that printer to ask")).toBeVisible()
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.v-dialog__content'))).toBe(true)
    expect(asked).toBe(1)
  })
})
