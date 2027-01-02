import type { Page } from '@playwright/test'
import { capture, expect, ready, test } from './screens'
import { MALLOW_NEW } from '../fakes/blePair'
import { serveFakeSlicer } from '../fakes/print-many'
import { PRESETS, usePrinter } from '../control/printer'
import { MOCK_PORT, VITE_PORT } from '../ports'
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
    await expect(page.getByTestId('ble-sas')).toBeVisible()
    expect(printer.posts).not.toContain('driver/live')
    await press(page, 'ble-sas-match')
    await press(page, 'wifi-HomeWiFi')
    await tabTo(page, 'wifi-key')
    await page.keyboard.type('correct horse battery staple')
    await capture(page)
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('region-pick')).toBeVisible()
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

test('closing a comparison releases the claim and starts a fresh comparison next time', async ({ page }) => {
  const printer = await open(page)
  await press(page, 'new-printer-start')
  await expect(page.getByTestId('ble-sas')).toBeVisible()
  const code = printer.onScreen
  await press(page, 'ble-setup-close')
  await expect(page.getByTestId('ble-setup')).toBeHidden()
  await expect.poll(() => printer.doc.driver).toBeNull()
  await press(page, 'new-printer-start')
  await expect(page.getByTestId('ble-sas')).toBeVisible()
  expect(printer.onScreen).not.toBe(code)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Set up over Bluetooth' })).toBeHidden()
  await expect.poll(() => printer.doc.driver).toBeNull()
})

test('Match waits for both rows when the instructions fill the panel', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await page.addStyleTag({ content: '.wide main .sub { min-height: 85vh }' })
  await press(page, 'new-printer-start')
  const rows = page.getByTestId('ble-sas')
  const match = page.getByTestId('ble-sas-match')
  await expect(rows.locator('span')).toHaveCount(8)
  await expect(rows.locator('div').last()).not.toBeInViewport()
  await expect(match).toBeDisabled()
  await rows.scrollIntoViewIfNeeded()
  await expect(rows).toBeInViewport({ ratio: 1 })
  await expect(match).toBeEnabled()
})

test('the printer list removes setup immediately on Close', async ({ page }) => {
  const printer = await newPrinterOverBluetooth(page)
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'Look nearby' }).click()
  await page.getByTestId('found-set-up').click()
  const yes = page.getByTestId('ble-sas-match')
  await expect(yes).toBeDisabled()
  await expect(yes).toBeEnabled()
  await yes.dispatchEvent('click', { detail: 1 })
  await expect(yes).toBeVisible()
  expect(printer.posts).not.toContain('driver/live')
  await yes.click()
  await expect(page.getByTestId('wifi-HomeWiFi')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('wifi-HomeWiFi')).toBeVisible()
  await press(page, 'ble-setup-close')
  await expect(page.getByTestId('ble-setup')).toBeHidden()
  expect(printer.posts).not.toContain('driver/release')
})

test('Tab and the key field stay in setup over the slicer printer picker', async ({ page, open }) => {
  await serveFakeSlicer(page)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  const printer = await newPrinterOverBluetooth(page, undefined, { granted: true, advertise: true })
  await page.route('**/config.json', async route => {
    const config = await (await route.fetch()).json()
    await route.fulfill({ json: { ...config, hosted: false, endpoints: [`http://localhost:${MOCK_PORT}`], blacklist: [] } })
  })
  await page.addInitScript(({ id, advertised }) => {
    localStorage.setItem('muon.ble.printers', JSON.stringify({ ['e2e-' + advertised]: { endpointId: id, localName: advertised } }))
  }, MALLOW_NEW)
  await open('/slice')
  const slicer = page.frameLocator('iframe[title="Muon3D Slicer"]')
  await expect(slicer.locator('#status')).toHaveText('ready')
  await slicer.locator('#send-print').click()
  const picker = page.getByTestId('print-many-dialog')
  await picker.getByTestId('found-set-up').click()
  await tabTo(page, 'ble-sas-match')
  await page.keyboard.press('Space')
  await press(page, 'wifi-HomeWiFi')
  const field = page.getByTestId('wifi-key')
  await expect(field).toBeFocused()
  await page.keyboard.type('example key')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('example key')
  await press(page, 'ble-setup-close')
  await expect(page.getByTestId('ble-setup')).toBeHidden()
  expect(printer.posts).not.toContain('driver/release')
  await expect(picker).toBeVisible()
})

test('reduced motion keeps stills and omits films, waves and stagger', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const films: string[] = []
  page.on('request', request => { if (/\.mp4(\?|$)/.test(request.url())) films.push(request.url()) })
  await open(page)
  await expect(page.locator('.setup-stage img.destination')).toBeVisible()
  await press(page, 'new-printer-start')
  await expect(page.getByTestId('ble-sas')).toBeVisible()
  await expect(page.locator('.setup-stage img.destination')).toHaveAttribute('src', /code\.avif$/)
  await press(page, 'ble-sas-dark')
  await expect(page.getByTestId('setup-own-wifi-name')).toContainText("printer's screen shows this name")
  await expect(page.getByTestId('ble-sas-match')).toHaveCount(0)
  await expect(page.locator('.setup-stage video')).toHaveCount(0)
  expect(await page.locator('.setup-frame').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
  expect(films).toEqual([])
})

test('Escape during connection leaves Close available and the next Start dials again', async ({ page }) => {
  const printer = await open(page)
  await page.evaluate(() => {
    const radio = window as unknown as { __newPrinterAsk: (...args: string[]) => Promise<unknown> }
    const ask = radio.__newPrinterAsk
    radio.__newPrinterAsk = async (...args) => {
      radio.__newPrinterAsk = ask
      await new Promise(resolve => setTimeout(resolve, 1000))
      return ask(...args)
    }
  })
  await press(page, 'new-printer-start')
  const links = () => page.evaluate(() => (window as unknown as { __e2ePair: { bleLive: number } }).__e2ePair.bleLive)
  await expect.poll(links).toBe(1)
  await expect(page.getByTestId('setup-ble-connecting')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('ble-setup')).toBeVisible()
  await press(page, 'ble-setup-close')
  await expect(page.getByTestId('new-printer-start')).toBeEnabled()
  await expect.poll(links).toBe(0)
  await press(page, 'new-printer-start')
  await expect(page.getByTestId('ble-sas')).toBeVisible()
  expect(printer.onScreen).toHaveLength(8)
})

test('a quick press on the next page works', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/e2e/setup/harness.html?state=named')
  const main = page.locator('.setup-primary button')
  await main.click()
  await expect(page.locator('.setup-frame')).toHaveAttribute('data-screen', 'account')
  await main.click()
  await expect(page.locator('.setup-frame')).toHaveAttribute('data-screen', 'ready')
})
