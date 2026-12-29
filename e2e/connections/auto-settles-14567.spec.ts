/**
 * KAN-14567: HTTP keeps answering. Every local socket lives just over one Auto look.
 * Observe two separate attempts and the whole lifetime of the original cloud connection.
 */
import type { Page } from '@playwright/test'
import { test, expect, goToAllPrinters, ready } from '../fixtures'
import { reachOnLan, routeCounts, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT } from '../ports'

test.use({ signedIn: true, serviceWorkers: 'block' })

const where = (page: Page) => page.evaluate(async () => {
  const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
  return m.where()
})

test('KAN-14567: repeated local drops never end a working cloud session in Auto', async ({ page, account }) => {
  await useAllRoutes(page, account)
  const local: number[] = []
  let drops = 0
  let watching = false
  await page.routeWebSocket(new RegExp(`:${MOCK_PORT}/websocket(?!.*e2e_route=)`), socket => {
    const server = socket.connectToServer()
    if (!watching) return
    // Pass the real mock's answer through. Leave the HTTP identity and every discovery answer intact.
    let heard = false
    server.onMessage(message => {
      socket.send(message)
      // The mock also pushes unsolicited status. Start the fault clock on the server.info answer.
      if (heard || typeof JSON.parse(String(message)).result?.klippy_state !== 'string') return
      heard = true
      local.push(Date.now())
      setTimeout(() => {
        drops++
        socket.close().catch(() => {})
        server.close().catch(() => {})
      }, 1100)
    })
  })

  await page.goto('/')
  await ready(page)
  await goToAllPrinters(page)
  await expect(page.getByText('Connecting...')).toHaveCount(0)
  await page.getByTestId('view-grid').click()
  await page.getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true }).first().click()
  const active = { mode: 'auto', socketOpen: true, activeCloud: ROUTE_PRINTER.id, carrying: false }
  await expect.poll(() => where(page)).toMatchObject(active)
  const cloud = async () => (await routeCounts(page)).sessionEvents.filter(e => e.route === 'cloud')
  const before = await cloud()
  expect(before.at(-1)?.event).toBe('socket-open')

  watching = true
  await reachOnLan(page)
  await expect.poll(() => drops, { timeout: 45_000 }).toBeGreaterThanOrEqual(2)
  expect(local).toHaveLength(2)
  expect(local[1] - local[0]).toBeGreaterThanOrEqual(27_000)
  expect(await where(page)).toMatchObject(active)
  // Includes even a close and a replacement between looks.
  expect(await cloud()).toEqual(before)
  test.info().annotations.push({ type: 'LAN retry gap', description: `${local[1] - local[0]} ms` })
})

test('KAN-14567: another open releases a pending LAN proof in the same turn', async ({ page, account }) => {
  await useAllRoutes(page, account)
  let watching = false
  let asked = false
  let closed = false
  await page.routeWebSocket(new RegExp(`:${MOCK_PORT}/websocket(?!.*e2e_route=)`), socket => {
    if (!watching) { socket.connectToServer(); return }
    socket.onMessage(data => {
      if (JSON.parse(String(data)).method === 'server.info') asked = true
    })
    socket.onClose(() => { closed = true })
  })
  await page.goto('/')
  await ready(page)
  await goToAllPrinters(page)
  await expect(page.getByText('Connecting...')).toHaveCount(0)
  await page.getByTestId('view-grid').click()
  await page.getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true }).first().click()
  const active = { mode: 'auto', socketOpen: true, activeCloud: ROUTE_PRINTER.id, carrying: false }
  await expect.poll(() => where(page)).toMatchObject(active)
  const cloud = async () => (await routeCounts(page)).sessionEvents.filter(e => e.route === 'cloud')
  const before = await cloud()
  watching = true
  await reachOnLan(page)
  await expect.poll(() => asked).toBe(true)
  const at = Date.now()
  const state = await page.evaluate(async () => {
    const choice = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'route-choice.ts'].join('/'))
    const pages = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'generation.ts'].join('/'))
    const pending = choice.openInFlight()
    pages.noteOpenStarted(true)
    return [pending, choice.openInFlight()]
  })
  expect(state).toEqual([true, false])
  await expect.poll(() => closed).toBe(true)
  test.info().annotations.push({ type: 'Observed cancellation including browser round trip', description: `${Date.now() - at} ms` })
  expect(await where(page)).toMatchObject(active)
  expect(await cloud()).toEqual(before)
})
