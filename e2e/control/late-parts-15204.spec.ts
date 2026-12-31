/**
 * KAN-15204: two parts are not fetched with the first page: the printer login's rows at the end of the signed-in account
 * menu, and the way to the System page. Each is held back here, on the dev server's module, while the person goes on.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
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
  // Jobs: a page that does not load the way to the System page itself (Control's and the Console's do).
  await open('/jobs')
  await page.getByTestId('quick-actions').first().click()
  await expect(page.getByTestId('quick-restart')).toBeVisible()
  expect(lead.asked, 'not fetched with the page').toBe(0)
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
