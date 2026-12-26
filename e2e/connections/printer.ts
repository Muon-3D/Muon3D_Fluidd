/**
 * The stand-in printer of the connections suite: the mock printer (e2e/mock/moonraker.py) behind a secure name, on the
 * hosted page, and able to do what a real one does to a browser. Change `is` at any moment:
 * - 'there': it answers, over https and wss;
 * - 'no name': the browser cannot resolve the name (some routers drop such answers);
 * - 'silent': the address never answers (another network behind the same internet connection, or asleep);
 * - 'off': it refuses the connection (restarting); open sockets are closed, as when it goes down;
 * - 'someone else': another printer answers at this address.
 * Nothing here answers for Control: the page's own code chooses the way.
 */
import type { Page, WebSocketRoute } from '@playwright/test'
import NodeSocket from 'ws'
import { CONSOLE } from '../fakes/console'
import { idle } from '../fakes/lna'
import { MOCK_PORT, VITE_PORT } from '../ports'

export const HOSTED = 'https://control.e2e.test'
export const PRINTER = {
  id: '3fa9c0de'.repeat(8),
  name: 'Boxwood 367a',
  slug: 'boxwood-367a',
  secure: 'abcdefghijklmnopqrst.muonlan.net',
  address: '192.168.1.20'
}

export type Is = 'there' | 'no name' | 'silent' | 'off' | 'someone else'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** Control as served to everybody, not from a printer: its own config, and no printer of its own. */
export async function hostedControl (page: Page) {
  await page.route(`${HOSTED}/**`, async route => {
    const url = new URL(route.request().url())
    try {
      const response = await route.fetch({ url: `http://localhost:${VITE_PORT}${url.pathname}${url.search}`, maxRetries: 3 })
      // KAN-13772, being tried: Firefox drew nothing from a document handed on with all of its headers. Status, type and
      // body only, and the log says what was handed on.
      if (url.pathname === '/') console.log(`ENGINE handed on: ${response.status()} ${JSON.stringify(response.headers())} ${(await response.body()).length} B`)
      if (url.pathname !== '/config.json') return await route.fulfill({ status: response.status(), contentType: response.headers()['content-type'], body: await response.body() })
      const config = await response.json()
      config.blacklist = [...(config.blacklist ?? []), url.hostname, 'localhost', '127.0.0.1']
      config.endpoints = []
      await route.fulfill({ response, json: config })
    } catch {
      await route.abort().catch(() => {})
    }
  })
}

/** The service's list of the printers that left from this internet connection. */
export async function listed (page: Page, over: Record<string, unknown> = {}) {
  const row = { printer_id: PRINTER.id, name: PRINTER.name, model: 'M1', linked: false, local_addrs: [PRINTER.address], secure_name: PRINTER.secure, ...over }
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { ...CORS, 'access-control-allow-headers': 'authorization, content-type, idempotency-key' },
    body: JSON.stringify({ printers: [row] })
  }))
}

export async function standInPrinter (page: Page) {
  const sockets = new Set<WebSocketRoute>()
  const printer = {
    is: 'there' as Is,
    /** Everything the page asked of the secure name, in order. */
    asked: [] as string[],
    /** The same with each socket's opening, to hold the order. */
    events: [] as string[],
    sockets: 0,
    async goOff () {
      printer.is = 'off'
      for (const socket of [...sockets]) await socket.close().catch(() => {})
      sockets.clear()
    }
  }
  const identity = () => printer.is === 'someone else'
    ? { name: 'Sloe 8f21', display: 'Sloe 8f21', endpoint_id: '8f21abcd'.repeat(8) }
    : { name: PRINTER.name, display: PRINTER.name, endpoint_id: PRINTER.id }

  await page.route(new RegExp(`^https://${PRINTER.secure.replace(/\./g, '\\.')}/`), async route => {
    const request = route.request()
    const url = new URL(request.url())
    printer.asked.push(url.pathname)
    printer.events.push(url.pathname)
    if (printer.is === 'no name') return route.abort('namenotresolved')
    if (printer.is === 'off') return route.abort('connectionrefused')
    // Left unanswered: the page's own limit has to end it. drainRoutes (fixtures.ts) lets it go after the test.
    if (printer.is === 'silent') return
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (url.pathname === '/server/muon/identity') return route.fulfill({ json: identity(), headers: CORS })
    try {
      const response = await route.fetch({ url: `http://localhost:${MOCK_PORT}${url.pathname}${url.search}` })
      const headers: Record<string, string> = { ...response.headers(), ...CORS }
      if (!/\/printer\/objects\//.test(url.pathname)) return await route.fulfill({ response, headers })
      delete headers['content-length']
      await route.fulfill({ response, headers, body: idle(await response.text()) })
    } catch {
      await route.abort().catch(() => {})
    }
  })

  await page.routeWebSocket(new RegExp(`^wss://${PRINTER.secure.replace(/\./g, '\\.')}/websocket`), ws => {
    if (printer.is === 'silent') return
    if (printer.is === 'no name' || printer.is === 'off') { ws.close().catch(() => {}); return }
    printer.sockets++
    printer.events.push('socket')
    sockets.add(ws)
    const server = new NodeSocket(`ws://localhost:${MOCK_PORT}/websocket`)
    const waiting: Array<string | Buffer> = []
    server.on('open', () => { for (const m of waiting.splice(0)) server.send(m) })
    server.on('message', (data, binary) => ws.send(binary ? (data as Buffer) : idle(data.toString())))
    server.on('close', () => { ws.close().catch(() => {}) })
    server.on('error', () => { ws.close().catch(() => {}) })
    ws.onMessage(message => {
      const msg = JSON.parse(String(message)) as { id: number, method: string }
      if (msg.method === 'server.muon.identity') return ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: identity() }))
      if (server.readyState === NodeSocket.OPEN) server.send(message); else waiting.push(message)
    })
    ws.onClose(() => { sockets.delete(ws); server.close() })
  })

  return printer
}
