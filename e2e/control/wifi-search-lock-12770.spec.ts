/**
 * KAN-12770: searching this Wi-Fi does not cost the hosted page its lock. A real browser, a real https origin and a
 * printer that answers over plain http: nothing of the page is faked, and the lock is read from the browser's own
 * security events. The control at the end shows the reading can fail: one `ws://` socket, and the lock is gone.
 *
 * The browser is told that the https server is a public address and that 192.168.1.20 is a local one, and every other
 * private address is closed, so nothing leaves this machine. An automatic search on a first visit fails it too.
 */
import { execFileSync } from 'node:child_process'
import { createHash, X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer as createHttp, request as httpRequest, type Server } from 'node:http'
import { createServer as createHttps } from 'node:https'
import type { AddressInfo, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CDPSession, Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { VITE_PORT } from '../ports'

const IP = '192.168.1.20'
const NAME = 'Hazel · 41c2'
const sockets = new Set<Socket>()

function listen (server: Server): Promise<number> {
  server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)) })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)))
}

/** The printer: who it is, its link, and a socket, over plain http. `asked` is everything it was asked. */
function printer (asked: string[]) {
  const headers = (origin?: string) => ({
    'access-control-allow-origin': origin ?? '*',
    'access-control-allow-headers': '*',
    'access-control-allow-private-network': 'true',
    'content-type': 'application/json'
  })
  const server = createHttp((q, r) => {
    asked.push(`${q.method} ${q.url}`)
    if (q.method === 'OPTIONS') { r.writeHead(204, headers(q.headers.origin)); return r.end() }
    const body = q.url === '/server/muon/identity'
      ? { name: NAME, display: NAME, endpoint_id: 'ab12'.repeat(16), derived_name: 'hazel', suffix: '41c2' }
      : { phase: 'unlinked' }
    r.writeHead(200, headers(q.headers.origin))
    r.end(JSON.stringify({ result: body }))
  })
  server.on('upgrade', (q, socket) => {
    const accept = createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  })
  return server
}

/** The hosted page: vite, served over https. */
function site (key: Buffer, cert: Buffer) {
  return createHttps({ key, cert }, (q, r) => {
    if (q.url?.startsWith('/config.json')) {
      const config = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'))
      config.blacklist = [...(config.blacklist ?? []), 'control.test', 'localhost', '127.0.0.1']
      config.endpoints = []
      r.writeHead(200, { 'content-type': 'application/json' })
      return r.end(JSON.stringify(config))
    }
    const up = httpRequest({ host: 'localhost', port: VITE_PORT, path: q.url, method: q.method, headers: { ...q.headers, host: `localhost:${VITE_PORT}` } }, answer => {
      r.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(r)
    })
    up.on('error', () => { r.writeHead(502); r.end() })
    q.pipe(up)
  }) as unknown as Server
}

async function securityState (page: Page, cdp: CDPSession) {
  const seen = { state: '', issues: [] as string[] }
  cdp.on('Security.visibleSecurityStateChanged', e => {
    seen.state = e.visibleSecurityState.securityState
    seen.issues = e.visibleSecurityState.securityStateIssueIds
  })
  await cdp.send('Security.enable')
  return seen
}

test('searching this Wi-Fi keeps the page secure, and a first visit searches nothing', async ({ playwright }, info) => {
  test.skip(info.project.name !== 'desktop', 'the lock is the same on both sizes')
  test.setTimeout(180_000)
  const dir = mkdtempSync(join(tmpdir(), 'lock-12770-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'),
    '-days', '2', '-subj', '/CN=control.test', '-addext', 'subjectAltName=DNS:control.test'], { stdio: 'ignore' })
  const key = readFileSync(join(dir, 'k.pem'))
  const cert = readFileSync(join(dir, 'c.pem'))
  rmSync(dir, { recursive: true, force: true })
  const spki = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64')

  const asked: string[] = []
  const web = site(key, cert)
  const m1 = printer(asked)
  const [webPort, m1Port] = [await listen(web), await listen(m1)]
  const origin = `https://control.test:${webPort}`
  const closed = ['192.168.*', '10.*', '172.*', 'muon3d.local', '*.local'].map(h => `MAP ${h} 127.0.0.1:1`)
  // The full browser, not the headless shell: only it reports the tab's security state.
  const browser = await playwright.chromium.launch({
    // CHROMIUM names a full browser binary where Playwright's own is not installed.
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }),
    args: [
      `--host-resolver-rules=${['MAP control.test 127.0.0.1', `MAP ${IP} 127.0.0.1:${m1Port}`, ...closed].join(', ')}`,
      `--ip-address-space-overrides=127.0.0.1:${webPort}=public,127.0.0.1:${m1Port}=local`,
      `--ignore-certificate-errors-spki-list=${spki}`
    ]
  })
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
    await context.route(`${CONSOLE}/**`, route => route.fulfill({
      status: route.request().url().endsWith('/v1/links/nearby') ? 200 : 401,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      json: { printers: [] }
    }))
    const page = await context.newPage()
    const sent: string[] = []
    page.on('request', r => sent.push(r.url()))
    page.on('websocket', w => sent.push(w.url()))
    const plain = () => sent.filter(u => /^(http|ws):\/\//i.test(u))
    const lock = await securityState(page, await context.newCDPSession(page))

    // A first visit: nothing is asked of the network.
    await page.goto(origin)
    await expect(page.locator('[data-tid="wifi-search-button"]')).toBeVisible({ timeout: 90_000 })
    await page.waitForTimeout(4000)
    expect(plain()).toEqual([])

    await context.grantPermissions(['local-network-access'], { origin })
    await page.locator('[data-tid="wifi-search-button"]').click()
    await expect(page.getByText(NAME).first()).toBeVisible({ timeout: 40_000 })
    // The whole search, to its last address.
    await page.waitForTimeout(25_000)
    expect(asked).toContain('GET /server/muon/identity')
    await page.waitForTimeout(1500)
    expect({ state: lock.state, issues: lock.issues }).toEqual({ state: 'secure', issues: [] })
    expect(sent.filter(u => u.startsWith('ws://'))).toEqual([])

    // The next visit searches by itself, and the page is still secure.
    asked.length = 0
    await page.evaluate(() => localStorage.removeItem('muon.wifiSearchedAt'))
    await page.reload()
    await expect(page.getByText(NAME).first()).toBeVisible({ timeout: 90_000 })
    await page.waitForTimeout(1500)
    expect(lock.state).toBe('secure')

    // The control: what the search never does, and the reading sees it.
    await page.evaluate(url => { new WebSocket(url) }, `ws://${IP}/websocket`) // eslint-disable-line no-new
    await expect.poll(() => lock.state).not.toBe('secure')
  } finally {
    await browser.close()
    for (const s of sockets) s.destroy()
    web.close()
    m1.close()
  }
})
