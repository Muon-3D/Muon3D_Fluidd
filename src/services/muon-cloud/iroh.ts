/**
 * The browser's Iroh endpoint, and the transport Fluidd's managed seam uses.
 *
 * One endpoint per tab, one key per browser: the key is kept in localStorage
 * so the grants the console issues for it survive a reload. Every printer is
 * reached through the relay the console names; a browser has no other path.
 */
import { ConnectTiming } from '@/services/muon-ble/timing'
import { connectWithApproval, type ApprovingEndpoint } from './approval'
import type { UploadProgress } from '@/services/managed-transport/types'
import type {
  AuthorizedManagedRelaySession,
  ManagedIrohEndpoint,
  ManagedIrohRelay,
  PrinterSocket
} from '@/services/managed-transport'
import { NO_RELAY } from './relay'
import { bluetoothHungUp, printerNotReady, backgroundBluetoothFor, bluetoothBytesOut, bluetoothCarrying, bluetoothLinkUp, bluetoothDropped, bluetoothRouteFor, noteBluetoothDropped, reconnectBluetooth, releaseBluetoothLink, wantsBluetoothFor, type WasmBleLink } from '@/services/muon-ble/link'
import { takeSecondTry } from '@/services/muon-ble/second-try'
import { bluetoothMessage, bluetoothStep, bluetoothTimed, bluetoothWeight, errorWords } from '@/services/muon-ble/trace'
import { assertBluetoothUploadSize, bluetoothLargeFileMessage, bluetoothUploadFileSize, followRadio, isLongBluetoothUpload, watchBluetoothUpload } from '@/services/muon-ble/upload'
import { EventBus } from '@/eventBus'
import { pairableRefusal, pinnedBluetoothError } from '@/services/muon-ble/refusal'
import { requestRefused } from '@/services/managed-transport/refusal'
import { CloudError, INSECURE_ORIGIN_MESSAGE, cloudBaseUrl, cloudSessionAllowed, cloudTokensPersist, hasSession } from './api'
import { cloudRouteOpen, endpointBusy, NO_CLOUD_ROUTE, notifyEndpointRebound, notifyEndpointReplacing } from './endpoint-hooks'
import bundledWasmUrl from './vendor/muon-link-web/2c5e3b1/muon_link_web_bg.wasm?url'

const KEY_STORAGE = 'muon.cloud.key'
// Remove after one release. Normal loads never depend on the console's files.
const ALLOW_CONSOLE_CLIENT_FALLBACK = true

// KAN-2192 (H2/B9): the key is this browser's identity to every printer the
// account reaches. On a plain-HTTP page anything on the network can read
// localStorage, so the page never makes, reads or keeps one, and removes a key
// an older build left. WebCrypto, which could hold it unreadable (KAN-1872),
// does not exist on such a page.
try {
  // A printer's secure address (KAN-2198) keeps the key in memory only.
  if (!cloudTokensPersist()) {
    localStorage.removeItem(KEY_STORAGE)
    // A tab still running an older build can write the key back. Remove it
    // whenever it appears.
    window.addEventListener('storage', (event) => {
      if (event.key !== KEY_STORAGE || event.newValue === null) return
      try {
        localStorage.removeItem(KEY_STORAGE)
      } catch { /* no storage */ }
    })
  }
} catch {
  // No storage or no window: nothing to clear.
}

interface WasmSocket {
  send (text: string): Promise<void>;
  next (): Promise<string | Uint8Array | null>;
  close (): Promise<void>;
}

interface WasmPrinter {
  printerId (): string;
  /** SEC-7's comparison value of this connection, "F6Q TDH" (muon-link#33 on). */
  comparison? (): string;
  fetch (method: string, path: string, headers: string[], body: Uint8Array): Promise<{ status: number, headers: string[], body: Uint8Array }>;
  fetchWithProgress? (method: string, path: string, headers: string[], body: Uint8Array, progress?: UploadProgress): Promise<{ status: number, headers: string[], body: Uint8Array }>;
  openWebSocket (path: string): Promise<WasmSocket>;
  close (): void;
}

interface WasmEndpoint {
  endpointId (): string;
  secretKey (): Uint8Array;
  connect (printerId: string, route?: 'auto' | 'bluetooth' | 'lan' | 'cloud'): Promise<WasmPrinter>;
  /** muon-link#126: waits for approval at the printer. Absent in older packages. */
  connectAs?: ApprovingEndpoint<WasmPrinter>['connectAs'];
  /** Takes a Web Bluetooth link to a printer (muon-link#31 on; ADR 0032 D3). */
  addLink? (role: 'central', maxSegment?: number): WasmBleLink;
  /** Keeps a printer's connection on Bluetooth while a link is up (D-080, muon-link#128 on). */
  pinBluetooth? (printerId: string, pinned: boolean): void;
  close (): Promise<void>;
  /** Frees the binding's handle (wasm-bindgen). */
  free? (): void;
}

interface WasmModule {
  default: (input?: unknown) => Promise<unknown>;
  /** KAN-9628: `connectWebTransport` is in muon-link-web builds from the WebTransport route on; absent from older ones. */
  PrinterSession?: { connectWebTransport?: (url: string, certHashesB64: string[], printerId: string) => Promise<WasmPrinter> };
  MuonEndpoint: { create (relayUrl: string, secret: Uint8Array | null | undefined): Promise<WasmEndpoint> };
}

let modulePromise: Promise<WasmModule> | null = null
let endpointPromise: Promise<WasmEndpoint> | null = null
let endpointRelay = ''

export function loadWasm (): Promise<WasmModule> {
  if (!modulePromise) {
    modulePromise = (async () => {
      try {
        const mod = await import('./vendor/muon-link-web/2c5e3b1/muon_link_web.js') as WasmModule
        await mod.default({ module_or_path: bundledWasmUrl })
        return mod
      } catch (error) {
        if (!ALLOW_CONSOLE_CLIENT_FALLBACK) throw error
        const mod = await import(/* @vite-ignore */ `${cloudBaseUrl()}/muon-link-web/muon_link_web.js`) as WasmModule
        await mod.default()
        return mod
      }
    })()
    modulePromise.catch(() => { modulePromise = null })
  }
  return modulePromise
}

function hexToBytes (hex: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null
  const out = new Uint8Array(32)
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function bytesToHex (bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

let memoryKey: Uint8Array | null = null

/**
 * The printers this tab's current endpoint has dialled, by any route. Iroh
 * remembers a printer's relay path for as long as a connection to it is open
 * and for 60 s after (KAN-2531), so a Bluetooth dial on an endpoint that holds
 * that memory sends its first packets over the relay as well. A pinned dial
 * that still lands on the relay leaves that memory behind, so a retry needs a
 * new endpoint too: every dial is recorded, not only the network ones.
 */
const dialed = new Set<string>()

export const REBIND_BUSY_MESSAGE = 'Finish or cancel adding a device or setting up a printer first, then connect over Bluetooth again.'

function logLate (what: string, error: unknown) {
  console.warn(`muon-link: ${what}: ${(error as Error)?.message ?? error}`)
}

async function createEndpoint (relayUrl: string): Promise<WasmEndpoint> {
  const mod = await loadWasm()
  let secret: Uint8Array | null = null
  const persist = cloudTokensPersist()
  try {
    secret = persist ? hexToBytes(localStorage.getItem(KEY_STORAGE) ?? '') : memoryKey
  } catch { /* no storage */ }
  const endpoint = await mod.MuonEndpoint.create(relayUrl, secret)
  if (persist) {
    try {
      localStorage.setItem(KEY_STORAGE, bytesToHex(endpoint.secretKey()))
    } catch { /* no storage */ }
  } else {
    memoryKey = endpoint.secretKey()
  }
  return endpoint
}

const relayFor = (relayUrl: string): string => hasSession() ? relayUrl : NO_RELAY

/** The tab's endpoint, bound to `relayUrl`. One that has a relay also serves who needs none. */
export function browserEndpoint (relayUrl: string): Promise<WasmEndpoint> {
  if (!cloudSessionAllowed()) return Promise.reject(new CloudError(INSECURE_ORIGIN_MESSAGE, 0, 'insecure_origin'))
  const relay = relayFor(relayUrl)
  if (!endpointPromise || (endpointRelay !== relay && relay !== NO_RELAY)) {
    endpointRelay = relay
    dialed.clear()
    endpointPromise = createEndpoint(relay)
    endpointPromise.catch(() => { endpointPromise = null })
  }
  return endpointPromise
}

/**
 * Closes the tab's endpoint and binds a new one with the same key and no
 * memory of any printer's path (KAN-2531). Every session on the old endpoint
 * ends, so the caller is one that has to; the old endpoint is closed (and its
 * handle freed) before the new one binds, so the key is never live twice. A
 * close that fails is logged and the old endpoint abandoned, never waited on
 * again. Callers that ask meanwhile get the new endpoint.
 */
export function freshBrowserEndpoint (relayUrl: string): Promise<WasmEndpoint> {
  if (!cloudSessionAllowed()) return Promise.reject(new CloudError(INSECURE_ORIGIN_MESSAGE, 0, 'insecure_origin'))
  const old = endpointPromise
  const relay = relayFor(relayUrl)
  endpointRelay = relay
  dialed.clear()
  // Every Bluetooth link on the old endpoint is about to close: that is not a drop (#370).
  notifyEndpointReplacing()
  const fresh = (async () => {
    if (old) {
      let previous: WasmEndpoint | null = null
      try {
        previous = await old
      } catch { /* it never bound: nothing to close */ }
      if (previous) {
        try {
          await previous.close()
        } catch (error) {
          logLate('closing the old endpoint failed, so it is abandoned', error)
        }
        try {
          previous.free?.()
        } catch (error) {
          logLate('freeing the old endpoint failed', error)
        }
      }
    }
    return createEndpoint(relay)
  })()
  endpointPromise = fresh
  fresh.catch(() => { if (endpointPromise === fresh) endpointPromise = null })
  return fresh
}

/**
 * The endpoint to dial `printerId` on. An explicit Bluetooth choice for a
 * printer this endpoint has already dialled, by any route, gets a fresh one,
 * so its first packets have no relay path to race on (KAN-2531); anything else
 * keeps the tab's endpoint, and other printers' sessions with it.
 */
export async function endpointForDial (relayUrl: string, printerId: string): Promise<WasmEndpoint> {
  const id = printerId.toLowerCase()
  // A redial on a working radio already has the intended path. Rebinding would destroy it.
  if (wantsBluetoothFor(id) && dialed.has(id) && !(bluetoothLinkUp(id) && bluetoothCarrying(id))) {
    // Closing the endpoint would cut a pairing or a setup in progress: not now.
    if (endpointBusy()) throw new Error(REBIND_BUSY_MESSAGE)
    const fresh = await freshBrowserEndpoint(relayUrl)
    dialed.add(id)
    // Every other printer's transport died with the old endpoint: have each dial again on the new one.
    notifyEndpointRebound(id)
    return fresh
  }
  const endpoint = await browserEndpoint(relayUrl)
  dialed.add(id)
  return endpoint
}

/** Forgets this browser's key, so the next sign-in starts from a new one. */
export function forgetBrowserKey () {
  memoryKey = null
  try {
    localStorage.removeItem(KEY_STORAGE)
  } catch { /* no storage */ }
  endpointPromise?.then(e => e.close()).catch(() => {})
  endpointPromise = null
}

/** A WebSocket-shaped object over a gateway WebSocket, for Fluidd's socket client. */
class IrohSocket implements PrinterSocket {
  readyState = 1
  private readonly listeners = new Map<string, Array<(event: any) => void>>()

  private readonly inner: WasmSocket

  /** On Bluetooth, for the trace. */
  private readonly radio: () => boolean

  constructor (inner: WasmSocket, radio: () => boolean = () => false) {
    this.inner = inner
    this.radio = radio
    this.pump()
  }

  send (data: string) {
    if (this.readyState !== 1) return
    if (this.radio()) bluetoothMessage('asked', data)
    this.inner.send(data).catch(error => this.fail(error))
  }

  close () {
    if (this.readyState >= 2) return
    this.readyState = 2
    this.inner.close().catch(() => {}).finally(() => this.closed(1000, ''))
  }

  addEventListener (type: string, listener: (event: any) => void) {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  private emit (type: string, event: any) {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }

  private async pump () {
    // Let the caller attach listeners before the first message.
    await Promise.resolve()
    for (;;) {
      let message: string | Uint8Array | null
      try {
        message = await this.inner.next()
      } catch (error) {
        this.fail(error)
        return
      }
      if (message === null) {
        this.closed(1000, '')
        return
      }
      const data = typeof message === 'string' ? message : new TextDecoder().decode(message)
      if (this.radio()) bluetoothMessage('heard', data)
      this.emit('message', { data })
    }
  }

  private fail (error: unknown) {
    if (this.readyState === 3) return
    this.emit('error', { error })
    this.closed(1006, String((error as Error)?.message ?? error))
  }

  private closed (code: number, reason: string) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close', { code, reason, wasClean: code === 1000 })
  }
}

/**
 * Headers that frame a request on the wire, which only the binding sets:
 * the length of the body it sends, and the hop-by-hop headers a client may
 * not choose (Fetch's forbidden request headers).
 */
const FRAMING_HEADERS = new Set([
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'te',
  'trailer',
  'upgrade'
])

/** One printer's gateway connection, shaped as Fluidd's `ManagedIrohRelay`. */
/** The error fetch rejects with when its signal aborts. */
function abortError (signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The request was aborted', 'AbortError')
}

/**
 * `sending`, or a rejection as soon as `signal` aborts. The binding has no
 * way to stop one request on a connection, so an aborted request's answer is
 * abandoned: the caller is free at once, and nothing reads what comes back.
 */
function untilAborted<T> (sending: Promise<T>, signal: AbortSignal | null | undefined): Promise<T> {
  if (!signal) return sending
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal))
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    sending.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

// Browsers end a multipart body with "--boundary--\r\n"; some runtimes
// (Node 20.19's undici) stop at "--boundary--". Moonraker's parser reads
// both, but the bytes sent should be the same wherever the page runs.
function closeMultipart (body: Uint8Array, type: string): Uint8Array {
  const boundary = /boundary=("?)([^";]+)\1/i.exec(type)?.[2]
  if (!boundary) return body
  const close = new TextEncoder().encode(`--${boundary}--`)
  if (body.length < close.length) return body
  const tail = body.subarray(body.length - close.length)
  if (!tail.every((b, n) => b === close[n])) return body
  const closed = new Uint8Array(body.length + 2)
  closed.set(body)
  closed.set([13, 10], body.length)
  return closed
}

export class IrohPrinter implements ManagedIrohRelay {
  private readonly printer: WasmPrinter
  private ended = false

  get closed () { return this.ended }

  /** False for a session on this network over WebTransport: no radio carries it, so no Bluetooth state applies (KAN-9628). */
  private readonly radio: boolean

  constructor (printer: WasmPrinter, options: { radio?: boolean } = {}) {
    this.printer = printer
    this.radio = options.radio !== false
  }

  private carryingBluetooth (): boolean {
    return this.radio && bluetoothCarrying(this.printer.printerId())
  }

  private assertRoute () {
    if (!this.radio) return
    const dropped = bluetoothDropped(this.printer.printerId())
    if (dropped) throw new Error(`Bluetooth dropped: ${dropped} Reconnect, or choose how to connect.`)
  }

  async fetch (path: string, init?: RequestInit, progress?: UploadProgress, sending?: () => void): Promise<Response> {
    this.assertRoute()
    const signal = init?.signal
    if (signal?.aborted) throw abortError(signal)
    const method = (init?.method ?? 'GET').toUpperCase()
    const upload = method === 'POST' && path.split('?')[0] === '/server/files/upload'
    if (upload && this.carryingBluetooth()) assertBluetoothUploadSize(init?.body)
    const headers: string[] = []
    const source = new Headers(init?.headers ?? {})
    source.forEach((value, name) => {
      // The gateway sets its own host and credentials, and the binding
      // frames the body it is given: a caller's own framing headers would
      // describe another body, or make the request ambiguous, which the
      // gateway refuses.
      if (name === 'host' || name === 'authorization' || FRAMING_HEADERS.has(name)) return
      headers.push(name, value)
    })
    let body = new Uint8Array()
    if (init?.body !== undefined && init.body !== null) {
      // Encoded once: every encoding of a FormData picks a new boundary, so
      // the bytes and the type must come from the same Response.
      const encoded = new Response(init.body as BodyInit)
      body = new Uint8Array(await encoded.arrayBuffer())
      if (init.body instanceof FormData) {
        // A multipart body's boundary lives in the type Response computed.
        const type = encoded.headers.get('content-type')
        if (type) {
          const i = headers.findIndex((h, n) => n % 2 === 0 && h.toLowerCase() === 'content-type')
          if (i >= 0) headers.splice(i, 2)
          headers.push('content-type', type)
          body = closeMultipart(body, type)
        }
      } else if (typeof init.body === 'string' && !source.has('content-type')) {
        headers.push('content-type', 'application/json')
      }
    }
    // Aborted while the body was read: nothing is sent.
    if (signal?.aborted) throw abortError(signal)
    const overBluetooth = upload && this.carryingBluetooth()
    if (overBluetooth) assertBluetoothUploadSize(init?.body, body.length)
    if (overBluetooth) {
      const size = bluetoothUploadFileSize(init?.body, body.length)
      if (isLongBluetoothUpload(size)) EventBus.$emit(bluetoothLargeFileMessage(size), { type: 'warning', timeout: 12000 })
    }
    sending?.()
    const send = (report?: UploadProgress) => this.printer.fetchWithProgress
      ? this.printer.fetchWithProgress(method, path, headers, body, report)
      : this.printer.fetch(method, path, headers, body)
    // Over Bluetooth the radio says how far it is, not the connection that has taken the whole file at once.
    const overRadio = async (report: UploadProgress) => {
      const end = followRadio(body.length, () => bluetoothBytesOut(this.printer.printerId()), report)
      try {
        return await send(end ? undefined : report)
      } finally {
        end?.()
      }
    }
    const work = overBluetooth
      ? watchBluetoothUpload(overRadio, progress, () => { this.ended = true; this.printer.close() }, signal)
      : send(progress)
    const answer = await untilAborted(work, signal)
    if (this.carryingBluetooth()) bluetoothWeight('answered', `${method} ${path}`, answer.body.length)
    const responseHeaders = new Headers()
    for (let i = 0; i + 1 < answer.headers.length; i += 2) {
      try {
        responseHeaders.append(answer.headers[i], answer.headers[i + 1])
      } catch { /* a header the browser refuses to hold */ }
    }
    const nullBody = answer.status === 204 || answer.status === 304
    return new Response(nullBody ? null : answer.body, { status: answer.status, headers: responseHeaders })
  }

  async openWebSocket (path: string): Promise<PrinterSocket> {
    this.assertRoute()
    return new IrohSocket(await this.printer.openWebSocket(path), () => this.carryingBluetooth())
  }

  close () {
    this.ended = true
    this.printer.close()
  }
}

/** A first try over Bluetooth that took longer than this is the only one: the open itself has 30 s. */
const SECOND_TRY_WITHIN_MS = 12_000
/** The pause before the second. */
export const SECOND_TRY_PAUSE_MS = 1_000

/**
 * Dials `printerId`. When the person asked to open it over Bluetooth
 * (`useBluetoothFor`), the link comes up first, and Iroh then has the radio
 * as a path as well as the relay: for a printer with no Wi-Fi, the only one.
 *
 * A first radio connection can fail for no reason that lasts (KAN-13413), so a press gets one more try by itself, on a
 * link of its own. Not where the printer gave an answer: it refused this browser, is taken (asked twice already), or is
 * still starting. Nothing but the dial is repeated: no request has gone out yet.
 */
export async function dialPrinter (endpoint: WasmEndpoint, printerId: string): Promise<WasmPrinter> {
  // A route that dropped waits for the person: no try of its own, and no second one.
  const dropped = bluetoothDropped(printerId)
  if (dropped) throw new Error(`Bluetooth dropped: ${dropped} Reconnect, or choose how to connect.`)
  const started = Date.now()
  const answered = (error: unknown) => bluetoothHungUp(error) || printerNotReady(error) || requestRefused(error) || !!pairableRefusal(error) ||
    // The person turned away from it (approval.ts).
    (error as Error)?.message === 'Cancelled'
  try {
    return await dialOnce(endpoint, printerId)
  } catch (error) {
    if (!wantsBluetoothFor(printerId)) throw error
    if (answered(error) || Date.now() - started > SECOND_TRY_WITHIN_MS || !takeSecondTry(printerId)) throw saidPlainly(printerId, error)
    bluetoothStep('opening it', `FAILED ${errorWords(error)}; once more in ${SECOND_TRY_PAUSE_MS} ms`)
    await releaseBluetoothLink(printerId)
    reconnectBluetooth(printerId)
    await new Promise(resolve => setTimeout(resolve, SECOND_TRY_PAUSE_MS))
    if (!wantsBluetoothFor(printerId)) throw saidPlainly(printerId, error)
    return await dialOnce(endpoint, printerId).catch((again: unknown) => { throw saidPlainly(printerId, again) })
  }
}

/** The radio connection itself did not come up. */
class RadioFailed extends Error {
  readonly why: unknown
  constructor (why: unknown) {
    super(`Couldn't reach the printer over Bluetooth: ${(why as Error)?.message ?? why}`)
    this.why = why
  }
}

/** What the person is told of a dial over Bluetooth that failed for good, with the route marked as dropped. */
function saidPlainly (printerId: string, error: unknown): unknown {
  if (!(error instanceof RadioFailed) && !bluetoothHungUp(error) && !printerNotReady(error)) return error
  // KAN-12957: a printer that is taken, or still starting, is not out of reach, and is not said to be.
  noteBluetoothDropped(printerId, error instanceof RadioFailed ? (error.why as Error).message : error.message)
  return new Error(error.message)
}

async function dialOnce (endpoint: WasmEndpoint, printerId: string): Promise<WasmPrinter> {
  let link
  try {
    link = await bluetoothRouteFor(endpoint, printerId)
    if (wantsBluetoothFor(printerId) && !link) throw new Error('Bluetooth is unavailable on this endpoint.')
  } catch (error) {
    throw bluetoothHungUp(error) || printerNotReady(error) ? error : new RadioFailed(error)
  }
  // KAN-7616: no Bluetooth choice and no session or link for Muon3D: there is no route left to dial, and the relay
  // is never tried for it.
  if (!wantsBluetoothFor(printerId) && !cloudRouteOpen(printerId)) throw new Error(NO_CLOUD_ROUTE)
  // An explicit Bluetooth choice is held as the route: "auto" includes the relay, which offline stalls.
  // Auto could select the still-live radio again after a cloud switch.
  const route = wantsBluetoothFor(printerId) ? 'bluetooth' : backgroundBluetoothFor(printerId) ? 'cloud' : undefined
  const dial = async () => await connectWithApproval(endpoint, printerId, 'Muon3D Control', route) ?? await (route ? endpoint.connect(printerId, route) : endpoint.connect(printerId))
  const printer = await (link ? bluetoothTimed('secure connection to the printer', dial()) : dial())
  if (link) {
    if (!link.isOpen()) {
      printer.close?.()
      throw new Error('Bluetooth dropped while connecting. Reconnect, or choose how to connect.')
    }
    // Once: the link closing and an endpoint replace can both end this session.
    let closedOnce = false
    const closeOnce = () => {
      if (closedOnce) return
      closedOnce = true
      try {
        printer.close?.()
      } catch { /* already closed */ }
    }
    link.closed.then(closeOnce, closeOnce)
    if (route === 'bluetooth') ConnectTiming.authenticated(link, printerId)
  }
  return printer
}

/**
 * Whether this page can open a printer over WebTransport (KAN-9628): the browser has it and the vendored muon-link-web
 * has `PrinterSession.connectWebTransport`. A build without that function (the one vendored before the route) says no,
 * and the route is skipped.
 */
export async function webTransportAvailable (): Promise<boolean> {
  if (typeof window === 'undefined' || !('WebTransport' in window)) return false
  try {
    return typeof (await loadWasm()).PrinterSession?.connectWebTransport === 'function'
  } catch {
    return false
  }
}

/** One WebTransport session to a printer, in the adapter the relay path uses. Rejects "wt: ..." when it cannot be set up. */
export async function dialWebTransport (url: string, certHashes: string[], printerId: string): Promise<ManagedIrohRelay> {
  const session = (await loadWasm()).PrinterSession
  if (typeof session?.connectWebTransport !== 'function') throw new Error('wt: unsupported')
  return new IrohPrinter(await session.connectWebTransport(url, certHashes, printerId), { radio: false })
}

/**
 * One POST over one named route, on a connection of its own that is hung up afterwards: an emergency stop goes beside
 * whatever route the page holds, and changes nothing about it (KAN-12607). The tab's endpoint is used as it is, never
 * replaced, and nobody is asked to approve this browser. Hanging up on abort drops what was not delivered.
 */
export async function postOnce (relayUrl: string, printerId: string, route: 'bluetooth' | 'cloud', path: string, signal: AbortSignal, sending?: () => void, needless?: () => boolean): Promise<Response> {
  const endpoint = await (endpointPromise ?? browserEndpoint(relayUrl))
  if (signal.aborted) throw abortError(signal)
  dialed.add(printerId.toLowerCase())
  const printer = await endpoint.connect(printerId, route)
  const hangUp = () => {
    try {
      printer.close()
    } catch { /* already closed */ }
  }
  signal.addEventListener('abort', hangUp, { once: true })
  try {
    if (signal.aborted) throw abortError(signal)
    // Confirmed by another way while this one was connecting.
    if (needless?.()) throw new Error('already confirmed')
    sending?.()
    const answer = await untilAborted(printer.fetch('POST', path, [], new Uint8Array()), signal)
    return new Response(answer.status === 204 ? null : answer.body, { status: answer.status })
  } finally {
    signal.removeEventListener('abort', hangUp)
    hangUp()
  }
}

/** Fluidd's `ManagedIrohEndpoint`: dials the printer the handoff names. */
export function managedEndpointFactory (): Promise<ManagedIrohEndpoint> {
  return Promise.resolve({
    async openRelay (session: AuthorizedManagedRelaySession) {
      const endpoint = await endpointForDial(session.relayUrl, session.printerId)
      try {
        return new IrohPrinter(await dialPrinter(endpoint, session.printerId))
      } catch (error) {
        throw pinnedBluetoothError(error)
      }
    },
    close () {}
  })
}
