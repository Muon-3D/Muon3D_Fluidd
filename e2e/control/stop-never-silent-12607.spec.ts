/**
 * KAN-12607: an emergency stop is never lost in silence. The connection drops while "Stop the printer now?" is open, and
 * the person presses "Stop now": the stop still arrives, over plain HTTP, or Control says loudly that it did not.
 */
import type { Page, Route } from '@playwright/test'
import { test, expect } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS, type PrinterHandle } from './printer'

test.use({ serviceWorkers: 'block' })

const STOP_URL = new RegExp(`:${MOCK_PORT}/printer/emergency_stop$`)
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** Answers the printer's HTTP stop with `answer`, and counts the ones that came. */
async function httpStop (page: Page, answer: (route: Route) => Promise<void>) {
  const seen: Array<Record<string, string>> = []
  await page.route(STOP_URL, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    seen.push(route.request().headers())
    await answer(route)
  })
  return seen
}

const taken = (route: Route) => route.fulfill({ json: { result: 'ok' }, headers: CORS })

async function openAsking (page: Page, open: (path: string) => Promise<void>): Promise<PrinterHandle> {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  await open('/')
  await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    store.state.config.uiSettings.general.confirmOnEstop = true
  })
  return printer
}

const stopButton = (page: Page) => page.locator('[data-tid="estop"]:visible').first()
const stopNow = (page: Page) => page.getByRole('button', { name: 'Stop now' })
const notice = (page: Page) => page.getByTestId('stop-notice')

test('the socket is cut with the dialog open: Stop now still stops the printer, over HTTP', async ({ page, open }) => {
  const printer = await openAsking(page, open)
  const stops = await httpStop(page, taken)
  await stopButton(page).click()
  await expect(stopNow(page)).toBeVisible()
  await printer.offline()
  await expect(page.getByTestId('connection-reconnecting')).toBeVisible()

  await stopNow(page).click()
  await expect.poll(() => stops.length, { timeout: 4000 }).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('Stopped')
  expect(printer.called('printer.emergency_stop')).toHaveLength(0)
  // The mock's address is plain http and never got a sign-in: it gets none now.
  for (const headers of stops) expect(headers.authorization).toBeUndefined()
})

test('nothing is reachable: Control says the stop did not reach the printer, and Try again works', async ({ page, open }) => {
  const printer = await openAsking(page, open)
  let reachable = false
  const stops = await httpStop(page, route => reachable ? taken(route) : route.abort('connectionrefused'))
  await stopButton(page).click()
  await expect(stopNow(page)).toBeVisible()
  await printer.offline()
  await expect(page.getByTestId('connection-reconnecting')).toBeVisible()

  await stopNow(page).click()
  await expect(notice(page)).toContainText('did NOT reach', { timeout: 4000 })
  await expect(notice(page)).toHaveAttribute('role', 'alert')
  await expect(notice(page)).toContainText("printer's own screen")
  await expect(notice(page)).toContainText('switch it off')
  // Given up, and said so: it is never sent later, though the printer comes back.
  await expect(notice(page)).toContainText('will not be sent later', { timeout: 10_000 })
  const tried = stops.length
  reachable = true
  printer.online()
  await expect(page.getByTestId('connection-reconnecting')).toHaveCount(0, { timeout: 40_000 })
  await page.waitForTimeout(1500)
  expect(printer.called('printer.emergency_stop')).toHaveLength(0)
  expect(stops).toHaveLength(tried)

  await notice(page).getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => printer.called('printer.emergency_stop').length + stops.length - tried).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('Stopped')
})

test('the button and the key still stop the printer while Control is reconnecting', async ({ page, open, isMobile }) => {
  const printer = await openAsking(page, open)
  await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    store.state.config.uiSettings.general.confirmOnEstop = false
  })
  const stops = await httpStop(page, taken)
  await printer.offline()
  await expect(page.getByTestId('connection-reconnecting')).toBeVisible()
  await expect(stopButton(page)).toBeEnabled()
  await stopButton(page).click()
  await expect.poll(() => stops.length).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('Stopped')
  if (isMobile) return
  const before = stops.length
  await page.keyboard.press('Control+Shift+E')
  await expect.poll(() => stops.length).toBeGreaterThan(before)
})

test('a socket that took the stop and went quiet is not trusted: the stop goes over HTTP too', async ({ page, open }) => {
  const printer = await openAsking(page, open)
  const stops = await httpStop(page, taken)
  printer.state.dropOn['printer.emergency_stop'] = true
  await stopButton(page).click()
  await stopNow(page).click()
  await expect.poll(() => printer.called('printer.emergency_stop').length).toBe(1)
  await expect.poll(() => stops.length).toBeGreaterThan(0)
  await expect(notice(page)).toContainText('Stopped')
})
