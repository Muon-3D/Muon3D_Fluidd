/**
 * What Chromium's Local Network Access looks like to the page, for the KAN-6283 e2e.
 *
 * The page is served at an https origin the app treats as the hosted site. A real browser would ask its own
 * "local network" question for `http://<ip>`; here the page is told what the browser would be, and a request to the
 * printer's LAN address is sent to the mock printer instead (fetch, XHR and the websocket), so nothing leaves the
 * browser. Everything the page asked of a LAN-looking address is kept in `window.__lan`, whether or not it was sent on,
 * so a spec can say what was never asked.
 *
 * - `supported`: Chrome 150, permission `prompt` until `__lanGrant()` (the person answers the browser's question).
 * - `granted`: Chrome 150, already allowed.
 * - `denied`: Chrome 150, the person refused.
 * - `unsupported`: Chrome 130 with no `targetAddressSpace` (Local Network Access is not there): Safari and Firefox
 *   are different because they also lack the permission and Bluetooth.
 * - `native`: watch plain requests without changing what the browser can do.
 */
import { expect, type Page } from '@playwright/test'
import NodeSocket from 'ws'
import { MOCK_PORT } from '../ports'

export type LnaMode = 'supported' | 'granted' | 'denied' | 'unsupported'

/** `method`: 'WS' for a socket. */
export interface LanAsk { method: string, url: string, space: string | null }

/** A plain address on a network: a private number or a `.local` name. */
const PLAIN_ADDRESS = /^(?:http|ws):\/\/(?:\d{1,3}(?:\.\d{1,3}){3}|\[[^\]]+\]|[a-z0-9-]+\.local)(?::\d+)?(?:\/|$)/i
/** What left for a plain address without passing `window.__lan`: an image, a frame, a link. */
const besides = new WeakMap<Page, LanAsk[]>()

/**
 * The mock printer is mid-print. A printer that is printing shows its job, not its route, so the socket says it is
 * idle: `print_stats` and `idle_timeout` wherever they appear in a reply or a notification.
 */
export function idle (text: string): string {
  let body: unknown
  try { body = JSON.parse(text) } catch { return text }
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    const o = node as Record<string, any>
    if (o.print_stats && typeof o.print_stats === 'object') o.print_stats = { ...o.print_stats, state: 'standby', filename: '', message: '' }
    if (o.idle_timeout && typeof o.idle_timeout === 'object') o.idle_timeout = { ...o.idle_timeout, state: 'Idle', printing_time: 0 }
    for (const v of Object.values(o)) walk(v)
  }
  walk(body)
  return JSON.stringify(body)
}

/** `identity`: who the printer says it is over the socket, where the test routes `/server/muon/identity` to another answer. */
export async function lna (page: Page, mode: LnaMode | 'native', printerIp = '192.168.1.20', identity?: Record<string, string>) {
  // The test servers on loopback stand in for the site and relay.
  const plain = mode === 'native' ? /^(?:http|ws):\/\/(?!(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$))/i : PLAIN_ADDRESS
  const seen: LanAsk[] = []
  besides.set(page, seen)
  page.on('request', request => {
    if (plain.test(request.url()) && !/^http:\/\/127\./.test(request.url())) seen.push({ method: request.method(), url: request.url(), space: null })
  })
  if (mode === 'native') {
    page.on('websocket', socket => {
      if (plain.test(socket.url())) seen.push({ method: 'WS', url: socket.url(), space: null })
    })
  }
  // The mock printer is on loopback, which a public https page may not reach without the browser's own permission
  // (Chrome 142+). What the page asks of it is answered from here instead, so it never depends on that check. An
  // identity registered after this answers first. (`database: true` on usePrinter would be answered by this first: not used here.)
  if (mode !== 'native' && mode !== 'unsupported') {
    await page.route(new RegExp(`^http://localhost:${MOCK_PORT}/`), async route => {
      try {
        const response = await route.fetch()
        const headers = { ...response.headers(), 'access-control-allow-origin': '*' }
        if (/\/printer\/objects\//.test(route.request().url())) {
          delete (headers as Record<string, string>)['content-length']
          return await route.fulfill({ response, headers, body: idle(await response.text()) })
        }
        await route.fulfill({ response, headers })
      } catch {
        // The test ended or the page went away while this was in flight (the fetched response is disposed and the
        // request can't be answered): teardown, not the test's failure, so it must not throw out of the handler.
        await route.abort().catch(() => {})
      }
    })
    // The page's socket to the printer's address: answered here, by the mock printer's own socket. (A page script that
    // rewrote it would reach the browser's real socket, which is the loopback check again.)
    await page.routeWebSocket(new RegExp(`^wss?://${printerIp.replace(/\./g, '\\.')}(?::80)?/websocket`), ws => {
      page.evaluate(url => (window as any).__lan.push({ method: 'WS', url, space: null }), ws.url()).catch(() => {})
      const target = new URL(ws.url())
      const server = new NodeSocket(`ws://localhost:${MOCK_PORT}${target.pathname}${target.search}`)
      const waiting: Array<string | Buffer> = []
      server.on('open', () => { for (const m of waiting.splice(0)) server.send(m) })
      server.on('message', (data, binary) => ws.send(binary ? (data as Buffer) : idle(data.toString())))
      server.on('close', () => { ws.close().catch(() => {}) })
      server.on('error', () => { ws.close().catch(() => {}) })
      ws.onMessage(message => {
        const asked = identity ? JSON.parse(String(message)) as { id: number, method: string } : null
        if (asked?.method === 'server.muon.identity') return ws.send(JSON.stringify({ jsonrpc: '2.0', id: asked.id, result: identity }))
        if (server.readyState === NodeSocket.OPEN) server.send(message)
        else waiting.push(message)
      })
      ws.onClose(() => server.close())
    })
  }
  await page.addInitScript(({ mode, ip, port, plain }) => {
    const w = window as any
    w.__lan = []
    if (mode !== 'native') {
      const chrome = (major: number) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
      Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => chrome(mode === 'unsupported' ? 130 : 150) })
      if (mode === 'unsupported') {
        try { delete (Request.prototype as any).targetAddressSpace } catch { /* not there */ }
      }
      if (!(navigator as any).bluetooth) {
        Object.defineProperty(navigator, 'bluetooth', {
          configurable: true,
          value: { getDevices: async () => [], getAvailability: async () => true, requestDevice: async () => { throw new DOMException('cancelled', 'NotFoundError') } }
        })
      }
      let state = mode === 'denied' ? 'denied' : mode === 'supported' ? 'prompt' : 'granted'
      w.__lanGrant = () => { state = 'granted' }
      const query = navigator.permissions.query.bind(navigator.permissions)
      navigator.permissions.query = (d: PermissionDescriptor) =>
        (d as { name: string }).name === 'local-network-access' ? Promise.resolve({ state } as PermissionStatus) : query(d)
    }

    const lanHost = mode === 'native' ? new RegExp(plain, 'i') : /^(?:https?|wss?):\/\/(?:\d{1,3}(?:\.\d{1,3}){3}|\[[^\]]+\])(?::\d+)?(?:\/|$)/
    const ask = (method: string, url: string, space: string | null) => {
      if (lanHost.test(url)) w.__lan.push({ method: method.toUpperCase(), url, space })
    }
    const toMock = (url: string) => {
      if (mode === 'native') return url
      const m = new RegExp(`^(https?|wss?)://${ip.replace(/\./g, '\\.')}(?::80)?(/.*)?$`).exec(url)
      return m ? `${m[1]}://localhost:${port}${m[2] ?? '/'}` : url
    }

    // A browser may block a socket before Playwright sees it.
    if (mode === 'native') {
      window.WebSocket = new Proxy(window.WebSocket, {
        construct (target, args) {
          ask('WS', String(args[0]), null)
          return Reflect.construct(target, args)
        }
      })
    }

    const nativeFetch = window.fetch.bind(window)
    window.fetch = ((input: RequestInfo | URL, init?: RequestInit & { targetAddressSpace?: string }) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      ask(init?.method ?? (input instanceof Request ? input.method : 'GET'), url, init?.targetAddressSpace ?? null)
      if (mode !== 'native' && init && 'targetAddressSpace' in init) {
        init = { ...init }
        delete init.targetAddressSpace
      }
      return nativeFetch(mode === 'native' ? input : toMock(url), init)
    }) as typeof window.fetch

    const open = XMLHttpRequest.prototype.open
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: any[]) {
      ask(method, String(url), null)
      return (open as any).call(this, method, toMock(String(url)), ...rest)
    } as typeof open
  }, { mode, ip: printerIp, port: MOCK_PORT, plain: plain.source })
}

/** What the page asked of LAN-looking addresses so far. */
export function lanAsks (page: Page): Promise<LanAsk[]> {
  return page.evaluate(() => (window as any).__lan as LanAsk[])
}

export async function expectNoPlainRequests (page: Page) {
  expect([...await lanAsks(page), ...(besides.get(page) ?? [])]).toEqual([])
}

/**
 * The printer at the plain address answers an emergency stop over HTTP: `status` 200 is Moonraker's own ok, anything else
 * an error. The shared mock has no such path. Call it after `lna`. Returns what ARRIVED there, one entry a request, which
 * says nothing of what the page made of the answer. A copy through Muon3D's stand-in has a query and is not counted.
 */
export async function answersStop (page: Page, status = 200): Promise<Array<{ method: string, path: string }>> {
  const arrived: Array<{ method: string, path: string }> = []
  await page.route(`http://localhost:${MOCK_PORT}/printer/emergency_stop`, async route => {
    const request = route.request()
    arrived.push({ method: request.method(), path: new URL(request.url()).pathname })
    await route.fulfill({
      status,
      json: status === 200 ? { result: 'ok' } : { error: { code: status, message: 'not now' } },
      headers: { 'access-control-allow-origin': '*' }
    })
  })
  return arrived
}

/**
 * Red unless the stop was sent to the printer at `ip`, and to no other plain address, and arrived there. Its answer, and
 * what the page says of it, are another matter: the test looks at those for itself.
 */
export async function expectStopSent (page: Page, arrived: Array<{ method: string, path: string }>, ip: string): Promise<void> {
  await expect.poll(() => arrived.length).toBeGreaterThan(0)
  expect(arrived.filter(a => a.method !== 'POST' || a.path !== '/printer/emergency_stop')).toEqual([])
  const posts = (await lanAsks(page)).filter(a => a.method === 'POST').map(a => a.url)
  expect([...new Set(posts)]).toEqual([`http://${ip}/printer/emergency_stop`])
}

/**
 * Red unless all that went to a plain address so far is the question who is there and, with `stop`, a pressed emergency
 * stop (KAN-13413): what the printer's page may send before "Connect anyway". `status`: the test came by a list, which
 * reads the state of the printers saved at a plain address; then no socket and nothing that changes anything.
 */
export async function expectOnlyWho (page: Page, o: { stop?: boolean, status?: boolean } = {}): Promise<void> {
  const allowed = (a: LanAsk) => {
    const path = new URL(a.url).pathname
    if (a.method === 'GET') return !!o.status || path === '/server/muon/identity'
    return !!o.stop && a.method === 'POST' && path === '/printer/emergency_stop'
  }
  const asks = [...await lanAsks(page), ...(besides.get(page) ?? [])]
  expect(asks.filter(a => !allowed(a))).toEqual([])
}

/**
 * Makes sure the https page may ask a printer at its `http://` address, once the app has loaded. It is on by default
 * since KAN-12442 (off from KAN-9478 until then); the by-address specs (KAN-6283) say so for themselves.
 */
export async function allowDirectHttp (page: Page): Promise<void> {
  await page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'direct-address.ts'].join('/'))
    m.directHttp.fromHttps = true
  })
}
