/**
 * KAN-13215: a printer saved here that was installed afresh has a new identity at its old address. Its page works as
 * before, a stop goes out at once, and what is said of it is true: never "Stopped", but that the identity is new. Another
 * printer that is known here is a different matter: its connection is closed, with a sentence that names it.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'
import { headerStop, pressStop } from './stop-press'

test.use({ serviceWorkers: 'block' })

const HERE = `http://localhost:${MOCK_PORT}`
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
/** The identity the mock printer gives. */
const NEW_ID = 'mockendpointboxwood367a'
const OLD_ID = 'e5'.repeat(32)

/** Boxwood saved under its old identity, at the address where the mock answers with the new one. */
async function saved (page: Page, others: Array<Record<string, unknown>> = [], identity = () => NEW_ID) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  const posts: string[] = []
  await page.route(`${HERE}/server/muon/identity`, route => route.fulfill({ json: { result: { endpoint_id: identity(), name: 'Wellie', display: 'Wellie' } }, headers: CORS }))
  await page.route(`${HERE}/printer/emergency_stop`, route => {
    if (route.request().method() === 'POST') posts.push(route.request().url())
    return route.fulfill({ json: { result: 'ok' }, headers: CORS })
  })
  await page.addInitScript(([url, id, others]) => {
    localStorage.setItem('appInstances', JSON.stringify([
      { name: 'Boxwood', apiUrl: url, socketUrl: `${(url as string).replace('http', 'ws')}/websocket`, active: true, endpointId: id }, ...(others as unknown[])
    ]))
  }, [HERE, OLD_ID, others] as const)
  await page.goto('/wifi')
  await ready(page)
  return { printer, stops: () => posts.length + printer.called('printer.emergency_stop').length }
}

const connected = (page: Page) => page.evaluate(() => (document.querySelector('.v-application') as any).__vue__.$store.state.socket.open)

test('installed afresh: the page works, a stop goes out at once, and the words are true', async ({ page }) => {
  const { stops } = await saved(page)
  await page.waitForTimeout(5000)
  expect(await connected(page), 'the page keeps its connection').toBe(true)
  await expect(page.getByTestId('connection-reconnecting')).toHaveCount(0)
  await expect(headerStop(page)).toBeVisible()
  await pressStop(page)
  await expect.poll(stops, { timeout: 1500 }).toBeGreaterThan(0)
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toContainText('has a new identity')
  await expect(notice).toContainText('installed afresh')
  await expect(notice).not.toContainText(/stopped\./i)
  await page.waitForTimeout(5000)
  await expect(notice).toContainText('has a new identity')
  expect(await connected(page), 'and after the stop').toBe(true)
})

test('another printer known here has the address: the connection ends, and the page says which one', async ({ page }) => {
  await saved(page, [{ name: 'Wellie', apiUrl: 'http://192.168.1.77', socketUrl: 'ws://192.168.1.77/websocket', active: false, endpointId: NEW_ID }])
  const bar = page.getByTestId('connection-reconnecting')
  await expect(bar).toContainText('Wellie answered instead of Boxwood')
  await expect(bar).toContainText('Wellie is under All printers.')
  expect(await connected(page)).toBe(false)
  await expect(headerStop(page)).toBeVisible()
})

test('installed afresh while its page is open: the page connects again by itself and works on', async ({ page }) => {
  let id = OLD_ID
  const { printer, stops } = await saved(page, [], () => id)
  await expect.poll(() => connected(page)).toBe(true)
  const opens = printer.socketOpens
  id = NEW_ID
  await printer.dropSocket()
  await expect.poll(() => printer.socketOpens, { timeout: 20_000 }).toBeGreaterThan(opens)
  // Who is there has been asked by then, and does not end it.
  await page.waitForTimeout(3000)
  expect(await connected(page)).toBe(true)
  await expect(page.getByTestId('connection-reconnecting')).toHaveCount(0)
  await pressStop(page)
  await expect.poll(stops, { timeout: 1500 }).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText('has a new identity')
})
