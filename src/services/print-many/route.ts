/**
 * Per-printer request routes and route resolution for sending a print to many
 * printers without switching Fluidd's selected printer.
 *
 * Route selection follows the connection rule:
 * 1. An explicit route the person chose is held (never silently falls back):
 *    - `deps.chosenRoute(entry)` when provided;
 *    - Fluidd's currently selected printer uses its own `$httpClient` (`selected`);
 *    - an entry on Bluetooth (`entry.route === 'bluetooth'` or `deps.wantsBluetooth`) uses Bluetooth only.
 * 2. Otherwise auto order: LAN (answering `lan` / `saved` address) > cloud (account printer) > Bluetooth.
 *
 * Every transport and probe is injected via `deps` so this module stays pure
 * (no Vuex store import, no implicit network calls).
 */
import type { AxiosRequestConfig, AxiosResponse } from 'axios'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTransport } from '@/services/managed-transport/types'
import type { HttpClient } from '@/services/slicer-bridge/adapter'

export type PrintRouteKind = 'selected' | 'lan' | 'cloud' | 'bluetooth'

export interface PrintRouteBody {
  bytes: Uint8Array | string;
  contentType: string;
}

export interface PrintRouteResponse {
  status: number;
  json: unknown;
}

export interface PrintRoute {
  kind: PrintRouteKind;
  request (
    method: 'GET' | 'POST',
    path: string,
    body?: PrintRouteBody,
    progress?: (sent: number, total: number | null) => void,
    timeoutMs?: number,
    signal?: AbortSignal
  ): Promise<PrintRouteResponse>;
}

/**
 * Minimal request shape exposed by a Bluetooth / Iroh gateway session
 * (matches `muon-ble/entry.ts`, `muon-ble/setup.ts`, and `WasmPrinter`).
 * Answers `{ status, body }` rather than a Fetch `Response`.
 */
export interface BleFetchSession {
  fetch (
    method: string,
    path: string,
    headers: string[],
    body: Uint8Array
  ): Promise<{ status: number, headers?: string[], body: Uint8Array }>;
  fetchWithProgress? (
    method: string,
    path: string,
    headers: string[],
    body: Uint8Array,
    progress?: (sent: number, total: number) => void
  ): Promise<{ status: number, headers?: string[], body: Uint8Array }>;
  isOpen? (): boolean;
}

export type RouteErrorKind = 'offline' | 'bluetooth-lost' | 'timeout' | 'cancelled'

export class RouteError extends Error {
  readonly kind: RouteErrorKind

  constructor (kind: RouteErrorKind, message: string) {
    super(message)
    this.name = 'RouteError'
    this.kind = kind
  }
}

export interface ResolveRouteDeps {
  /** Key of the printer Fluidd currently has selected, when known. */
  selectedKey?: string | null;
  /** Override for detecting whether `entry` is Fluidd's selected printer. */
  isSelected?: (entry: DirectoryEntry) => boolean;
  /** Explicit route chosen by the person for `entry`, if any. Held without fallback. */
  chosenRoute?: (entry: DirectoryEntry) => PrintRouteKind | null;
  /** True when the person explicitly chose Bluetooth for `printerId` (e.g. `wantsBluetoothFor`). */
  wantsBluetooth?: (printerId: string) => boolean;

  /** Route over Fluidd's `$httpClient` for the currently selected printer. */
  selectedRoute?: (entry: DirectoryEntry) => PrintRoute | Promise<PrintRoute>;

  /** Probes whether a candidate LAN `apiUrl` is answering. */
  probeLan?: (apiUrl: string, entry: DirectoryEntry) => boolean | Promise<boolean>;
  /** Direct LAN route for `apiUrl`. */
  lanRoute?: (apiUrl: string, entry: DirectoryEntry) => PrintRoute | Promise<PrintRoute>;

  /**
   * Shared cloud transport route for an account printer (typically wraps
   * `cloudPrinterConnection(printerId)` without ever closing it).
   */
  cloudRoute?: (printerId: string, entry: DirectoryEntry) => PrintRoute | null | Promise<PrintRoute | null>;

  /** Bluetooth route for `printerId` (e.g. opened via `bluetoothRouteFor`). */
  bluetoothRoute?: (printerId: string, entry: DirectoryEntry) => PrintRoute | null | Promise<PrintRoute | null>;
}

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/** Every answer as text and every status as an answer: callers inspect status directly. */
const RAW_AXIOS_CONFIG: AxiosRequestConfig = {
  responseType: 'text',
  transformResponse: [(data: unknown) => data],
  validateStatus: () => true
}

/**
 * Decodes a response body into parsed JSON when it is valid JSON, otherwise
 * returns the raw text string (so Moonraker / gateway error text survives for
 * `parsePrinterAnswer`), or `null` when empty.
 */
export function parseBodyJson (raw: unknown): unknown {
  if (raw === null || raw === undefined || raw === '') return null
  if (raw instanceof ArrayBuffer) return parseBodyJson(decoder.decode(new Uint8Array(raw)))
  if (raw instanceof Uint8Array) return parseBodyJson(decoder.decode(raw))
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    try {
      return JSON.parse(trimmed)
    } catch {
      return raw
    }
  }
  return raw
}

function toArrayBuffer (bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function toUint8Array (bytes: Uint8Array | string): Uint8Array {
  return typeof bytes === 'string' ? encoder.encode(bytes) : bytes
}

function joinApiUrl (baseUrl: string, path: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  return `${cleanBase}${cleanPath}`
}

function makeAbortError (): Error {
  const err = new Error('The request was aborted')
  err.name = 'AbortError'
  return err
}

function makeTimeoutError (timeoutMs: number): Error {
  const err = new Error(`The request timed out after ${timeoutMs} ms`)
  err.name = 'TimeoutError'
  return err
}

/**
 * Races `work` against an optional timeout and/or external `AbortSignal`,
 * cleaning up timers and listeners as soon as `work` settles.
 */
function raceRequest<T> (
  work: Promise<T>,
  timeoutMs?: number,
  signal?: AbortSignal
): Promise<T> {
  if (!signal && (!timeoutMs || timeoutMs <= 0)) return work
  return new Promise<T>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const finishResolve = (value: T) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }
    const finishReject = (reason: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      reject(reason)
    }
    const onAbort = () => finishReject(makeAbortError())

    if (signal?.aborted) {
      finishReject(makeAbortError())
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    if (timeoutMs && timeoutMs > 0) {
      const limitMs = timeoutMs
      timer = setTimeout(() => finishReject(makeTimeoutError(limitMs)), limitMs)
    }
    work.then(finishResolve, finishReject)
  })
}

/**
 * Combines an optional caller `AbortSignal` with a timeout controller for
 * `fetch`-based transports so the underlying request is aborted when either fires.
 */
function combineSignals (timeoutMs?: number, signal?: AbortSignal): {
  signal: AbortSignal | undefined;
  timedOut: () => boolean;
  cleanup: () => void;
} {
  const limitMs = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : 0
  if (limitMs === 0 && !signal) {
    return { signal: undefined, timedOut: () => false, cleanup: () => {} }
  }
  const controller = new AbortController()
  let didTimeout = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const onAbort = () => {
    if (!controller.signal.aborted) controller.abort(signal?.reason ?? makeAbortError())
  }
  if (signal?.aborted) {
    onAbort()
  } else {
    signal?.addEventListener('abort', onAbort, { once: true })
  }
  if (limitMs > 0 && !controller.signal.aborted) {
    timer = setTimeout(() => {
      didTimeout = true
      controller.abort(makeTimeoutError(limitMs))
    }, limitMs)
  }

  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    cleanup: () => {
      if (timer !== undefined) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }
}

export interface SelectedRouteOptions {
  /** Whether `$httpClient` reports upload progress (false over Iroh). Defaults to `true`. */
  reportsProgress?: () => boolean;
  /** Live check that `$httpClient` still targets this printer; throws `RouteError('offline', ...)` when false. */
  isSelected?: () => boolean;
}

/**
 * Route for the printer Fluidd currently has selected, using Fluidd's `$httpClient`.
 * Sends only `Content-Type` on uploads (never framing headers), matching `slicer-bridge/adapter.ts`.
 */
export function createSelectedRoute (
  http: HttpClient,
  options: SelectedRouteOptions = {}
): PrintRoute {
  const reportsProgress = options.reportsProgress ?? (() => true)
  const ensureSelected = () => {
    if (options.isSelected && !options.isSelected()) {
      throw new RouteError('offline', 'Selected printer changed')
    }
  }
  return {
    kind: 'selected',
    async request (method, path, body, progress, timeoutMs, signal) {
      if (signal?.aborted) throw makeAbortError()
      ensureSelected()
      const config: AxiosRequestConfig = {
        ...RAW_AXIOS_CONFIG,
        timeout: timeoutMs ?? 0,
        signal
      }
      let response: AxiosResponse<unknown>
      if (method === 'GET') {
        response = await raceRequest(http.get(path, config), timeoutMs, signal)
      } else {
        const total = body
          ? (typeof body.bytes === 'string' ? encoder.encode(body.bytes).byteLength : body.bytes.byteLength)
          : 0
        const counted = reportsProgress()
        if (progress && body && !counted) {
          progress(0, null)
        }
        const payload = body
          ? (body.bytes instanceof Uint8Array ? toArrayBuffer(body.bytes) : body.bytes)
          : undefined
        const postConfig: AxiosRequestConfig = {
          ...config,
          headers: body ? { 'Content-Type': body.contentType } : undefined,
          onUploadProgress: progress && counted
            ? (event) => {
                const knownTotal = event.total ?? (total > 0 ? total : null)
                const sent = knownTotal !== null ? Math.min(event.loaded, knownTotal) : event.loaded
                progress(sent, knownTotal)
              }
            : undefined
        }
        response = await raceRequest(http.post(path, payload, postConfig), timeoutMs, signal)
      }
      return { status: response.status, json: parseBodyJson(response.data) }
    }
  }
}

export interface LanRouteOptions {
  /** Custom `fetch` implementation (defaults to `globalThis.fetch`). */
  fetchImplementation?: typeof fetch;
  /** Optional `PrinterTransport` (e.g. `LocalPrinterTransport`) instead of plain `fetch`. */
  transport?: PrinterTransport;
}

/**
 * Direct LAN route to a printer's `apiUrl` via `LocalPrinterTransport` or `fetch`.
 */
export function createLanRoute (apiUrl: string, options: LanRouteOptions = {}): PrintRoute {
  return {
    kind: 'lan',
    async request (method, path, body, progress, timeoutMs, signal) {
      if (signal?.aborted) throw makeAbortError()
      const combined = combineSignals(timeoutMs, signal)
      try {
        const init: RequestInit = {
          method,
          signal: combined.signal
        }
        if (body) {
          init.headers = { 'Content-Type': body.contentType }
          init.body = body.bytes instanceof Uint8Array ? toArrayBuffer(body.bytes) : body.bytes
        }
        let response: Response
        if (options.transport) {
          const onProgress = progress
            ? (sent: number, total: number) => progress(sent, total)
            : undefined
          response = await raceRequest(options.transport.fetch(path, init, onProgress), timeoutMs, signal)
        } else {
          const fetchFn = options.fetchImplementation ?? globalThis.fetch.bind(globalThis)
          response = await raceRequest(fetchFn(joinApiUrl(apiUrl, path), init), timeoutMs, signal)
        }
        const text = await response.text()
        return { status: response.status, json: parseBodyJson(text) }
      } catch (err) {
        if (combined.timedOut()) throw makeTimeoutError(timeoutMs ?? 0)
        throw err
      } finally {
        combined.cleanup()
      }
    }
  }
}

/**
 * Cloud route wrapping an account printer's shared `PrinterTransport`
 * (`cloudPrinterConnection(printerId)`).
 *
 * IMPORTANT: Never closes `transport` because it is the shared status connection.
 */
export function createCloudRoute (transport: PrinterTransport): PrintRoute {
  return {
    kind: 'cloud',
    async request (method, path, body, progress, timeoutMs, signal) {
      if (signal?.aborted) throw makeAbortError()
      const combined = combineSignals(timeoutMs, signal)
      try {
        const init: RequestInit = {
          method,
          signal: combined.signal
        }
        if (body) {
          init.headers = { 'Content-Type': body.contentType }
          init.body = body.bytes instanceof Uint8Array ? toArrayBuffer(body.bytes) : body.bytes
        }
        const onProgress = progress
          ? (sent: number, total: number) => progress(sent, total)
          : undefined
        const response = await raceRequest(transport.fetch(path, init, onProgress), timeoutMs, signal)
        const text = await response.text()
        return { status: response.status, json: parseBodyJson(text) }
      } catch (err) {
        if (combined.timedOut()) throw makeTimeoutError(timeoutMs ?? 0)
        throw err
      } finally {
        combined.cleanup()
      }
    }
  }
}

/**
 * Bluetooth route wrapping a BLE session whose `fetch(method, path, headers, body)`
 * returns `{ status, body: Uint8Array }` rather than a Fetch `Response`.
 */
export function createBluetoothRoute (session: BleFetchSession): PrintRoute {
  return {
    kind: 'bluetooth',
    async request (method, path, body, progress, timeoutMs, signal) {
      if (signal?.aborted) throw makeAbortError()
      const headers = body ? ['content-type', body.contentType] : []
      const payload = body ? toUint8Array(body.bytes) : new Uint8Array(0)
      try {
        if (session.isOpen && !session.isOpen()) {
          throw new RouteError('bluetooth-lost', 'Bluetooth link lost')
        }
        const send = session.fetchWithProgress
          ? session.fetchWithProgress(
            method,
            path,
            headers,
            payload,
            progress ? (sent, total) => progress(sent, total) : undefined
          )
          : session.fetch(method, path, headers, payload)
        const answer = await raceRequest(send, timeoutMs, signal)
        return { status: answer.status, json: parseBodyJson(answer.body) }
      } catch (err) {
        if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
          throw err
        }
        if (err instanceof RouteError) throw err
        throw new RouteError('bluetooth-lost', 'Bluetooth link lost')
      }
    }
  }
}

/** Candidate LAN API URLs on `entry`, in priority order (answering discovery first, then saved). */
export function lanCandidates (entry: DirectoryEntry): string[] {
  const urls: string[] = []
  const seen = new Set<string>()
  const add = (url: string | undefined) => {
    const trimmed = url?.trim()
    if (!trimmed) return
    const key = trimmed.replace(/\/+$/, '').toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    urls.push(trimmed)
  }
  // Files never go by themselves to an address only the Wi-Fi search heard claimed (KAN-12770).
  add(entry.lan?.searched ? undefined : entry.lan?.apiUrl)
  for (const saved of entry.saved) {
    add(saved.apiUrl)
  }
  return urls
}

function printerIdOf (entry: DirectoryEntry): string | null {
  return entry.endpointId ?? entry.cloud?.id ?? entry.nearby?.endpointId ?? null
}

function entryIsSelected (entry: DirectoryEntry, deps: ResolveRouteDeps): boolean {
  if (deps.isSelected) return deps.isSelected(entry)
  if (deps.selectedKey !== undefined) {
    return deps.selectedKey !== null && entry.key === deps.selectedKey
  }
  return entry.active !== null
}

async function resolveExplicitRoute (
  kind: PrintRouteKind,
  entry: DirectoryEntry,
  deps: ResolveRouteDeps
): Promise<PrintRoute> {
  if (kind === 'selected') {
    if (!deps.selectedRoute) throw new RouteError('offline', "Printer isn't reachable")
    return deps.selectedRoute(entry)
  }
  if (kind === 'bluetooth') {
    const id = printerIdOf(entry)
    if (!id || !deps.bluetoothRoute) throw new RouteError('bluetooth-lost', 'Bluetooth link lost')
    const ble = await deps.bluetoothRoute(id, entry)
    if (!ble) throw new RouteError('bluetooth-lost', 'Bluetooth link lost')
    return ble
  }
  if (kind === 'lan') {
    const urls = lanCandidates(entry)
    if (!urls.length || !deps.lanRoute) throw new RouteError('offline', "Printer isn't reachable")
    return deps.lanRoute(urls[0], entry)
  }
  // Explicit cloud
  const cloudId = entry.cloud?.id ?? entry.endpointId
  if (!cloudId || !deps.cloudRoute) throw new RouteError('offline', "Printer isn't reachable")
  const cloud = await deps.cloudRoute(cloudId, entry)
  if (!cloud) throw new RouteError('offline', "Printer isn't reachable")
  return cloud
}

/**
 * Picks a `PrintRoute` for `entry` following Jack's connection rule:
 *
 * 1. Explicit route held (never silently falls back):
 *    - `deps.chosenRoute(entry)` if non-null;
 *    - Fluidd's selected printer (`isSelected`) uses `selectedRoute` (`$httpClient`);
 *    - `entry.route === 'bluetooth'` or `deps.wantsBluetooth(printerId)` uses Bluetooth only.
 * 2. Auto order:
 *    - LAN (answering `entry.lan` / `entry.saved` address)
 *    - > cloud (account printer)
 *    - > Bluetooth (nearby printer)
 */
export async function resolveRoute (
  entry: DirectoryEntry,
  deps: ResolveRouteDeps
): Promise<PrintRoute> {
  const chosen = deps.chosenRoute?.(entry) ?? null
  if (chosen) {
    return resolveExplicitRoute(chosen, entry, deps)
  }

  // The printer Fluidd currently has selected uses its own $httpClient.
  if (entryIsSelected(entry, deps) && deps.selectedRoute) {
    return deps.selectedRoute(entry)
  }

  // Explicit Bluetooth choice is held — never fall back to LAN or cloud.
  const id = printerIdOf(entry)
  const explicitBluetooth = entry.route === 'bluetooth' || (!!id && deps.wantsBluetooth?.(id) === true)
  if (explicitBluetooth) {
    return resolveExplicitRoute('bluetooth', entry, deps)
  }

  // Auto 1: LAN (saved / lan address answering).
  const urls = lanCandidates(entry)
  if (urls.length > 0 && deps.lanRoute) {
    if (deps.probeLan) {
      for (const apiUrl of urls) {
        let answering = false
        try {
          answering = await deps.probeLan(apiUrl, entry)
        } catch {
          answering = false
        }
        if (answering) return deps.lanRoute(apiUrl, entry)
      }
    } else if (entry.lan?.apiUrl?.trim() && !entry.lan.searched) {
      // Discovery already heard this printer answering on LAN.
      return deps.lanRoute(urls[0], entry)
    } else if (!entry.cloud) {
      // Pure browser-saved local printer with no cloud route.
      return deps.lanRoute(urls[0], entry)
    }
  }

  // Auto 2: Cloud (account printer).
  const cloudOnlyOfflineNearby = entry.cloud?.online === false && entry.health === 'nearby' && !!deps.bluetoothRoute
  if (entry.cloud && deps.cloudRoute && !cloudOnlyOfflineNearby) {
    const cloud = await deps.cloudRoute(entry.cloud.id, entry)
    if (cloud) return cloud
  }

  // Auto 3: Bluetooth (nearby printer).
  if (id && entry.nearby && deps.bluetoothRoute) {
    const ble = await deps.bluetoothRoute(id, entry)
    if (ble) return ble
  }

  // Final fallback: saved LAN address if cloud was unavailable and probeLan was omitted.
  if (urls.length > 0 && deps.lanRoute && !deps.probeLan) {
    return deps.lanRoute(urls[0], entry)
  }

  throw new RouteError('offline', "Printer isn't reachable")
}
