/**
 * KAN-13215: on a printer's own page the top bar has the emergency stop beside the bell: one press, whole and pressable at
 * every width, signed out or not, offline, and with a dialog open. All printers has no stop in the bar.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { headerStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

async function printerPage (page: Page, open: (path: string) => Promise<void>, path = '/wifi') {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await open(path)
  return printer
}

/** Inside the screen, 48 px, and what a press at its middle and near each side lands on. */
async function expectWhole (page: Page) {
  await expect.poll(() => headerStop(page).evaluate(el => {
    const r = el.getBoundingClientRect()
    const hit = [4, r.width / 2, r.width - 4].every(x => el.contains(document.elementFromPoint(r.x + x, r.y + r.height / 2)))
    return hit && r.x >= 0 && r.right <= document.documentElement.clientWidth && r.width >= 48 && r.height >= 48
  })).toBe(true)
}

for (const width of [320, 390, 1440]) {
  test(`at ${width} px it is whole, named, the only one, and one press sends it`, async ({ page, open }, info) => {
    await page.setViewportSize({ width, height: 800 })
    const printer = await printerPage(page, open)
    await expectWhole(page)
    await expect(headerStop(page)).toHaveAccessibleName('Emergency stop Boxwood')
    await expect(page.locator('.app-header').getByRole('button', { name: /^Emergency stop/ })).toHaveCount(1)
    await page.screenshot({ path: info.outputPath(`header-stop-${width}.png`) })
    await headerStop(page).click()
    await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
    await expect(page.getByTestId('stop-notice')).toContainText('Boxwood stopped.')
    await expect(page.locator('.v-dialog--active')).toHaveCount(0)
  })

  test(`at ${width} px a long name gives way, not the stop`, async ({ page, open }) => {
    await page.setViewportSize({ width, height: 800 })
    await printerPage(page, open)
    await page.evaluate(() => {
      const store = (document.querySelector('.v-application') as any).__vue__.$store
      store.commit('config/setUiSettings', { general: { instanceName: 'The very long printer name in the far workshop by the window' } })
    })
    await expectWhole(page)
  })
}

for (const width of [316, 390]) {
  test(`at ${width} px the printer's name is still read beside it`, async ({ page, open }) => {
    await page.setViewportSize({ width, height: 800 })
    await printerPage(page, open)
    await expectWhole(page)
    await expect.poll(() => page.locator('.app-header .printer-switch__name').first().evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(30)
  })
}

test('with a dialog open it is still pressed', async ({ page, open }) => {
  const printer = await printerPage(page, open)
  await page.evaluate(() => { (document.querySelector('.v-application') as any).__vue__.$confirm('Sure?', { title: 'A question', persistent: true }) })
  await expect(page.locator('.v-dialog--active')).toBeVisible()
  await expectWhole(page)
  await headerStop(page).click()
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
})

test('with a dialog open, Ctrl+Shift+E stops the named printer', async ({ page, open, isMobile }) => {
  test.skip(isMobile, 'a phone has no keys')
  const printer = await printerPage(page, open)
  await page.evaluate(() => { (document.querySelector('.v-application') as any).__vue__.$confirm('Sure?', { title: 'A question', persistent: true }) })
  await expect(page.locator('.v-dialog--active')).toBeVisible()
  await page.keyboard.press('Control+Shift+E')
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await expect(page.getByTestId('stop-notice')).toContainText('Boxwood stopped.')
})

test('Tab reaches it, and Enter or Space stops once', async ({ page, open, isMobile }) => {
  test.skip(isMobile, 'a phone has no keys')
  const printer = await printerPage(page, open)
  for (let i = 0; i < 40 && !await headerStop(page).evaluate(el => el === document.activeElement); i++) await page.keyboard.press('Tab')
  await expect(headerStop(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await page.keyboard.press('Space')
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(2)
})

test('All printers has none in the bar', async ({ page, open }) => {
  await printerPage(page, open, '/')
  await expect(page.locator('.app-header')).toBeVisible()
  await expect(page.locator('[data-tid="header-stop"]')).toHaveCount(0)
})

// In a short window the account's menu lies over its own button, the stop under the finger.
test('signed out in a window 316 px high, a double tap on the menu\'s button does not stop; a press on the entry does', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the height is set here')
  await page.setViewportSize({ width: 900, height: 316 })
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await page.goto('/settings/appearance')
  await ready(page)
  await expect(page.locator('[data-tid="header-stop"]')).toHaveCount(0)
  const button = page.locator('.app-header [data-stop-menu]')
  const box = (await button.boundingBox())!
  // The page's clock stands, so a loaded machine cannot make two slow clicks of a double click.
  await page.evaluate(() => { const now = Date.now(); Date.now = () => now })
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 90 })
  await page.waitForTimeout(1000)
  expect(printer.called('printer.emergency_stop').length).toBe(0)
  await page.evaluate(() => { const then = Date.now(); Date.now = () => then + 1000 })
  if (!await page.locator('[data-tid="estop"]:visible').count()) await button.click()
  await page.locator('[data-tid="estop"]:visible').click()
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
})
