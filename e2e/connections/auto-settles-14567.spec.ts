/**
 * KAN-14567: HTTP keeps answering. Every local socket lives just over one Auto look.
 * Observe two separate attempts and the whole lifetime of the original cloud connection.
 */
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { Duplex } from 'node:stream'
import NodeSocket, { WebSocketServer } from 'ws'
import { headerStop } from '../control/stop-press'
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

// Leave the first HTTP Upgrade unanswered on a real socket. Playwright's
// routeWebSocket would complete the browser handshake before we could hold it.
test('KAN-14567: the stop closes a half-open LAN trial and reaches the same host on its own socket', async ({ page, account }) => {
  await useAllRoutes(page, account)
  const identity = { endpoint_id: ROUTE_PRINTER.id }
  const server = createServer((req, res) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
    if (req.method === 'OPTIONS') return res.writeHead(204, headers).end()
    // Only the second socket can confirm delivery.
    if (req.url !== '/server/muon/identity') return res.writeHead(503, headers).end()
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify({ result: identity }))
  })
  const sockets = new WebSocketServer({ noServer: true })
  let trial: Duplex | undefined
  const upgrades: number[] = []
  let received = 0
  let disconnected = false
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/websocket') return socket.destroy()
    upgrades.push(Date.now())
    if (!trial) {
      trial = socket
      socket.on('error', () => socket.destroy())
      socket.on('end', () => socket.end())
      socket.on('close', () => { disconnected = true })
      socket.resume()
      return
    }
    sockets.handleUpgrade(req, socket, head, (client: NodeSocket) => {
      client.on('message', (data: Buffer) => {
        const { method, id } = JSON.parse(String(data))
        if (method === 'printer.emergency_stop') received = Date.now()
        client.send(JSON.stringify({ jsonrpc: '2.0', id, result: method === 'server.muon.identity' ? identity : 'ok' }))
      })
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing mock port')
    const host = `127.0.0.1:${address.port}`
    // The fake relay stays connected but withholds answers during the measurement.
    await page.route(`http://localhost:${MOCK_PORT}/printer/emergency_stop*`, route => route.abort())
    await page.goto('/')
    await ready(page)
    await goToAllPrinters(page)
    await expect(page.getByText('Connecting...')).toHaveCount(0)
    await page.getByTestId('view-grid').click()
    await page.getByRole('link', { name: `Open ${ROUTE_PRINTER.name}`, exact: true }).first().click()
    await expect.poll(() => where(page)).toMatchObject({ mode: 'auto', socketOpen: true, activeCloud: ROUTE_PRINTER.id })
    await expect(headerStop(page)).toBeVisible()
    await page.evaluate(async ({ host, id, name }) => {
      const discovery = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
      const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
      discovery.abortSweep()
      const instance = discovery.instanceForHost(host, name, id)
      const events: Array<{ what: string, at: number }> = []
      const mark = (what: string) => events.push({ what, at: Date.now() })
      const fake = (window as any).__e2eRoute
      fake.lanEvents = events
      window.addEventListener('pointerdown', () => mark('press'), { capture: true, once: true })
      window.WebSocket = class extends WebSocket {
        constructor (...args: ConstructorParameters<typeof WebSocket>) {
          super(...args)
          if (this.url === instance.socketUrl) mark('dial')
        }

        close (...args: Parameters<WebSocket['close']>) {
          if (this.url === instance.socketUrl && this.readyState === 0) mark('cancel handshake')
          super.close(...args)
        }
      }
      store.commit('config/setSaveInstance', instance)
      discovery.discoveryState.found = [{ host, aliases: [host], apiUrl: instance.apiUrl, name, endpointId: id, link: { phase: 'unlinked' } }]
      discovery.discoveryState.finishedAt = Date.now()
    }, { host, ...ROUTE_PRINTER })
    await expect.poll(() => upgrades.length, { intervals: [25] }).toBe(1)
    await page.evaluate(() => {
      for (const printer of (window as any).__e2eRoute.live) {
        for (const socket of printer.sockets) socket.ws.onmessage = null
      }
    })
    expect(disconnected).toBe(false)
    await headerStop(page).click()
    const events: Array<{ what: string, at: number }> = await page.evaluate(() => (window as any).__e2eRoute.lanEvents)
    expect(events.slice(0, 4).map(e => e.what)).toEqual(['dial', 'press', 'cancel handshake', 'dial'])
    const press = events[1].at
    try {
      await expect.poll(() => received, { intervals: [20] }).toBeGreaterThan(0)
      expect(upgrades).toHaveLength(2)
      await expect.poll(() => disconnected).toBe(true)
      expect(received - press).toBeLessThan(2000)
    } finally {
      const delta = (at: number) => at ? `${at - press} ms` : 'not observed'
      test.info().annotations.push({ type: 'From stop press', description: `dial ${delta(events[3].at)}, upgrade ${delta(upgrades[1])}, printer receipt ${delta(received)}` })
    }
  } finally {
    trial?.destroy()
    for (const client of sockets.clients ?? []) client.terminate()
    sockets.close()
    server.close()
    server.closeAllConnections()
  }
})
