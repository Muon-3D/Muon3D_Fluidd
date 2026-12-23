/**
 * The `/setup` page's own line to `muon_setup` (05-phone-setup-page.md §4).
 *
 * It is independent of Fluidd's socket, store and init on purpose: the page
 * must paint and keep working inside a captive-portal window, across the
 * hotspot dropping while the printer sets its region and changes channel. It
 * talks only to the origin that served it.
 *
 * Or, from the hosted page, to a new printer over Bluetooth (ADR 0032 D7,
 * KAN-436): then every request goes through the Iroh session (`transport`),
 * and there is no websocket, because muon-link serves a setup session the
 * setup routes only. The state is read every 2 s instead, which also keeps
 * the Bluetooth code on the printer's screen.
 */
import { applyState, setConnection, setLocal, setupState, undecidedExpired, type Refusal } from './state'
import { thisDevice } from './device'
import { carriesSecret, plainAddress, PLAIN_NO_SECRETS } from '@/services/printer-credentials'
import { unencrypted } from '@/services/wifi/plain-send'
import { hasAppSetup, isUndecidedState, settleIntervalFor } from './types'
import type { NetworksResult, SetupError, SetupLive, SetupOptions, SetupResult, SetupState, StepId } from './types'

export const SETUP_PATH = '/server/muon/setup'
/** The printer's own address on its hotspot, ap0. */
export const HOTSPOT_ADDRESS = '10.42.0.1'

export const RECONNECT_INTERVAL_MS = 1000
export const POLL_INTERVAL_MS = 2000
export const WRITE_TIMEOUT_MS = 10000
export const DRIVER_RENEW_INTERVAL_MS = 10000
/** Networks are scanned synchronously on the printer, capped at 15 s (02 §5.5). */
export const SCAN_TIMEOUT_MS = 20000
/** A hung token fetch would otherwise stretch the 1 s reconnect to the write timeout. */
export const ONESHOT_TIMEOUT_MS = 2000

/** Moonraker refused the request itself: 400, 403 or 415 (02 §5). */
export class SetupHttpError extends Error {
  readonly status: number
  /** The printer's fixed code for why, where it gives one (`nobody_pressed_yet`). */
  readonly reason: string

  constructor (status: number, message: string, reason = '') {
    super(message)
    this.reason = reason
    this.name = 'SetupHttpError'
    this.status = status
  }
}

export interface PostOptions {
  timeoutMs?: number;
  rev?: boolean;
  /** The person was just asked, and said to send this one Wi-Fi password without encryption (KAN-12698). */
  plainConfirmed?: boolean;
}

export interface SetupClient {
  start (): void;
  stop (): void;
  get (): Promise<SetupState | null>;
  /**
   * Writes to `muon_setup`. `path` is relative to /server/muon/setup, or a
   * full path. The body carries the current `rev` unless `rev: false`.
   * Resolves to null when the write got no answer; that is not a failure,
   * and the next state settles it (see `setupState.lostWrite`).
   */
  post (path: string, body?: Record<string, unknown>, opts?: PostOptions): Promise<SetupResult | null>;
  /** Whether what this client sends is readable on the network: ask before a Wi-Fi password goes (KAN-12698). */
  sendsPlain (): boolean;
  claimDriver (): Promise<SetupResult | null>;
  /**
   * The emergency stop. Never gated, whatever this page is in the set-up, and
   * sent at once. Whether the printer took it.
   */
  emergencyStop (): Promise<boolean>;
  /** Tells the printer's screen what this page is doing: at once, at most five a second, always the last one. */
  sendLive (live: SetupLive | null): void;
  /**
   * The owner's clock and time zone (02 §5.4). Only the hotspot and Bluetooth
   * callers may post it; a refusal is not an error here.
   */
  postClock (): Promise<SetupResult | null>;
  networks (rescan: boolean): Promise<NetworksResult>;
  options (country?: string): Promise<SetupOptions>;
  uploadCaCert (file: File): Promise<{ ok: boolean, ca_cert_id?: string, error?: SetupError }>;
}

/** A printer reached some other way than this page's origin: the Iroh session. */
export interface SetupTransport {
  fetch (path: string, init?: RequestInit): Promise<Response>;
}

export interface SetupClientOptions {
  origin?: string;
  /** Send every request here instead of to `origin`. */
  transport?: SetupTransport;
  /** Over Bluetooth: no websocket, and the driver claims as `web` (stored as `bluetooth`). */
  overBluetooth?: boolean;
  href?: string;
  WebSocketImpl?: typeof WebSocket;
  fetchImpl?: typeof fetch;
  doc?: Document;
  version?: string;
}

const STEPS: StepId[] = ['language', 'network', 'name', 'update', 'remote', 'ready']

/** The step a write is about, so a lost write can be settled by the next state. */
const stepOf = (path: string, body: Record<string, unknown>): StepId | null => {
  const [first] = path.replace(`${SETUP_PATH}/`, '').replace(/^\//, '').split('/')
  if (first === 'skip' && typeof body.step === 'string') return body.step as StepId
  return (STEPS as string[]).includes(first) ? first as StepId : null
}

/** Moonraker wraps every HTTP answer in `{ result }`; the socket does not. */
const unwrap = <T>(json: unknown): T => (
  json && typeof json === 'object' && 'result' in json ? (json as { result: T }).result : json as T
)

/**
 * A transport's `fetch` as `window.fetch`, with the abort signal honoured:
 * the Iroh session's requests cannot be cancelled, so a timed-out request is
 * abandoned rather than awaited.
 */
const fetchThrough = (transport: SetupTransport, origin: string) =>
  (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input)
    const path = url.startsWith(origin) ? url.slice(origin.length) : url
    const { signal, ...rest } = init
    return new Promise<Response>((resolve, reject) => {
      const abort = () => reject(new DOMException('The request timed out.', 'AbortError'))
      if (signal?.aborted) return abort()
      signal?.addEventListener('abort', abort)
      transport.fetch(path, rest).then(resolve, reject).finally(() => signal?.removeEventListener('abort', abort))
    })
  }

/** Where requests go over a transport: never fetched, only stripped again. */
const TRANSPORT_ORIGIN = 'http://printer.invalid'

/** How long to wait when the printer names no time, in seconds. */
export const ASK_PAUSE_SECONDS = 60

/** What a claim's answer means for this page: a question, a No, or a pause. Times count from now, on this clock. */
export const refusalOf = (result: SetupResult): { refusal: Refusal | null, refusalUntil: number | null, turnedAwayId: string | null } => {
  const error = result.ok ? null : result.error
  const inSeconds = (value: unknown) => Date.now() + (typeof value === 'number' ? value : ASK_PAUSE_SECONDS) * 1000
  const none = { refusal: null, refusalUntil: null, turnedAwayId: null }
  if (error?.code === 'ask_at_printer') return { ...none, refusal: 'ask_at_printer', refusalUntil: inSeconds(error.detail?.expires_in) }
  if (error?.code === 'turned_away') return { ...none, refusal: 'turned_away', turnedAwayId: typeof error.detail?.id === 'string' ? error.detail.id : null }
  if (error?.code === 'no_answer') return { ...none, refusal: 'unanswered', refusalUntil: inSeconds(error.detail?.retry_in) }
  // In line behind another device's question: the claim goes again by itself.
  if (error?.code === 'busy' && error.detail?.op === 'ask') return { ...none, refusal: 'busy_ask' }
  return none
}

/** At most five a second. */
export const LIVE_INTERVAL_MS = 200

export const createSetupClient = (options: SetupClientOptions = {}): SetupClient => {
  const origin = options.origin ?? (options.transport ? TRANSPORT_ORIGIN : window.location.origin)
  const href = options.href ?? window.location.href
  const WebSocketImpl = options.WebSocketImpl ?? window.WebSocket
  const doFetch = options.transport
    ? fetchThrough(options.transport, origin)
    : options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => window.fetch(input, init))
  const doc = options.doc ?? document
  const version = options.version ?? `${import.meta.env.VERSION || '0.0.0'}`
  const overBluetooth = options.overBluetooth ?? false
  // Over Bluetooth, Moonraker stores any claim as `bluetooth` (Moonraker#30).
  const driverKind = !overBluetooth && new URL(origin).hostname === HOTSPOT_ADDRESS ? 'phone' : 'web'

  let running = false
  let socket: WebSocket | null = null
  let socketOpen = false
  let failedBeforeOpen = false
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  let renewTimer: ReturnType<typeof setInterval> | null = null
  let reconnectWaitsForVisible = false
  let rpcId = 0

  const visible = () => doc.visibilityState !== 'hidden'
  const sendsPlain = () => !options.transport && unencrypted(origin)

  const request = async (path: string, init: RequestInit = {}, timeoutMs = WRITE_TIMEOUT_MS) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await doFetch(`${origin}${path}`, { ...init, signal: controller.signal, cache: 'no-store' })
      const json = await response.json().catch(() => null)
      if (!response.ok) {
        const message = (json as { error?: { message?: string } } | null)?.error?.message ?? response.statusText
        throw new SetupHttpError(response.status, message, (json as { reason?: string } | null)?.reason ?? '')
      }
      return json
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * While the state is `pending`, `unknown` or unrecognised, asks again every
   * 2 s (5 s after a minute). `pending` may last 12 minutes, anything else 30 s;
   * then, with nothing held, it ends in the existing `unavailable` path. A
   * settled state already held is kept and the asking carries on quietly
   * (Aux restarting mid-setup): only a write that needs the state fails.
   */
  const settle = () => {
    const since = setupState.undecidedSince
    if (since === null || !running) return
    const now = Date.now()
    if (undecidedExpired(now) && !setupState.state) {
      setupState.unavailable = true
      return
    }
    if (settleTimer !== null) return
    settleTimer = setTimeout(() => {
      settleTimer = null
      get()
    }, settleIntervalFor(now - since))
  }

  const get = async (): Promise<SetupState | null> => {
    try {
      const state = unwrap<SetupState>(await request(SETUP_PATH))
      if (isUndecidedState(state)) {
        applyState(state, { fromGet: true })
        settle()
        return null
      }
      // A GET answer replaces the held state whatever its rev (02 §6).
      applyState(state, { fromGet: true })
      return state
    } catch (error) {
      // The printer answered but has no muon_setup: firmware from before the
      // setup flow. Say so, rather than spinning on "Connecting".
      if (error instanceof SetupHttpError && error.status === 404) setupState.unavailable = true
      return null
    }
  }

  const startPolling = () => {
    if (pollTimer !== null) return
    pollTimer = setInterval(() => { if (!socketOpen) get() }, POLL_INTERVAL_MS)
  }

  const stopPolling = () => {
    if (pollTimer !== null) clearInterval(pollTimer)
    pollTimer = null
  }

  const oneshotToken = async (): Promise<string | null> => {
    try {
      const token = unwrap<unknown>(await request('/access/oneshot_token', {}, ONESHOT_TIMEOUT_MS))
      return typeof token === 'string' ? token : null
    } catch {
      return null
    }
  }

  const scheduleReconnect = () => {
    if (!running || reconnectTimer !== null) return
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (!visible()) {
        reconnectWaitsForVisible = true
        return
      }
      openSocket()
    }, RECONNECT_INTERVAL_MS)
  }

  const onSocketLost = (lost: WebSocket) => {
    if (socket !== lost) return
    if (!socketOpen) failedBeforeOpen = true
    socket = null
    socketOpen = false
    if (!running) return
    setConnection('reconnecting')
    startPolling()
    scheduleReconnect()
  }

  const onMessage = (event: MessageEvent) => {
    let message: { method?: string, params?: unknown[], id?: number, error?: { code?: number } }
    try {
      message = JSON.parse(typeof event.data === 'string' ? event.data : '')
    } catch {
      return
    }
    if (message.method === 'notify_muon_setup_changed' && Array.isArray(message.params)) {
      applyState(message.params[0] as SetupState)
      settle()
    } else if (message.error?.code === 401) {
      // Not a trusted client after all: retry with a one-shot token.
      failedBeforeOpen = true
      socket?.close()
    }
  }

  const openSocket = async () => {
    if (!running || socket || overBluetooth) return
    // A socket that never opened may have been refused for want of a token.
    const token = failedBeforeOpen && !plainAddress(origin) ? await oneshotToken() : null
    if (!running || socket) return
    const url = `${origin.replace(/^http/, 'ws')}/websocket${token ? `?token=${encodeURIComponent(token)}` : ''}`
    let ws: WebSocket
    try {
      ws = new WebSocketImpl(url)
    } catch {
      scheduleReconnect()
      return
    }
    socket = ws
    ws.onopen = () => {
      if (socket !== ws) return
      socketOpen = true
      failedBeforeOpen = false
      setConnection('connected')
      stopPolling()
      ws.send(JSON.stringify({
        jsonrpc: '2.0',
        method: 'server.connection.identify',
        params: { client_name: 'muon-setup', version, type: 'web', url: href },
        id: ++rpcId
      }))
      // Whatever changed while the page could not hear the printer.
      get()
    }
    ws.onmessage = onMessage
    ws.onclose = () => onSocketLost(ws)
    ws.onerror = () => onSocketLost(ws)
  }

  const post = async (
    path: string,
    body: Record<string, unknown> = {},
    opts: PostOptions = {}
  ): Promise<SetupResult | null> => {
    const fullPath = path.startsWith('/') ? path : `${SETUP_PATH}/${path}`
    // The printer stopped giving a usable state while this one is held: the
    // held state may be stale, so don't write over it (KAN-1504).
    if (undecidedExpired()) throw new SetupHttpError(503, 'The printer is not answering its setup yet.')
    const stamped = opts.rev === false || 'rev' in body
      ? body
      : { ...body, rev: setupState.state?.rev ?? 0 }
    // A printer with `app_setup` knows the one setting it up by this, on every write.
    const token = hasAppSetup(setupState.state) ? setupState.local.driverToken : null
    const payload = token && fullPath.startsWith(`${SETUP_PATH}/`) ? { ...stamped, driver_token: token } : stamped
    // A secret goes to a plain address from an https page (KAN-12442) only as the Wi-Fi password the person was just
    // asked about (KAN-12698): that one request, with no sign-in and no redirect.
    let plain: RequestInit = {}
    // The set-up token is not such a secret: it only says which page this is, and every write carries it.
    if (!options.transport && carriesSecret(stamped)) {
      const confirmed = !!opts.plainConfirmed && fullPath === `${SETUP_PATH}/network`
      if (plainAddress(origin) && !confirmed) throw new SetupHttpError(403, PLAIN_NO_SECRETS)
      if (confirmed && sendsPlain()) plain = { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }
    }
    let json: unknown
    try {
      json = await request(fullPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        ...plain
      }, opts.timeoutMs ?? WRITE_TIMEOUT_MS)
    } catch (error) {
      if (error instanceof SetupHttpError) throw error
      // No answer. Not a failure: wait for the state to say what happened.
      setupState.lostWrite = { step: stepOf(fullPath, body), failed: false }
      get()
      return null
    }
    const result = unwrap<SetupResult>(json)
    if (result?.state) applyState(result.state)
    return result
  }

  let liveNext: { value: SetupLive | null } | null = null
  let liveTimer: ReturnType<typeof setTimeout> | null = null

  const flushLive = () => {
    liveTimer = null
    const token = hasAppSetup(setupState.state) ? setupState.local.driverToken : null
    if (!liveNext || !token) return
    const live = liveNext.value
    liveNext = null
    liveTimer = setTimeout(flushLive, LIVE_INTERVAL_MS)
    // A mirror for the printer's screen: it is never retried and nothing waits for it.
    request(`${SETUP_PATH}/driver/live`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driver_token: token, live })
    }).catch(() => undefined)
  }

  const claimDriver = async () => {
    const claim = { kind: driverKind, client_id: setupState.local.clientId }
    // An older printer gets exactly what it always got.
    if (!hasAppSetup(setupState.state)) return post('driver', claim)
    const result = await post('driver', { ...claim, device: thisDevice(), app_setup: 1 })
    if (!result) return result
    setLocal({
      ...refusalOf(result),
      // Also from `ask_at_printer`: it is what counts once somebody at the printer lets this page in.
      ...(result.driver_token ? { driverToken: result.driver_token } : {})
    })
    return result
  }

  // While this page holds the driver and is on screen, it says so every 10 s.
  const renew = () => {
    if (!running || !visible()) return
    if (setupState.state?.driver?.client_id !== setupState.local.clientId) return
    claimDriver().catch(() => {})
  }

  const onVisibilityChange = () => {
    if (!visible()) return
    if (reconnectWaitsForVisible) {
      reconnectWaitsForVisible = false
      openSocket()
    }
    renew()
  }

  return {
    start () {
      if (running) return
      running = true
      setConnection('connecting')
      startPolling()
      get()
      openSocket()
      renewTimer = setInterval(renew, DRIVER_RENEW_INTERVAL_MS)
      doc.addEventListener('visibilitychange', onVisibilityChange)
    },

    stop () {
      running = false
      stopPolling()
      if (reconnectTimer !== null) clearTimeout(reconnectTimer)
      if (settleTimer !== null) clearTimeout(settleTimer)
      settleTimer = null
      if (renewTimer !== null) clearInterval(renewTimer)
      reconnectTimer = null
      renewTimer = null
      doc.removeEventListener('visibilitychange', onVisibilityChange)
      const ws = socket
      socket = null
      socketOpen = false
      ws?.close()
    },

    get,
    post,
    sendsPlain,
    claimDriver,

    sendLive (live) {
      liveNext = { value: live }
      if (liveTimer === null) flushLive()
    },

    async emergencyStop () {
      try {
        await request('/printer/emergency_stop', { method: 'POST' })
        return true
      } catch {
        return false
      }
    },

    postClock () {
      let tz: string | undefined
      try {
        tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      } catch { /* no Intl time zones */ }
      return post('clock', { epoch_ms: Date.now(), ...(tz ? { tz } : {}) }, { rev: false }).catch(() => null)
    },

    async networks (rescan: boolean) {
      return unwrap<NetworksResult>(await request(`${SETUP_PATH}/networks?rescan=${rescan}`, {}, SCAN_TIMEOUT_MS))
    },

    async options (country?: string) {
      const suffix = country ? `?country=${encodeURIComponent(country)}` : ''
      return unwrap<SetupOptions>(await request(`${SETUP_PATH}/options${suffix}`))
    },

    async uploadCaCert (file: File) {
      const form = new FormData()
      form.append('file', file, file.name)
      return unwrap<{ ok: boolean, ca_cert_id?: string, error?: SetupError }>(
        await request(`${SETUP_PATH}/network/ca_cert`, { method: 'POST', body: form })
      )
    }
  }
}

let instance: SetupClient | null = null

/** The page's one client, made on first use. */
export const setupClient = (): SetupClient => {
  instance ??= createSetupClient()
  return instance
}
