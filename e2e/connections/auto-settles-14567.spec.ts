/**
 * KAN-14567: HTTP keeps answering. Every local socket lives just over one Auto look.
 * Observe two attempts on Chromium, none elsewhere, and the lifetime of the original cloud connection.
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

test('KAN-14567: repeated local drops never end a working cloud session in Auto', async ({ page, account, browserName }) => {
  await useAllRoutes(page, account)
  const local: number[] = []
  let drops = 0
  let dials = 0
  let watching = false
  await page.routeWebSocket(new RegExp(`:${MOCK_PORT}/websocket(?!.*e2e_route=)`), socket => {
    const server = socket.connectToServer()
    if (!watching) return
    dials++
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
  if (browserName === 'chromium') {
    await expect.poll(() => drops, { timeout: 45_000 }).toBeGreaterThanOrEqual(2)
    expect(local).toHaveLength(2)
    expect(local[1] - local[0]).toBeGreaterThanOrEqual(27_000)
    test.info().annotations.push({ type: 'LAN retry gap', description: `${local[1] - local[0]} ms` })
  } else {
    // Cover even the second opportunity after an initial failure and backoff.
    await page.waitForTimeout(38_000)
    expect(dials).toBe(0)
    expect(local).toHaveLength(0)
  }
  expect(await where(page)).toMatchObject(active)
  // Includes even a close and a replacement between looks.
  expect(await cloud()).toEqual(before)
})

test('KAN-14567: another open releases a pending LAN proof in the same turn', async ({ page, account, browserName }) => {
  await useAllRoutes(page, account)
  let dials = 0
  let watching = false
  let asked = false
  let closed = false
  await page.routeWebSocket(new RegExp(`:${MOCK_PORT}/websocket(?!.*e2e_route=)`), socket => {
    if (!watching) { socket.connectToServer(); return }
    dials++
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
  if (browserName === 'chromium') {
    await expect.poll(() => asked).toBe(true)
  } else {
    // One look to notice LAN, three seconds to settle, one more look.
    await page.waitForTimeout(5000)
    expect(dials).toBe(0)
  }
  const at = Date.now()
  const state = await page.evaluate(async () => {
    const choice = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'route-choice.ts'].join('/'))
    const pages = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'generation.ts'].join('/'))
    const pending = choice.openInFlight()
    pages.noteOpenStarted(true)
    return [pending, choice.openInFlight()]
  })
  if (browserName === 'chromium') {
    expect(state).toEqual([true, false])
    await expect.poll(() => closed).toBe(true)
    test.info().annotations.push({ type: 'Observed cancellation including browser round trip', description: `${Date.now() - at} ms` })
  } else {
    expect(state).toEqual([false, false])
    expect(dials).toBe(0)
  }
  expect(await where(page)).toMatchObject(active)
  expect(await cloud()).toEqual(before)
})

// Leave the first HTTP Upgrade unanswered on a real socket. Playwright's
// routeWebSocket would complete the browser handshake before we could hold it.
test('KAN-14567: the stop closes a half-open LAN trial and reaches the same host on its own socket', async ({ page, account, browserName }) => {
  await measureDelivery(page, account, browserName === 'chromium' ? 'trial' : 'no trial')
})

test('KAN-14567: the stop reaches the same host while Connect locally awaits HTTP identity', async ({ page, account }) => {
  await measureDelivery(page, account, 'manual')
})

test('KAN-14567: after Connect locally the stop reaches the printer on its own socket', async ({ page, account }) => {
  await measureDelivery(page, account, 'local')
})

async function measureDelivery (page: Page, account: Parameters<typeof useAllRoutes>[1], scenario: 'trial' | 'no trial' | 'manual' | 'local') {
  let holdNextRead = false
  let releaseRead: (() => void) | undefined
  await useAllRoutes(page, account)
  const identity = { endpoint_id: ROUTE_PRINTER.id }
  const server = createServer((req, res) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
    if (req.method === 'OPTIONS') return res.writeHead(204, headers).end()
    // Only the independent socket can confirm delivery.
    if (req.url !== '/server/muon/identity') return res.writeHead(503, headers).end()
    const reply = () => res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify({ result: identity }))
    if (holdNextRead) {
      holdNextRead = false
      releaseRead = reply
    } else reply()
  })
  const sockets = new WebSocketServer({ noServer: true })
  let trial: Duplex | undefined
  const upgrades: number[] = []
  let received = 0
  let disconnected = false
  server.on('upgrade', (req, socket, head) => {
    // Only the page asks for a token. Let that socket carry the normal mock's
    // replies, but never count it or let it confirm the stop.
    if (scenario === 'local' && req.url?.startsWith('/websocket?token=')) {
      const printer = new NodeSocket(`ws://127.0.0.1:${MOCK_PORT}/websocket`)
      printer.on('error', () => socket.destroy())
      socket.on('close', () => printer.terminate())
      printer.once('open', () => sockets.handleUpgrade(req, socket, head, (client: NodeSocket) => {
        printer.on('message', (data: Buffer) => client.send(String(data)))
        client.on('message', (data: Buffer) => {
          const call = JSON.parse(String(data))
          if (call.method === 'server.muon.identity') {
            client.send(JSON.stringify({ jsonrpc: '2.0', id: call.id, result: identity }))
          } else if (call.method !== 'printer.emergency_stop') printer.send(String(data))
        })
      }))
      return
    }
    if (req.url !== '/websocket') return socket.destroy()
    upgrades.push(Date.now())
    if (scenario === 'trial' && !trial) {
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
    if (scenario === 'local') {
      await page.route(`http://${host}/**`, async route => {
        const url = new URL(route.request().url())
        if (url.pathname === '/server/muon/identity' || url.pathname === '/printer/emergency_stop') return route.continue()
        url.port = String(MOCK_PORT)
        await route.fulfill({ response: await route.fetch({ url: url.href }) })
      })
    }
    // The fake relay withholds answers during the measurement.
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
      window.addEventListener('pointerdown', event => {
        if (event.target instanceof Element && event.target.closest('[data-tid="header-stop"]')) mark('press')
      }, { capture: true })
      window.WebSocket = class extends WebSocket {
        constructor (...args: ConstructorParameters<typeof WebSocket>) {
          super(...args)
          if (this.url.split('?')[0] === instance.socketUrl) mark('dial')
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
    if (scenario === 'trial') {
      await expect.poll(() => upgrades.length, { intervals: [25] }).toBe(1)
    } else {
      if (scenario === 'manual' || scenario === 'local') {
        await page.getByTestId('printer-page-menu-button').click()
        const local = page.locator('.v-list-item').getByText('Connect locally', { exact: true })
        await expect(local).toBeVisible()
        holdNextRead = scenario === 'manual'
        await local.click()
        if (scenario === 'local') {
          await expect.poll(() => where(page)).toMatchObject({ mode: 'lan', apiUrl: `http://${host}`, socketOpen: true, activeCloud: null })
        } else {
          await expect.poll(() => !!releaseRead, { intervals: [25] }).toBe(true)
          expect(await where(page)).toMatchObject({ mode: 'lan', socketOpen: true, activeCloud: ROUTE_PRINTER.id })
        }
      } else {
        await page.waitForTimeout(5000)
        expect(await where(page)).toMatchObject({ mode: 'auto', socketOpen: true, activeCloud: ROUTE_PRINTER.id })
      }
      const before = await page.evaluate(() => (window as any).__e2eRoute.lanEvents.map((e: { what: string }) => e.what))
      expect(before).toEqual(scenario === 'local' ? ['dial'] : [])
      expect(upgrades).toHaveLength(0)
    }
    await page.evaluate(() => {
      for (const printer of (window as any).__e2eRoute.live) {
        for (const socket of printer.sockets) socket.ws.onmessage = null
      }
    })
    expect(disconnected).toBe(false)
    await headerStop(page).click()
    const events: Array<{ what: string, at: number }> = await page.evaluate(() => (window as any).__e2eRoute.lanEvents)
    if (scenario === 'trial') {
      expect(events.slice(0, 4).map(e => e.what)).toEqual(['dial', 'press', 'cancel handshake', 'dial'])
    } else if (scenario === 'local') {
      expect(events.map(e => e.what)).toEqual(['dial', 'press', 'dial'])
    } else {
      expect(events.map(e => e.what)).toEqual(['press', 'dial'])
    }
    const press = events.find(e => e.what === 'press')!.at
    try {
      await expect.poll(() => received, { intervals: [20] }).toBeGreaterThan(0)
      if (scenario === 'trial') {
        expect(upgrades).toHaveLength(2)
        await expect.poll(() => disconnected).toBe(true)
      } else {
        expect(upgrades).toHaveLength(1)
      }
      expect(received - press).toBeLessThan(2000)
    } finally {
      const delta = (at: number) => at ? `${at - press} ms` : 'not observed'
      const dial = events.at(-1)!.at
      const upgrade = upgrades[scenario === 'trial' ? 1 : 0]
      test.info().annotations.push({ type: 'From stop press', description: `dial ${delta(dial)}, upgrade ${delta(upgrade)}, printer receipt ${delta(received)}` })
    }
  } finally {
    releaseRead?.()
    trial?.destroy()
    for (const client of sockets.clients ?? []) client.terminate()
    sockets.close()
    server.close()
    server.closeAllConnections()
  }
}
