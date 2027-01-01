import type { Page } from '@playwright/test'
import { capture, expect, ready, test } from './screens'
import { VITE_PORT } from '../ports'
import { carryOn, controlOnTheWeb, newPrinterOverBluetooth, WEB } from '../control/new-printer-fake'

test.use({ signedIn: false, serviceWorkers: 'block' })

async function open (page: Page) {
  await controlOnTheWeb(page)
  const printer = await newPrinterOverBluetooth(page)
  await page.route(WEB + '/config.json', async route => {
    const response = await route.fetch({ url: `http://localhost:${VITE_PORT}/config.json` })
    await route.fulfill({ response, json: { ...await response.json(), hosted: true, endpoints: [], blacklist: [new URL(WEB).hostname, 'localhost', '127.0.0.1'] } })
  })
  await page.goto(WEB + '/printers/new/8a7f')
  await ready(page)
  await expect(page.getByTestId('new-printer-start')).toBeEnabled()
  return printer
}

async function tabTo (page: Page, tid: string) {
  const target = page.getByTestId(tid)
  await expect(target).toBeVisible()
  await expect(target).toBeEnabled()
  for (let i = 0; i < 30; i++) {
    if (await target.evaluate(el => el === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  await expect(target).toBeFocused()
}

async function press (page: Page, tid: string) {
  await tabTo(page, tid)
  await capture(page)
  await page.keyboard.press('Enter')
}

test('keyboard from search through comparison, Wi-Fi and the final press', async ({ page }) => {
  const printer = await open(page)
  const done = carryOn(printer)
  try {
    await press(page, 'new-printer-start')
    await expect(page.getByTestId('ble-sas')).toBeVisible()
    await expect(page.getByTestId('setup-ble-compare').locator('h1')).toBeFocused()
    await capture(page)
    await page.keyboard.press('Enter')
    await press(page, 'wifi-HomeWiFi')
    await tabTo(page, 'wifi-key')
    await page.keyboard.type('correct horse battery staple')
    await capture(page)
    await page.keyboard.press('Enter')
    await tabTo(page, 'region-pick')
    await expect(page.getByTestId('region-pick')).toHaveValue('DE')
    expect(printer.posts).not.toContain('region')
    // Native select type-ahead also works where arrow keys open the platform picker.
    await page.keyboard.press('u')
    await expect(page.getByTestId('region-pick')).toHaveValue('GB')
    await tabTo(page, 'region-confirm')
    await expect(page.getByTestId('region-pick')).toHaveValue('GB')
    expect(printer.posts).not.toContain('region')
    await capture(page)
    await page.keyboard.press('Enter')
    for (const tid of ['join-continue', 'name-save', 'remote-skip', 'ready-later', 'setup-press-done']) {
      await press(page, tid)
    }
    await expect(page.getByTestId('ble-setup')).toBeHidden()
    expect(printer.doc.region.declared_country).toBe('GB')
    expect(printer.doc.state).toBe('complete')
  } finally {
    done()
  }
})

test('back from the knob keeps the comparison, leaving releases the claim', async ({ page }) => {
  const printer = await open(page)
  await press(page, 'new-printer-start')
  await expect(page.getByTestId('ble-sas')).toBeVisible()
  const code = printer.onScreen
  const posts = [...printer.posts]
  await press(page, 'ble-sas-dark')
  await press(page, 'ble-sas-see')
  await expect(page.getByTestId('ble-sas-match')).toBeVisible()
  expect(printer.onScreen).toBe(code)
  expect(printer.posts).toEqual(posts)
  await capture(page)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('ble-setup')).toBeHidden()
  await expect(page.getByTestId('new-printer-start')).toBeEnabled()
  await expect.poll(() => printer.doc.driver).toBeNull()
  expect(printer.doc.state).toBe('new')
})

test('reduced motion keeps stills and omits films, waves and stagger', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const films: string[] = []
  page.on('request', request => { if (/\.mp4(\?|$)/.test(request.url())) films.push(request.url()) })
  await open(page)
  await expect(page.locator('.setup-stage img')).toBeVisible()
  await press(page, 'new-printer-start')
  await expect(page.getByTestId('ble-sas')).toBeVisible()
  await expect(page.locator('.setup-stage img')).toHaveAttribute('src', /code\.avif$/)
  await press(page, 'ble-sas-dark')
  await expect(page.locator('.setup-stage img')).toHaveAttribute('src', /knob\.avif$/)
  await expect(page.locator('.setup-stage video')).toHaveCount(0)
  expect(await page.locator('.setup-frame').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
  expect(films).toEqual([])
})
