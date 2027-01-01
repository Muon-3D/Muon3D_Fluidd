/**
 * The page behind the code on the printer's screen: `https://control.muon3d.com/new?p=<first 16 digits of its id>`.
 * On a phone the app comes first. In the browser it is Bluetooth where there is one, else the printer's own Wi-Fi.
 */
import type { Page } from '@playwright/test'
import { expect, ready, test } from '../fixtures'
import { listed } from '../connections/printer'
import { VITE_PORT } from '../ports'
import { MALLOW_ID, WEB, controlOnTheWeb, newPrinterOverBluetooth, printerAnswersAt } from './new-printer-fake'

test.use({ signedIn: false, serviceWorkers: 'block' })

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1'
const P = MALLOW_ID.slice(0, 16)
/** Its name with a certificate: a phone's page asks nothing over plain http. */
const SECURE = 'd'.repeat(20) + '.muonlan.net'

/** Pictures for a review: only with SHOT_DIR. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOT_DIR) return
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}-${test.info().project.name}.png` })
}

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const app = (page: Page) => page.locator('a[href^="muon3d:"]')
const join = (page: Page) => page.getByTestId('setup-own-wifi-name')

async function scan (page: Page, query: string) {
  await page.goto(`${WEB}/new${query}`)
  await ready(page)
  await expect(title(page)).toBeVisible()
}

/** The page asks nobody anything, and draws no stop, before a choice. */
async function quiet (page: Page) {
  await expect(page.getByTestId('setup-estop')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /emergency stop/i })).toHaveCount(0)
}

const outline = (page: Page) => page.evaluate(() => {
  const on = document.activeElement!
  return { tag: on.tagName, style: getComputedStyle(on).outlineStyle }
})

test.describe('on a browser without Bluetooth', () => {
  test.use({ userAgent: IPHONE })

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: undefined }) })
    await controlOnTheWeb(page)
  })

  test('the app first, then the printer\'s own Wi-Fi in three steps, all in Control', async ({ page }) => {
    await scan(page, `?p=${P}&id=8a7f`)
    await expect(title(page)).toHaveText('Set up your M1')
    await expect(app(page)).toHaveText('Open in the app')
    await expect(app(page)).toHaveAttribute('href', `muon3d:///?add=1&p=${P}&id=8a7f`)
    await quiet(page)
    await shot(page, '1-first')
    // The app does not open here: the page says so after a moment, and where it will be.
    await app(page).evaluate(link => link.addEventListener('click', event => event.preventDefault()))
    await app(page).click()
    await expect(page.getByText("Don't have the app yet?")).toBeVisible()
    await shot(page, '2-no-app')
    await page.getByTestId('setup-browser').click()
    await expect(join(page)).toContainText('Join the network that starts with Muon- and ends with 8a7f')
    await expect(join(page)).toContainText("Join it only if the printer's screen shows this name. A new printer has no password. If yours asks for one, it's on the screen.")
    await expect(page.getByTestId('setup-own-wifi-open')).toHaveAttribute('href', 'http://10.42.0.1/setup')
    await expect(page.getByText("Open your phone's Wi-Fi settings")).toBeVisible()
    await expect(app(page)).toHaveText('Use the app instead')
    await quiet(page)
    await expect(page).toHaveURL(new RegExp(`^${WEB}/setup\\?`))
    await shot(page, '3-wifi-characters')
  })

  test('the title takes the focus without a ring; a link and a button reached by the keyboard have one', async ({ page }) => {
    await scan(page, `?p=${P}`)
    await expect.poll(() => outline(page)).toEqual({ tag: 'H1', style: 'none' })
    await page.keyboard.press('Tab')
    expect(await outline(page)).toEqual({ tag: 'A', style: 'solid' })
    await page.keyboard.press('Tab')
    expect(await outline(page)).toEqual({ tag: 'BUTTON', style: 'solid' })
  })

  test('the code of today gives no characters: any network that starts with Muon-', async ({ page }) => {
    await scan(page, `?p=${P}`)
    await page.getByTestId('setup-browser').click()
    await expect(join(page)).toContainText('Join the network that starts with Muon-')
    await expect(join(page)).not.toContainText('ends with')
    await shot(page, '4-wifi-unknown')
  })

  test.describe('and the printer on this network', () => {
    test.beforeEach(async ({ page }) => {
      await printerAnswersAt(page, `https://${SECURE}`, undefined, { via: 'lan', serves: false })
      await listed(page, { printer_id: MALLOW_ID, name: 'Mallow · 8A7F', local_addrs: [], secure_name: SECURE })
    })

    test('the id in the code gives its name, its Wi-Fi by name, and the way on', async ({ page }) => {
      await scan(page, `?p=${P}`)
      await page.getByTestId('setup-browser').click()
      await expect(title(page)).toHaveText('Set up Mallow')
      await expect(join(page)).toContainText('Join Muon-mallow-8a7f')
      await shot(page, '5-wifi-name')
      await page.getByRole('button', { name: "It's already on your network: go on" }).click()
      await expect(page).toHaveURL(`${WEB}/printers/new/8a7f?p=${MALLOW_ID}`)
      await expect(page.getByTestId('setup-own-wifi')).toContainText('Muon-mallow-8a7f')
    })

    for (const [what, query] of [['no code', ''], ['a bad code', '?p=printer&id=%3Cb%3E85ca'], ['a foreign code', '?p=https%3A%2F%2Fexample.com&next=%2F']]) {
      test(`${what}: works all the same, and a printer found is named on its own button only`, async ({ page }) => {
        await scan(page, query)
        await expect(app(page)).toHaveAttribute('href', 'muon3d:///?add=1')
        await page.getByTestId('setup-browser').click()
        await expect(page.getByTestId('setup-network')).toHaveText('Mallow · 8A7F is on your network: go on')
        await expect(title(page)).toHaveText('Set up your M1')
        await expect(join(page)).toContainText('Join the network that starts with Muon-')
        await expect(join(page)).not.toContainText(/mallow|8a7f/i)
        await expect(page.getByRole('alert')).toHaveCount(0)
        if (!query) await shot(page, '6-found-without-code')
      })
    }
  })
})

test.describe('on a browser with Bluetooth', () => {
  /** Android's Chrome in the phone run, a computer's in the other. */
  const nearby = async (page: Page) => {
    await controlOnTheWeb(page)
    const printer = await newPrinterOverBluetooth(page)
    await page.route(`${WEB}/config.json`, async route => {
      const config = await (await route.fetch({ url: `http://localhost:${VITE_PORT}/config.json` })).json()
      await route.fulfill({ json: { ...config, hosted: true, blacklist: ['control.muon3d.com', 'localhost', '127.0.0.1'], endpoints: [] } })
    })
    return printer
  }

  test('straight into the Bluetooth set-up of the printer in the code', async ({ page }) => {
    const printer = await nearby(page)
    await scan(page, `?p=${P}`)
    await expect(app(page)).toHaveText('Open in the app')
    await shot(page, '1-first')
    await page.getByTestId('setup-browser').click()
    const sheet = page.getByTestId('ble-setup')
    await expect(sheet.getByTestId('ble-sas')).toBeVisible()
    expect((await sheet.getByTestId('ble-sas').getAttribute('aria-label'))!.replace(/^Characters: /, '').replace(/zero/g, '0').replace(/\s/g, '')).toBe(printer.onScreen)
    // One chooser, for this printer alone: its id is in the filter.
    const asked = await page.evaluate(() => (window as never as { __bluetoothAsks: Array<{ filters: Array<{ manufacturerData?: Array<{ dataPrefix?: ArrayLike<number> }> }> }> }).__bluetoothAsks
      .map(ask => ask.filters.map(filter => [...(filter.manufacturerData?.[0].dataPrefix ?? [])].map(byte => byte.toString(16).padStart(2, '0')).join(''))))
    expect(asked).toHaveLength(1)
    expect(asked[0].join()).toContain(P)
    await shot(page, '2-characters')
    await sheet.getByTestId('ble-sas-match').click()
    await expect(sheet.getByRole('progressbar', { name: 'Wi-Fi' })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`^${WEB}/setup\\?`))
    await quiet(page)
    await shot(page, '3-steps')
  })

  test('its screen is dark: the printer\'s own Wi-Fi by its four characters', async ({ page }) => {
    await nearby(page)
    await scan(page, `?p=${P}`)
    await page.getByTestId('setup-browser').click()
    await page.getByTestId('ble-sas-dark').click()
    await page.getByTestId('ble-sas-stays').click()
    await expect(join(page).last()).toContainText('join the Wi-Fi network that starts with Muon- and ends with 8a7f')
    await expect(join(page).last()).not.toContainText(/mallow/i)
    await shot(page, '4-dark-screen')
  })

  test('another printer than the one in the code is not set up', async ({ page }) => {
    const printer = await nearby(page)
    await scan(page, `?p=${'ab'.repeat(8)}`)
    await page.getByTestId('setup-browser').click()
    await expect(page.getByRole('alert')).toHaveText("That's a different printer. Check the name on the screen.")
    await expect(page.getByTestId('ble-setup')).toHaveCount(0)
    await expect(join(page)).not.toContainText(/8a7f|mallow/i)
    expect(printer.posts).toEqual([])
    await shot(page, '5-different')
  })

  test('nothing chosen: says so, offers it again, and has the Wi-Fi below', async ({ page }) => {
    await nearby(page)
    await page.addInitScript(() => {
      const radio = (navigator as never as { bluetooth: { requestDevice: () => Promise<never> } }).bluetooth
      radio.requestDevice = async () => { throw new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError') }
    })
    await scan(page, `?p=${P}&id=8a7f`)
    await page.getByTestId('setup-browser').click()
    await expect(page.getByRole('alert')).toContainText('Allow Bluetooth and choose your printer.')
    await expect(page.getByTestId('setup-retry')).toBeVisible()
    await expect(join(page)).toContainText('ends with 8a7f')
    await shot(page, '6-not-chosen')
  })
})
