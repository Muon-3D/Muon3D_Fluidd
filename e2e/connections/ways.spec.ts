/**
 * One test for each way of connecting, with its time limit (budgets.ts) and the two rules that hold for all of them:
 * nothing unencrypted without a yes, and nothing to a printer that did not say it is the one asked for.
 * The page's own code runs; only the printer and the service are stand-ins (printer.ts, ../fakes).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { lna, lanAsks } from '../fakes/lna'
import { OPEN_PRINTER, setPairingGate, useNearbyPrinters } from '../fakes/blePair'
import { useAllRoutes } from '../fakes/routes'
import { addressMode } from '../control/address-fallback'
import { PRESETS, usePrinter } from '../control/printer'
import { BUDGET_MS } from './budgets'
import { HOSTED, PRINTER, hostedControl, listed, standInPrinter } from './printer'

test.use({ serviceWorkers: 'block' })

const temperature = (page: Page) => page.getByText(/\d+\.\d\s*°/).first()
// The card of a printer found on this network: the whole of it is the way in.
const tile = (page: Page) => page.getByRole('link', { name: `Open ${PRINTER.name}`, exact: true })

/** From `start` to what `shows` waits for, held to the limit. The number goes to the log of every run. */
async function within (limit: number, shows: () => Promise<unknown>) {
  const start = Date.now()
  await shows()
  const ms = Date.now() - start
  console.log(`budget ${test.info().project.name} "${test.info().title}": ${ms} ms of ${limit}`)
  expect(ms, `took ${ms} ms; the limit is ${limit} ms (e2e/connections/budgets.ts)`).toBeLessThan(limit)
}

async function live (page: Page, limit: number) {
  await expect(temperature(page)).toBeVisible({ timeout: limit + 5_000 })
}

/** Never one request or socket to the printer's plain address. */
async function nothingUnencrypted (page: Page) {
  expect((await lanAsks(page)).map(a => a.url).filter(url => /^(http|ws):/.test(url))).toEqual([])
}

async function printersPage (page: Page) {
  const printer = await standInPrinter(page)
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await lna(page, await addressMode(page), PRINTER.address)
  await listed(page)
  await hostedControl(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)
  await expect(tile(page)).toBeVisible({ timeout: 30_000 })
  return printer
}

test.describe('secure name', () => {
  test.use({ signedIn: false })

  test('from the list to live readings, with nothing unencrypted', async ({ page }) => {
    await printersPage(page)
    await within(BUDGET_MS.secureNameFromList, async () => {
      await tile(page).click()
      await live(page, BUDGET_MS.secureNameFromList)
    })
    await nothingUnencrypted(page)
  })

  test('a reload of the printer page comes back by the secure name', async ({ page }) => {
    await printersPage(page)
    await tile(page).click()
    await live(page, 30_000)
    await within(BUDGET_MS.secureNameReload, async () => {
      await page.reload()
      await live(page, BUDGET_MS.secureNameReload)
    })
    await nothingUnencrypted(page)
  })

  test('the printer restarts: the same page is live again by itself', async ({ page }) => {
    const printer = await printersPage(page)
    await tile(page).click()
    await live(page, 30_000)
    const before = printer.sockets
    await printer.goOff()
    await page.waitForTimeout(3_000)
    printer.is = 'there'
    await within(BUDGET_MS.backAfterRestart, () =>
      expect.poll(() => printer.sockets, { timeout: BUDGET_MS.backAfterRestart + 5_000 }).toBeGreaterThan(before))
    await live(page, 15_000)
    await nothingUnencrypted(page)
  })

  // KAN-9809: a person pressed one printer and another one opened. An address is not an identity.
  test('KAN-9809: a printer page asks who is there before it opens a connection to it', async ({ page }) => {
    const printer = await standInPrinter(page)
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await lna(page, await addressMode(page), PRINTER.address)
    await listed(page)
    await hostedControl(page)
    await page.goto(`${HOSTED}/${PRINTER.slug}`)
    await live(page, 30_000)
    expect(printer.events.indexOf('/server/muon/identity')).toBeGreaterThanOrEqual(0)
    expect(printer.events.indexOf('socket')).toBeGreaterThan(printer.events.indexOf('/server/muon/identity'))
  })

  test('another printer answers at the name: it is never opened as this one', async ({ page }) => {
    const printer = await printersPage(page)
    printer.is = 'someone else'
    await tile(page).click()
    await expect.poll(() => printer.asked, { timeout: 15_000 }).toContain('/server/muon/identity')
    await page.waitForTimeout(3_000)
    expect(printer.sockets).toBe(0)
    await expect(temperature(page)).toHaveCount(0)
    // The page may ask at the plain address who is there (rule 2); it opens no socket and asks nothing else.
    expect((await lanAsks(page)).map(a => a.url).filter(url => /^(http|ws):/.test(url) && !url.endsWith('/server/muon/identity'))).toEqual([])
  })

  for (const is of ['no name', 'silent'] as const) {
    test(`${is === 'silent' ? 'the address never answers' : 'the name does not resolve'}: the page says so in time, and sends nothing unencrypted by itself`, async ({ page }) => {
      const printer = await standInPrinter(page)
      printer.is = is
      await lna(page, await addressMode(page), PRINTER.address)
      await listed(page)
      await hostedControl(page)
      await within(BUDGET_MS.nothingAnswers, async () => {
        await page.goto(`${HOSTED}/${PRINTER.slug}`)
        await expect(page.getByRole('button', { name: /Try again|Connect without encryption|Connect anyway/ }).first())
          .toBeVisible({ timeout: BUDGET_MS.nothingAnswers + 5_000 })
      })
      expect((await lanAsks(page)).filter(a => a.url.startsWith('ws:'))).toEqual([])
    })
  }
})

test.describe('through the account', () => {
  test.use({ signedIn: true })

  test('from the printer menu to live readings', async ({ page, account }) => {
    await useAllRoutes(page, account)
    await page.goto('/', { waitUntil: 'commit' })
    await ready(page)
    await goToAllPrinters(page)
    await page.getByTestId('view-list').click()
    await page.getByRole('button', { name: `Options for ${PRINTER.name}`, exact: true }).click()
    await within(BUDGET_MS.cloudFromList, async () => {
      await page.locator('.v-list-item').getByText('Connect over the cloud', { exact: true }).click()
      await expect.poll(() => page.evaluate(async () => {
        const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
        return m.where()
      }), { timeout: BUDGET_MS.cloudFromList + 5_000 }).toMatchObject({ socketOpen: true, mode: 'cloud' })
    })
  })
})

test.describe('Bluetooth, signed out', () => {
  test.use({ signedIn: false })

  test('a printer connected before opens again with no chooser', async ({ page }) => {
    await useNearbyPrinters(page, OPEN_PRINTER, { advertise: true })
    await page.goto('/')
    await ready(page)
    await page.getByRole('button', { name: 'Look nearby' }).click()
    await setPairingGate(page, true)
    await page.getByRole('button', { name: 'Pair over Bluetooth', exact: true }).click()
    await expect(page).toHaveURL(/\/alder-6601(\/|$)/, { timeout: 30_000 })
    const asked = await page.evaluate(() => (window as any).__bluetoothAsks.length)
    await goToAllPrinters(page)
    const found = page.getByTestId('found-list').getByTestId(/^found-/).filter({ hasText: 'Alder' })
    await expect(found).toContainText(/Connected\W+Bluetooth/, { timeout: 30_000 })
    await within(BUDGET_MS.bluetoothAgain, async () => {
      await found.getByRole('button', { name: 'Connect over Bluetooth' }).click()
      await expect(page).toHaveURL(/\/alder-6601(\/|$)/, { timeout: BUDGET_MS.bluetoothAgain + 5_000 })
      await expect(page.getByTestId('printer-opening')).toHaveCount(0, { timeout: BUDGET_MS.bluetoothAgain + 5_000 })
    })
    expect(await page.evaluate(() => (window as any).__bluetoothAsks.length)).toBe(asked)
  })
})

test.describe('unencrypted, only after a yes', () => {
  test.use({ signedIn: true })

  test('the question comes in time, nothing is sent before the press, and the press connects', async ({ page, account, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium has a plain address from https')
    await useAllRoutes(page, account)
    account.printers = []
    const printer = await standInPrinter(page)
    printer.is = 'no name'
    const identity = { name: PRINTER.name, display: PRINTER.name, endpoint_id: PRINTER.id, derived_name: 'boxwood', suffix: '367a' }
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await lna(page, 'granted', PRINTER.address, identity)
    await page.route(/^http:\/\/localhost:\d+\/server\/muon\/identity$/, route => route.fulfill({ json: identity, headers: { 'access-control-allow-origin': '*' } }))
    await listed(page)
    await hostedControl(page)
    await page.addInitScript(([id, name, host]) => {
      if (location.hostname !== 'control.e2e.test' || sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('appInstances', JSON.stringify([{ name, apiUrl: `https://${host}`, socketUrl: `wss://${host}/websocket`, active: true, endpointId: id }]))
    }, [PRINTER.id, PRINTER.name, PRINTER.secure])
    const yes = page.getByRole('button', { name: /Connect without encryption|Connect anyway/ })
    await within(BUDGET_MS.askBeforeUnencrypted, async () => {
      await page.goto(`${HOSTED}/${PRINTER.slug}`)
      await expect(yes).toBeVisible({ timeout: BUDGET_MS.askBeforeUnencrypted + 5_000 })
    })
    // Who is there may be asked at the plain address before the yes (rule 2): nothing else, and no socket.
    expect((await lanAsks(page)).map(a => a.url).filter(url => /^(http|ws):/.test(url) && !url.endsWith('/server/muon/identity'))).toEqual([])
    await within(BUDGET_MS.unencryptedAfterYes, async () => {
      await yes.click()
      await live(page, BUDGET_MS.unencryptedAfterYes)
    })
  })
})

test.describe('the printer’s own page', () => {
  test.use({ signedIn: false, printerHosted: true })

  test('opens to live readings', async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await within(BUDGET_MS.printersOwnPage, async () => {
      await page.goto(`/${PRINTER.slug}`)
      await live(page, BUDGET_MS.printersOwnPage)
    })
  })
})
