/**
 * A brand-new printer for the browser tests, with the rules of the printer's own software
 * (src/services/muon-setup/__tests__/new-printer.ts, held to a recording of it).
 *
 * - `servedByNewPrinter`: Control opened at the printer's own address, as on its hotspot. The page, its requests and its
 *   WebSocket are all at that address.
 * - `newPrinterOverBluetooth`: the same printer behind the faked radio (e2e/fakes/blePair.ts), for Control on the web.
 * What a printer lets through once it is set up is answered by the mock printer (e2e/mock/moonraker.py).
 */
import type { Page, WebSocketRoute } from '@playwright/test'
import NodeSocket from 'ws'
import { NewPrinter, SETUP, type Ask, type Via } from '../../src/services/muon-setup/__tests__/new-printer'
import { MALLOW_NEW, useNearbyPrinters } from '../fakes/blePair'
import { fetchHosted } from '../module-cache'
import { MOCK_PORT, VITE_PORT } from '../ports'

export { NewPrinter, SETUP }

/** The printer's own address on its hotspot. */
export const HOTSPOT = 'http://10.42.0.1'
/** Its id, on every way. */
export const MALLOW_ID = MALLOW_NEW.id
/** This browser's own end of a Bluetooth connection. */
const BROWSER_ID = '5e6f7a8b'.repeat(8)

const PRINTER_PATHS = /^\/(server|printer|api|access|machine|webcam)(\/|$)/
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** The path and verb a JSON-RPC method stands for, as far as the rules ask. */
function asRequest (method: string): { method: string, path: string } {
  const known: Record<string, [string, string]> = {
    'server.info': ['GET', '/server/info'],
    'access.info': ['GET', '/access/info'],
    'access.oneshot_token': ['GET', '/access/oneshot_token'],
    'server.connection.identify': ['POST', '/server/connection/identify'],
    'printer.emergency_stop': ['POST', '/printer/emergency_stop']
  }
  if (known[method]) return { method: known[method][0], path: known[method][1] }
  const verb = /\.(post|delete)_/.exec(method)?.[1]?.toUpperCase()
  const path = `/${method.replace(/\.(get|post|delete)_/, '.').replace(/\./g, '/')}`
  // Klipper's own calls: what they do says whether they only look.
  const acts = /(script|start|cancel|pause|resume|restart|upload|move|copy|shutdown|reboot|update\.(?!status))/.test(method)
  return { method: verb ?? (acts ? 'POST' : 'GET'), path }
}

const bodyOf = (status: number, body: unknown) => JSON.stringify(status === 200 ? { result: body } : body)

/** A join or a region takes a moment; the page watches it. */
export function carryOn (printer: NewPrinter, ms = 700) {
  const timer = setInterval(() => { if (printer.busy) printer.operationOver() }, ms)
  return () => clearInterval(timer)
}

export interface Served {
  printer: NewPrinter;
  /** Every request that was refused, with the page's own address. */
  refused: () => string[];
  /** Ends the page's WebSockets, and refuses new ones. Requests are answered as before. */
  drop: () => void;
  /** The page's own connection (it carries a token; the look at the start has none) opens only once what this returns is called. */
  hold: () => () => void;
}

/** Answers for the printer at `origin`: its requests and its WebSocket. */
export async function printerAnswersAt (page: Page, origin: string, printer = new NewPrinter(), options: { via?: Via, serves?: boolean, idle?: boolean } = {}): Promise<Served> {
  const via = options.via ?? (origin === HOTSPOT || /muon3d\.local/.test(origin) ? 'hotspot' : 'lan')
  const sockets = new Set<WebSocketRoute>()
  let dropped = false
  let held: Promise<void> | null = null
  printer.onChange = () => {
    for (const ws of sockets) ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'notify_muon_setup_changed', params: [printer.state({ via, origin: `${via}:laptop` } as never)] }))
  }
  const ask = (request: Ask) => printer.ask({ who: 'laptop', via, ...request })
  // The mock printer is mid-print; `idle`: the same one doing nothing.
  const told = (data: string) => options.idle ? data.replace(/"(printing|paused)"/g, '"standby"') : data

  await page.route(`${origin}/**`, async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!PRINTER_PATHS.test(url.pathname)) {
      if (url.pathname === '/muon/lan-printers.json') return route.fulfill({ status: 404, body: '' })
      if (options.serves === false) return route.abort()
      return serveControl(route, url)
    }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    let args = Object.fromEntries(url.searchParams)
    try { args = { ...args, ...(request.postDataJSON() ?? {}) } } catch { /* a file, or nothing */ }
    const headers = await request.allHeaders()
    const { status, body } = ask({ method: request.method(), path: url.pathname, args, origin: headers.origin, host: url.host })
    const forward = status === 200 && (body as { reached?: boolean }).reached
    if (!forward) return route.fulfill({ status, headers: CORS, contentType: 'application/json', body: bodyOf(status, body) })
    try {
      const response = await route.fetch({ url: `http://localhost:${MOCK_PORT}${url.pathname}${url.search}` })
      await route.fulfill({ response, body: told(await response.text()), headers: { ...response.headers(), ...CORS } })
    } catch { await route.abort().catch(() => {}) }
  })

  await page.routeWebSocket(new RegExp(`^${origin.replace(/^http/, 'ws').replace(/\./g, '\\.')}/websocket`), async ws => {
    if (dropped) return ws.close()
    if (held && /[?&]token=/.test(ws.url())) await held
    sockets.add(ws)
    const server = new NodeSocket(`ws://localhost:${MOCK_PORT}/websocket`)
    const waiting: string[] = []
    server.on('open', () => { for (const m of waiting.splice(0)) server.send(m) })
    server.on('message', data => {
      // Nothing of the machine is told before the printer lets anybody look.
      if (printer.pressed || !/"method":\s*"notify_/.test(String(data))) ws.send(told(String(data)))
    })
    server.on('close', () => { ws.close().catch(() => {}) })
    server.on('error', () => {})
    ws.onMessage(message => {
      const call = JSON.parse(String(message)) as { id: number, method: string, params?: Record<string, unknown> }
      const { status, body } = ask({ ...asRequest(call.method), args: call.params ?? {} })
      const { error, ...data } = body as { error?: { code: number, message: string } }
      if (status !== 200) return ws.send(JSON.stringify({ jsonrpc: '2.0', id: call.id, error: { code: error!.code, message: error!.message, data } }))
      if (!(body as { reached?: boolean }).reached) return ws.send(JSON.stringify({ jsonrpc: '2.0', id: call.id, result: body }))
      if (server.readyState === NodeSocket.OPEN) server.send(String(message)); else waiting.push(String(message))
    })
    ws.onClose(() => { sockets.delete(ws); server.close() })
  })
  return {
    printer,
    refused: () => printer.asked.filter(a => a.status === 403).map(a => `${a.method} ${a.path}`),
    drop: () => {
      dropped = true
      for (const ws of sockets) ws.close().catch(() => {})
      sockets.clear()
    },
    hold: () => {
      let open = () => {}
      held = new Promise(resolve => { open = resolve })
      return open
    }
  }
}

async function serveControl (route: import('@playwright/test').Route, url: URL) {
  try {
    const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
    if (url.pathname !== '/config.json') return await route.fulfill({ response })
    const config = await response.json()
    // As the printer serves it: Control is for the printer it came from.
    await route.fulfill({ response, json: { ...config, hosted: false, blacklist: [], endpoints: [] } })
  } catch {
    await route.abort().catch(() => {})
  }
}

/** Control on the web, at its real address: only there it takes itself for a page that no printer served. */
export const WEB = 'https://control.muon3d.com'
export async function controlOnTheWeb (page: Page) {
  await page.route(`${WEB}/**`, async route => {
    const url = new URL(route.request().url())
    if (url.pathname.startsWith('/v1/')) return route.fallback()
    try {
      const response = await fetchHosted(route, `http://localhost:${VITE_PORT}${url.pathname}${url.search}`)
      if (url.pathname !== '/config.json') return await route.fulfill({ response })
      const config = await response.json()
      await route.fulfill({ response, json: { ...config, hosted: true, blacklist: [url.hostname, 'localhost', '127.0.0.1'], endpoints: [] } })
    } catch {
      await route.abort().catch(() => {})
    }
  })
}

/** Control as the new printer serves it on its hotspot (or at `origin`). */
export async function servedByNewPrinter (page: Page, printer = new NewPrinter(), origin = HOTSPOT, options: { idle?: boolean } = {}): Promise<Served> {
  return printerAnswersAt(page, origin, printer, options)
}

/** Control on the web, with the new printer in reach of the radio only. `pick` in the chooser is this printer. */
export async function newPrinterOverBluetooth (page: Page, printer = new NewPrinter(), options: { advertise?: boolean, granted?: boolean } = {}): Promise<NewPrinter> {
  await page.exposeFunction('__newPrinterAsk', (method: string, path: string, body: string) => {
    const url = new URL(path, 'http://printer.invalid')
    const args = { ...Object.fromEntries(url.searchParams), ...(body ? JSON.parse(body) : {}) }
    const answer = printer.ask({ who: 'laptop', via: 'bluetooth', method, path: url.pathname, args })
    return { status: answer.status, body: bodyOf(answer.status, answer.body) }
  })
  await useNearbyPrinters(page, MALLOW_NEW, options)
  await page.addInitScript(id => { (window as never as { __e2eBrowserId: string }).__e2eBrowserId = id }, BROWSER_ID)
  return printer
}
