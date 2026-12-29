/**
 * KAN-14154: a press on the stop also opens a connection of its own to the printer, and needs no other request first.
 * The browser's own connections are what is tested, so nothing between the page and the printer is a route: the printer,
 * its secure name and the hosted page are servers on this computer, and the browser's resolver knows no others.
 */
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import type { BrowserContext, Page } from '@playwright/test'
import NodeSocket, { WebSocketServer } from 'ws'
import { test, expect, ready } from '../fixtures'
import { closed } from '../closed'
import { headerStop } from '../control/stop-press'
import { MOCK_PORT, VITE_PORT } from '../ports'
import { HOSTED, PRINTER } from './printer'

/** How long after a press the printer has the stop, at the latest. */
const IN_TIME_MS = 2_000
/** Fixed, because a browser takes its rules when it starts. */
const PLAIN_PORT = MOCK_PORT + 11
const SECURE_PORT = MOCK_PORT + 12
const QUIET_PORT = MOCK_PORT + 13
const AT = '192.168.1.30'
const RESOLVER = '--host-resolver-rules=' + [
  `MAP ${AT} 127.0.0.1:${PLAIN_PORT}`,
  `MAP ${new URL(HOSTED).hostname} 127.0.0.1:${SECURE_PORT}`,
  `MAP ${PRINTER.secure} 127.0.0.1:${SECURE_PORT}`,
  `MAP 10.* 127.0.0.1:${QUIET_PORT}`,
  'MAP localhost 127.0.0.1', 'MAP 127.0.0.1 127.0.0.1', 'MAP * ~NOTFOUND'
].join(', ')

// These names are on this computer for this browser. Everything else goes to the proxy that refuses it.
test.use({
  homeNetwork: 'own',
  serviceWorkers: 'block',
  ignoreHTTPSErrors: true,
  launchOptions: { args: [RESOLVER] },
  proxy: closed(AT, new URL(HOSTED).hostname, PRINTER.secure, '10.*')
})
// One after the other: the ports are fixed.
test.describe.configure({ mode: 'default' })

const temperature = (page: Page) => page.getByText(/\d+\.\d\s*°/).first()
const notice = (page: Page) => page.getByTestId('stop-notice')

/** The printer over http and at its secure name, the hosted page, and addresses that take a request and never answer. */
async function network () {
  const stops: Array<{ at: number, via: 'request' | 'socket' }> = []
  const state = { sockets: true, unanswered: 0 }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const identity = { name: PRINTER.name, display: PRINTER.name, endpoint_id: PRINTER.id }
  const answer = (req: IncomingMessage, res: ServerResponse) => {
    const hosted = req.headers.host === new URL(HOSTED).host
    if (!hosted && req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end() }
    if (!hosted && req.url === '/server/muon/identity') {
      res.writeHead(200, { ...cors, 'content-type': 'application/json' })
      return res.end(JSON.stringify({ result: identity }))
    }
    if (!hosted && req.url === '/printer/emergency_stop') stops.push({ at: Date.now(), via: 'request' })
    const port = hosted ? VITE_PORT : MOCK_PORT
    const on = request({ host: 'localhost', port, path: req.url, method: req.method, headers: { ...req.headers, host: `localhost:${port}` } }, from => {
      res.writeHead(from.statusCode ?? 502, { ...from.headers, ...(hosted ? {} : cors) })
      from.pipe(res)
    })
    on.on('error', () => { res.writeHead(502); res.end() })
    req.pipe(on)
  }
  const sockets = new WebSocketServer({ noServer: true })
  const upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (req.headers.host === new URL(HOSTED).host || !state.sockets) return socket.destroy()
    sockets.handleUpgrade(req, socket, head, client => {
      const mock = new NodeSocket(`ws://localhost:${MOCK_PORT}/websocket`)
      const early: string[] = []
      mock.on('open', () => { for (const message of early.splice(0)) mock.send(message) })
      mock.on('message', data => { if (client.readyState === NodeSocket.OPEN) client.send(String(data)) })
      mock.on('close', () => client.close())
      mock.on('error', () => client.close())
      client.on('close', () => mock.close())
      client.on('message', data => {
        const { id, method } = JSON.parse(String(data))
        if (method === 'server.muon.identity') return client.send(JSON.stringify({ jsonrpc: '2.0', id, result: identity }))
        if (method === 'printer.emergency_stop') stops.push({ at: Date.now(), via: 'socket' })
        if (mock.readyState === NodeSocket.OPEN) mock.send(String(data)); else early.push(String(data))
      })
    })
  }
  // A certificate for this run alone.
  const dir = mkdtempSync(join(tmpdir(), 'stop-own-'))
  // With settings of its own: the openssl found first may point to a settings file that is not there (seen on Windows).
  writeFileSync(join(dir, 'cnf'), '[req]\ndistinguished_name = dn\n[dn]\n')
  execFileSync('openssl', ['req', '-config', join(dir, 'cnf'), '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=e2e.test', '-keyout', join(dir, 'k'), '-out', join(dir, 'c')], { stdio: 'ignore' })
  const tls = { key: readFileSync(join(dir, 'k')), cert: readFileSync(join(dir, 'c')) }
  rmSync(dir, { recursive: true })

  const servers: Array<[Server, number]> = [
    [createServer(answer).on('upgrade', upgrade), PLAIN_PORT],
    [createSecureServer(tls, answer).on('upgrade', upgrade), SECURE_PORT],
    [createServer(() => { state.unanswered++ }), QUIET_PORT]
  ]
  for (const [server, port] of servers) {
    server.listen(port, '127.0.0.1')
    await once(server, 'listening')
  }
  return {
    stops,
    /** How many requests came to the addresses that never answer. */
    unanswered: () => state.unanswered,
    /** Every socket is cut, and none is taken until `takeSockets`. */
    dropSockets () {
      state.sockets = false
      for (const client of sockets.clients) client.terminate()
    },
    takeSockets () { state.sockets = true },
    async close () {
      for (const client of sockets.clients) client.terminate()
      for (const [server] of servers) {
        server.close()
        server.closeAllConnections()
      }
    }
  }
}

let printer: Awaited<ReturnType<typeof network>>
/** Another tab asks addresses that never answer, until this page's requests wait too. */
async function noRequestAnswered (page: Page, context: BrowserContext, apiUrl: string) {
  const tab = await context.newPage()
  await tab.goto(`http://${AT}/server/info`)
  // A browser holds back what a tab behind another one asks: in front each time, and more until it is enough.
  let batch = 0
  await expect.poll(async () => {
    await tab.bringToFront()
    await tab.evaluate(batch => {
      for (let i = 0; i < 250; i++) fetch(`http://10.9.${batch}.${1 + i}/`).catch(() => {})
    }, batch++)
    await page.waitForTimeout(500)
    await page.bringToFront()
    return page.evaluate(url => Promise.race([
      fetch(url, { cache: 'no-store' }).then(() => 'answered', () => 'failed'),
      new Promise(resolve => setTimeout(resolve, 1_000, 'waits'))
    ]), `${apiUrl}/server/info?${Date.now()}`)
  }, { timeout: 40_000 }).toBe('waits')
}

test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can be given a network of its own')
  test.setTimeout(120_000)
  printer = await network()
})
test.afterEach(async () => { await printer?.close() })

/** The page is live at `apiUrl`, loses its connection there, and the stop is pressed while the printer takes new ones. */
async function pressedWithNothingOpen (page: Page, context: BrowserContext, start: string, apiUrl: string) {
  await page.addInitScript(([id, name, apiUrl]) => {
    localStorage.setItem('appInstances', JSON.stringify([{ name, apiUrl, socketUrl: `${apiUrl.replace(/^http/, 'ws')}/websocket`, active: true, endpointId: id }]))
  }, [PRINTER.id, PRINTER.name, apiUrl])
  await page.goto(`${start}/${PRINTER.slug}`)
  await ready(page)
  await expect(temperature(page)).toBeVisible({ timeout: 60_000 })
  await noRequestAnswered(page, context, apiUrl)
  printer.dropSockets()
  await page.waitForTimeout(3_000)
  printer.takeSockets()
  const at = Date.now()
  await headerStop(page).click()
  await expect.poll(() => printer.stops.length, { timeout: 8_000, intervals: [20] }).toBeGreaterThan(0)
  const [first] = printer.stops
  console.log(`press to printer: ${first.at - at} ms, over a ${first.via}`)
  expect(first.at - at).toBeLessThan(IN_TIME_MS)
  await expect(notice(page)).toContainText('stopped.')
}

test('KAN-14154: on a page over http a press reaches the printer and is confirmed, though no request is answered and the page has lost its connection', async ({ page, context }) => {
  await pressedWithNothingOpen(page, context, '', `http://${AT}`)
})

test('KAN-14154: on the hosted page a press reaches the printer at its secure name and is confirmed, though no request is answered and the page has lost its connection', async ({ page, context }) => {
  // As it is served to everybody: no printer of its own.
  await page.route(`${HOSTED}/config.json`, route => route.fulfill({ json: { blacklist: [new URL(HOSTED).hostname, 'localhost'], endpoints: [], hosted: false, themePresets: [] } }))
  await pressedWithNothingOpen(page, context, HOSTED, `https://${PRINTER.secure}`)
})
