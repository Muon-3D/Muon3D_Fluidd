/**
 * Every route to one printer for e2e tests (KAN-2080): the local network, the
 * Muon3D relay, and Bluetooth, all reaching the same mock printer.
 *
 * Only the edges are faked:
 * - the radio: `navigator.bluetooth` hands out one fake M1 whose GATT link
 *   echoes each segment back on TX, as a live QUIC path does with its
 *   keep-alives;
 * - the wasm client: the page loads this module in place of
 *   `muon_link_web.js`. A printer pinned to Bluetooth with a link up is
 *   reached "over Bluetooth", otherwise over the relay, and each request and
 *   websocket goes to the mock printer;
 * - the console: the account lists the printer and grants access.
 *
 * Control's own code does the rest: the route choice, the Bluetooth link and
 * its silence check, the managed transport, the sheet.
 *
 * Controls, in the page (`window.__e2eRoute`):
 * - `silence(on)`: the radio stays up, nothing comes over it (the bench, 12 Nov:
 *   Chrome dropped the TX subscription ~580 s in);
 * - `radio(on)`: Bluetooth off (the link drops) or back on;
 * - `cloud(on)`: the relay reachable or not (off also cuts live relay sessions);
 * - counts: `dials` (sessions opened), `routes` (each session's route),
 *   `closes`, `refused`.
 */
import type { Page } from '@playwright/test'
import { CONSOLE, type ConsoleState } from './console'
import { MOCK_PORT } from '../ports'

/** A 64-hex EndpointId, as the printer's INFO and the account both name it. */
export const ROUTE_PRINTER = { id: '3fa9c0de'.repeat(8), name: 'Boxwood 367a' }

const RELAY = 'https://relay.e2e.test'

/** What the gateway says to a session the printer's permission list does not allow (CONTRACT-perms). */
export const PERMISSION_REFUSAL = {
  detail: {
    code: 'permission_restricted',
    knob: 'plate_clear',
    required: 'owner',
    allowed: 'only the owner',
    message: 'Only the owner can confirm the plate is clear on this printer.'
  }
}

function fakeClient (printer: string, id: string): string {
  return `
const PRINTER = ${JSON.stringify(printer)}
const ID = ${JSON.stringify(id)}
const S = () => window.__e2eRoute
const text = s => new TextEncoder().encode(s)
const REFUSAL = ${JSON.stringify(JSON.stringify(PERMISSION_REFUSAL))}

export default async function init () {}

class Socket {
  constructor (path, owner) {
    this.owner = owner
    this.queue = []
    this.waiting = []
    this.directories = new Map()
    this.ws = new WebSocket(PRINTER.replace(/^http/, 'ws') + path + (path.includes('?') ? '&' : '?') + 'e2e_route=' + owner.route)
    this.open = new Promise((resolve, reject) => {
      this.ws.onopen = resolve
      this.ws.onerror = () => reject(new Error('the gateway closed the websocket'))
    })
    this.ws.onmessage = e => {
      const reply = JSON.parse(e.data)
      const path = this.directories.get(reply.id)
      this.directories.delete(reply.id)
      if (path && Array.isArray(reply.result?.files)) {
        for (const file of S().upload?.attempts ?? []) {
          if (!file.completed || [file.root, file.path].filter(Boolean).join('/') !== path) continue
          if (!reply.result.files.some(item => item.filename === file.name)) {
            reply.result.files.push({ filename: file.name, size: file.size, modified: Date.now() / 1000 })
          }
        }
        S().upload?.listings?.push({ path, files: reply.result.files.map(file => file.filename) })
      }
      this.push(JSON.stringify(reply))
    }
    this.ws.onclose = () => { this.closed = true; S().sessionEvents.push({ route: owner.route, event: 'socket-close', at: Date.now() }); this.push(null) }
  }
  push (item) {
    const next = this.waiting.shift()
    if (next) next(item)
    else this.queue.push(item)
  }
  async send (data) {
    await this.open
    try {
      const msg = JSON.parse(data)
      if (msg.method === 'server.files.get_directory') this.directories.set(msg.id, msg.params.path)
      const uploaded = S().upload?.attempts.find(file => file.completed && [file.path, file.name].filter(Boolean).join('/') === msg.params?.filename)
      if (msg.method === 'server.files.metadata' && uploaded) {
        this.push(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { filename: msg.params.filename, size: uploaded.size, modified: Date.now() / 1000 } }))
        return
      }
      if (msg.method === 'machine.update.status') {
        S().refused.push('RPC ' + msg.method)
        this.push(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: 403, message: 'muon-link policy refused this request: not on the remote allowlist' } }))
        return
      }
    } catch {}
    this.ws.send(data)
  }
  next () {
    if (this.queue.length) return Promise.resolve(this.queue.shift())
    if (this.closed) return Promise.resolve(null)
    return new Promise(resolve => this.waiting.push(resolve))
  }
  async close () { this.ws.close() }
}

// muon-link's own Wi-Fi routes (KAN-3601, muon-link docs/NETWORK_ROUTES.md), answered as it does
// and recorded in window.__e2eRoute.network. A scan takes no query there, as on the real device.
const json = (status, value) => ({ status, headers: ['content-type', 'application/json'], body: text(JSON.stringify(value)) })
function networkAnswer (method, bare, path, body) {
  const net = S().network
  const tail = bare.slice('/muon-link/network'.length)
  const query = path.includes('?') ? '?' + path.split('?')[1] : ''
  net.calls.push(method + ' ' + tail + query)
  if (net.mode === 'older') return { status: 404, headers: ['content-type', 'text/plain'], body: text('Not Found') }
  if (net.mode === 'path_disabled') {
    return json(403, { error: 'path_disabled', detail: { code: 'path_disabled', setting: 'network_from_relay', message: 'turned off' } })
  }
  if (method === 'GET' && tail === '/wifi/scan') {
    if (query && query !== '?force=true') return json(400, { error: 'bad_request', detail: 'unexpected scan query' })
    return json(200, net.scan)
  }
  if (method === 'GET' && tail === '/wifi/ap/stations') {
    // Who is on the hotspot (KAN-4297): a printer that predates it has no such route.
    return net.stations ? json(200, net.stations) : json(404, { error: 'not_found' })
  }
  if (method === 'GET' && tail === '/wifi/saved') return json(200, [{ name: 'Workshop' }, { name: 'Workshop-2G' }])
  if (method === 'POST' && tail === '/wifi/connect') {
    net.bodies.push(JSON.parse(new TextDecoder().decode(body)))
    return json(200, { status: 'connected' })
  }
  if (method === 'DELETE' && tail === '/wifi/forget') return json(200, { status: 'forgotten' })
  // The hotspot (muon-link NETWORK_ROUTES.md): the name and whether it needs a key, never the key; no device status.
  if (method === 'GET' && tail === '/hotspot') return json(200, net.hotspot)
  if (method === 'POST' && tail === '/hotspot/change') {
    net.hotspotBodies.push(JSON.parse(new TextDecoder().decode(body)))
    return json(202, { id: 'change-1' })
  }
  if (method === 'POST' && (tail === '/hotspot/up' || tail === '/hotspot/down')) return json(200, { status: 'ok' })
  return json(404, { error: 'not_found' })
}

class Printer {
  constructor (id, route) {
    this.id = id
    this.route = route
    this.sockets = new Set()
    S().live.add(this)
  }
  printerId () { return this.id }
  currentPath () { return this.dead || this.closed ? undefined : this.route === 'ble' ? 'bluetooth' : this.route }
  comparison () { return 'E2E TST' }
  async fetchWithProgress (method, path, headers, body, progress) {
    const upload = S().upload
    if (path !== '/server/files/upload' || !upload) return this.fetch(method, path, headers, body)
    const h = new Headers()
    for (let i = 0; i < headers.length; i += 2) h.append(headers[i], headers[i + 1])
    const form = await new Response(body, { headers: h }).formData()
    const file = form.get('file')
    const attempt = { name: file.name, size: file.size, checksum: form.get('checksum'), path: form.get('path'), root: form.get('root'), completed: false }
    upload.attempts.push(attempt)
    progress?.(0, body.length)
    for (let step = 1; step <= 4; step++) {
      progress?.(Math.floor(body.length * step / 4), body.length)
      if (step === 2 && upload.outcome === 'cut') throw new Error('sending stopped by peer: connection lost mid-transfer')
      while (step < 4 && step >= upload.maxStep) await new Promise(resolve => setTimeout(resolve, 25))
    }
    if (upload.outcome === 'mismatch') return { status: 422, headers: ['content-type', 'application/json'], body: text(JSON.stringify({ error: { message: 'SHA256 checksum does not match' } })) }
    const item = { path: [attempt.path, file.name].filter(Boolean).join('/'), root: attempt.root, size: file.size, modified: Date.now() / 1000 }
    attempt.completed = true
    for (const socket of this.sockets) socket.push(JSON.stringify({ jsonrpc: '2.0', method: 'notify_filelist_changed', params: [{ action: 'create_file', item }] }))
    return { status: 201, headers: ['content-type', 'application/json'], body: text(JSON.stringify({ result: { item, action: 'create_file' } })) }
  }
  async fetch (method, path, headers, body) {
    if (path === '/server/files/upload' && S().upload) return this.fetchWithProgress(method, path, headers, body)
    if (this.dead) throw new Error('connection lost')
    const bare = decodeURIComponent(path.split('?')[0])
    if (bare.startsWith('/muon-link/network/')) return networkAnswer(method, bare, path, body)
    if (bare === '/muon-link/plate/clear') {
      S().refused.push(method + ' ' + bare)
      return { status: 403, headers: ['content-type', 'application/json'], body: text(REFUSAL) }
    }
    const h = new Headers()
    for (let i = 0; i + 1 < headers.length; i += 2) h.append(headers[i], headers[i + 1])
    S().pendingFetches = (S().pendingFetches ?? 0) + 1
    try {
      const answer = await fetch(PRINTER + path + (path.includes('?') ? '&' : '?') + 'e2e_route=' + this.route, { method, headers: h, body: method === 'GET' || method === 'HEAD' || !body.length ? undefined : body })
      const out = []
      answer.headers.forEach((v, k) => out.push(k, v))
      return { status: answer.status, headers: out, body: new Uint8Array(await answer.arrayBuffer()) }
    } finally {
      S().pendingFetches--
    }
  }
  async openWebSocket (path) {
    if (this.dead) throw new Error('connection lost')
    const socket = new Socket(path, this)
    this.sockets.add(socket)
    await socket.open
    S().sessionEvents.push({ route: this.route, event: 'socket-open', at: Date.now() })
    return socket
  }
  /** The path under this session went away. */
  cut () {
    this.dead = true
    S().sessionEvents.push({ route: this.route, event: 'cut', at: Date.now() })
    for (const s of this.sockets) s.ws.close()
  }
  close () {
    if (this.closed) return
    this.closed = true
    S().closes++
    S().sessionEvents.push({ route: this.route, event: 'close', at: Date.now() })
    S().live.delete(this)
    for (const s of this.sockets) s.ws.close()
  }
}

class Link {
  constructor () {
    this.closed = false
    this.waiters = []
    S().linkEvents.push({ event: 'open', at: Date.now() })
    // QUIC's keep-alive: a segment to send every 2 s while the path is live.
    this.timer = setInterval(() => { if (!S().silent) this.wake() }, 2000)
    S().links.add(this)
    S().linkEvents.push({ event: 'open', at: Date.now() })
  }
  wake () { const w = this.waiters.shift(); if (w) w() }
  async connected () { return ID }
  async nextSegment () {
    if (this.closed) return undefined
    await new Promise(resolve => this.waiters.push(resolve))
    return this.closed ? undefined : new Uint8Array([0x4b])
  }
  onSegment (bytes) {
    S().heard++
    if (bytes[0] === 0x70 && bytes[4] === 3) S().pongs++
  }
  retryHandshake () { return true }
  isClosed () { return this.closed }
  onDisconnected () { this.close() }
  close () {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    S().linkEvents.push({ event: 'close', at: Date.now() })
    S().links.delete(this)
    S().linkEvents.push({ event: 'close', at: Date.now() })
    this.waiters.splice(0).forEach(w => w())
  }
}

class Endpoint {
  constructor () { this.pinned = new Set() }
  endpointId () { return 'e2ebrowserendpoint' }
  secretKey () { return new Uint8Array(32).fill(7) }
  pinBluetooth (id, on) {
    if (on) this.pinned.add(id.toLowerCase())
    else this.pinned.delete(id.toLowerCase())
  }
  addLink () { return new Link() }
  async connect (id, requested) {
    const s = S()
    s.dials++
    // The named cloud dial is independent of the Bluetooth page's pin.
    const ble = requested !== 'cloud' && this.pinned.has(id.toLowerCase()) && s.links.size > 0
    if (!ble && !s.cloudUp) throw new Error('No path to the printer: the relay is unreachable')
    const route = ble ? 'ble' : 'cloud'
    s.routes.push(route)
    return new Printer(id, route)
  }
  async close () {}
}

export const MuonEndpoint = { async create () { return new Endpoint() } }
`
}

/**
 * The printer is on the account, online through Muon3D, and this browser can
 * pick it over Bluetooth. `printer` is where the relay stand-in asks the mock printer. Set `lan` to start with a configured address, or
 * use `reachOnLan` to discover it later. Set `bluetooth: false` to leave the browser’s own support alone.
 */
export async function useAllRoutes (page: Page, account: ConsoleState, { lan = false, bluetooth = true, printer = `http://localhost:${MOCK_PORT}` } = {}) {
  // Nothing here is about the 3D model, and the overview behind a sheet or a menu draws it all the time: on software
  // GL (a CI runner, headless Chromium) that keeps the page's main thread busy for seconds at a time, so a sliding
  // sheet is never still, a click is never "stable", and the page answers a request seconds late (measured 14 Nov,
  // KAN-2487: page.evaluate took 0.4 to 5 s and long tasks filled 90% of the time with the model; 7 ms and none
  // without). With no WebGL the stage draws its fallback, as in jack-1110.spec.ts.
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, ...rest: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/i.test(type) ? null : getContext.call(this, type, ...rest)
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  const now = Math.floor(Date.now() / 1000)
  account.printers = [{ ...ROUTE_PRINTER, model: 'M1', state: 'ready', version: '1.0.0', linked_at: now - 86_400, last_seen: now, online: true, online_since: now - 3600, role: 'operator' }]
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': '*' }
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) })
  await page.route(`${CONSOLE}/v1/config`, route => route.fulfill(json({ relay_url: RELAY, orchestrator_id: 'e2e', authority_key: 'e2e' })))
  await page.route(`${CONSOLE}/v1/printers/*/access`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers })
    : route.fulfill(json({ printer_id: ROUTE_PRINTER.id, relay_url: RELAY, role: 'operator', grant_id: 'e2e-grant', expires_at: Math.floor(Date.now() / 1000) + 3600 })))
  // KAN-9809: Control now asks the printer who it is before it opens it at an address. This mock printer IS the account's
  // Boxwood, so it says so (the bare mock reports its own id, which is not this printer's). A spec that wants another
  // answer routes the same URL after this, and wins.
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers })
    : route.fulfill(json({ result: { name: 'Boxwood', display: 'Boxwood', derived_name: 'boxwood', suffix: '367a', endpoint_id: ROUTE_PRINTER.id } })))
  await page.route(/muon_link_web\.js(\?.*)?$/, route => route.fulfill({
    status: 200,
    contentType: 'text/javascript',
    body: fakeClient(printer, ROUTE_PRINTER.id)
  }))
  // The LAN sweep (discovery.ts) asks hundreds of private addresses; on a CI runner nothing answers them, so each
  // is a connection attempt that hangs until the page gives up, all through the browser's one socket pool, in
  // which the page's own requests to the mock printer queue (KAN-2703). Nothing here is on those networks: the
  // request is held and then refused in Playwright, as a silent address would, and never leaves the browser.
  await page.route(/^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/, route => {
    setTimeout(() => { route.abort('timedout').catch(() => {}) }, 3_500)
  })
  // By default the printer is found only when a test calls reachOnLan.
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = lan ? [`http://localhost:${MOCK_PORT}`] : []
    await route.fulfill({ response, json: config })
  })
  await page.addInitScript(({ id, bluetooth }) => {
    const state: any = {
      silent: false,
      radioOn: true,
      cloudUp: true,
      dials: 0,
      closes: 0,
      heard: 0,
      pongs: 0,
      routes: [] as string[],
      sessionEvents: [],
      linkEvents: [],
      refused: [] as string[],
      links: new Set(),
      live: new Set(),
      chooserAsks: 0,
      network: {
        mode: 'ok',
        /** muon-link's answer for GET /wifi/ap/stations; null is a printer that has no such route (404). */
        stations: null as unknown,
        calls: [] as string[],
        bodies: [] as unknown[],
        /** What GET /hotspot answers, and the bodies sent to POST /hotspot/change. */
        hotspot: { ssid: 'Muon-Sloe', security_enabled: true } as unknown,
        hotspotBodies: [] as unknown[],
        scan: [
          { in_use: true, ssid: 'Workshop', chan: 36, freq: 5180, rate: 540, signal: 78, security: 'WPA2' },
          { in_use: false, ssid: 'Workshop-2G', chan: 6, freq: 2437, rate: 130, signal: 64, security: 'WPA2' },
          { in_use: false, ssid: 'Cafe', chan: 1, freq: 2412, rate: 65, signal: 40, security: '' }
        ]
      }
    }
    ;(window as any).__e2eRoute = state

    const bt: any = new EventTarget()
    const device: any = new EventTarget()
    device.id = 'e2e-boxwood'
    device.name = 'muon-boxwood-367a'
    device.watchAdvertisements = async () => {}
    let connected = false
    const tx: any = new EventTarget()
    tx.value = null
    tx.startNotifications = async () => tx
    const info = () => {
      const bytes = new Uint8Array(38)
      bytes[0] = 1
      bytes[4] = 182
      for (let i = 0; i < 32; i++) bytes[6 + i] = parseInt(id.slice(i * 2, i * 2 + 2), 16)
      return new DataView(bytes.buffer)
    }
    const rx = {
      properties: { writeWithoutResponse: true },
      readValue: async () => new DataView(new ArrayBuffer(0)),
      writeValueWithoutResponse: async (segment: BufferSource) => {
        if (!connected) throw new DOMException('GATT Server is disconnected.', 'NetworkError')
        if (state.silent) return
        // The printer's side of a live path answers.
        setTimeout(() => {
          if (!connected || state.silent) return
          const bytes = new Uint8Array(segment as ArrayBuffer)
          // blelink control PING carries a four-byte nonce, echoed by PONG.
          if (bytes.length === 9 && bytes[0] === 0x70 && bytes[2] === 5 && bytes[3] === 0 && bytes[4] === 2) bytes[4] = 3
          tx.value = new DataView(bytes.slice().buffer)
          tx.dispatchEvent(new Event('characteristicvaluechanged'))
        }, 5)
      }
    }
    device.gatt = {
      get connected () { return connected },
      connect: async () => {
        if (!state.radioOn) throw new DOMException('Bluetooth adapter not available.', 'NetworkError')
        connected = true
        return device.gatt
      },
      disconnect: () => {
        if (!connected) return
        connected = false
        device.dispatchEvent(new Event('gattserverdisconnected'))
      },
      getPrimaryService: async () => ({
        getCharacteristic: async (uuid: string) => {
          // MUON_BLE_TX, MUON_BLE_INFO and MUON_BLE_RX end b7fc, b7fa and b7fb.
          if (uuid.endsWith('b7fc')) return tx
          if (uuid.endsWith('b7fa')) return { readValue: async () => info() }
          return rx
        }
      })
    }
    let picked = false
    bt.requestDevice = async () => { state.chooserAsks++; picked = true; return device }
    bt.getDevices = async () => picked ? [device] : []
    bt.getAvailability = async () => state.radioOn
    if (bluetooth) Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: bt })

    state.device = device
    state.tx = tx
    state.rx = rx
    state.silence = (on: boolean) => { state.silent = on }
    state.radio = (on: boolean) => {
      state.radioOn = on
      if (!on) device.gatt.disconnect()
      const event: any = new Event('availabilitychanged')
      event.value = on
      bt.dispatchEvent(event)
    }
    state.cloud = (on: boolean) => {
      state.cloudUp = on
      if (!on) for (const p of state.live) if (p.route === 'cloud') p.cut()
    }
  }, { id: ROUTE_PRINTER.id, bluetooth })
}

/** The printer answers on this page's network (the mock printer's own address). */
export async function reachOnLan (page: Page, on = true) {
  await page.evaluate(async ([port, id, name, on]) => {
    const discovery = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
    const state = discovery.discoveryState
    // A search over a silent network runs for minutes: it is ended, not waited for.
    discovery.abortSweep()
    for (let i = 0; i < 50 && state.scanning; i++) await new Promise(resolve => setTimeout(resolve, 100))
    state.found = on
      ? [{ host: `localhost:${port}`, aliases: [`localhost:${port}`], apiUrl: `http://localhost:${port}`, name, endpointId: id, link: { phase: 'unlinked' } }]
      : []
    // Fresh: no sweep replaces the list while the test runs.
    state.finishedAt = Date.now()
  }, [MOCK_PORT, ROUTE_PRINTER.id, ROUTE_PRINTER.name, on] as const)
}

export interface RouteCounts {
  dials: number;
  closes: number;
  routes: string[];
  refused: string[];
  sessionEvents: Array<{ route: string, event: string, at: number }>;
  linkEvents: Array<{ event: string, at: number }>;
}

export function routeCounts (page: Page): Promise<RouteCounts> {
  return page.evaluate(() => {
    const s = (window as any).__e2eRoute
    return { dials: s.dials, closes: s.closes, routes: [...s.routes], refused: [...s.refused], sessionEvents: [...s.sessionEvents], linkEvents: [...s.linkEvents] }
  })
}

/** What the page sent to muon-link's Wi-Fi routes, and the bodies of the joins (a test must never print a password). */
export function networkCalls (page: Page): Promise<{ calls: string[], bodies: unknown[] }> {
  return page.evaluate(() => {
    const n = (window as any).__e2eRoute.network
    return { calls: [...n.calls], bodies: [...n.bodies] }
  })
}

/** The bodies the page sent to POST /hotspot/change. */
export function hotspotChanges (page: Page): Promise<unknown[]> {
  return page.evaluate(() => [...(window as any).__e2eRoute.network.hotspotBodies])
}

/** How muon-link answers its Wi-Fi routes: normally, as an older one (404), or with the owner's rule turned off (403). */
export function setNetworkMode (page: Page, mode: 'ok' | 'older' | 'path_disabled') {
  return page.evaluate(m => { (window as any).__e2eRoute.network.mode = m }, mode)
}

/** What the printer says about its hotspot over muon-link's routes (Bluetooth and Muon3D); null answers 404. */
export function setStations (page: Page, stations: unknown) {
  return page.evaluate(v => { (window as any).__e2eRoute.network.stations = v }, stations)
}

/**
 * Muon3D cannot carry the printer: its client's dial fails at once. `online = false` on the account's row does not do
 * that, since the page asks Muon3D all the same. Call it last, after the hosted page's own route: that one would bring
 * the real client, whose dial hangs.
 */
export async function muon3dOutOfReach (page: Page): Promise<void> {
  await page.route(/muon_link_web\.js(\?.*)?$/, route => route.fulfill({
    status: 200,
    contentType: 'text/javascript',
    body: `export default async function init () {}
      class Endpoint {
        endpointId () { return 'e2e' }
        secretKey () { return new Uint8Array(32).fill(7) }
        pinBluetooth () {}
        connect () { return Promise.reject(new Error('No path to the printer: the relay is unreachable')) }
        async close () {}
      }
      export const MuonEndpoint = { async create () { return new Endpoint() } }`
  }))
}
