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
import { consola } from 'consola'
import { applyState, driverToken, keepDriverToken, setConnection, setLocal, setupState, undecidedExpired, type SetupGate } from './state'
import { compareWithPrinter, type Compared, type CompareOptions } from './compare'
import { thisDevice } from './device'
import { holdsSetup } from './screen'
import { carriesSecret, plainAddress, PLAIN_NO_SECRETS } from '@/services/printer-credentials'
import { unencrypted } from '@/services/wifi/plain-send'
import { isUndecidedState, settleIntervalFor } from './types'
import type { NetworksResult, SetupError, SetupOptions, SetupResult, SetupState, StepId } from './types'

export const SETUP_PATH = '/server/muon/setup'
/** The printer's own address on its hotspot, ap0. */
export const HOTSPOT_ADDRESS = '10.42.0.1'

export const RECONNECT_INTERVAL_MS = 1000
export const POLL_INTERVAL_MS = 2000
export const WRITE_TIMEOUT_MS = 10000
export const DRIVER_RENEW_INTERVAL_MS = 10000
/** Networks are scanned synchronously on the printer, capped at 15 s (02 §5.5). */
export const SCAN_TIMEOUT_MS = 20000
/** How long the emergency stop waits for its answer before it is sent again, and how often it is sent. */
const STOP_TIMEOUT_MS = 3000
const STOP_TRIES = 3
/** While somebody at the printer is asked about this page: how often it says that it still waits. */
export const ASK_AGAIN_MS = 3000
/** A hung token fetch would otherwise stretch the 1 s reconnect to the write timeout. */
export const ONESHOT_TIMEOUT_MS = 2000

/** Moonraker refused the request itself: 400, 403 or 415 (02 §5). */
export class SetupHttpError extends Error {
  readonly status: number

  constructor (status: number, message: string) {
    super(message)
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
  /**
   * Asks the printer to let this page set it up, or says that it still does. It comes before every other write: the printer
   * then knows the page by its token, whichever way it comes from next. What keeps it from saying yes is `setupState.gate`.
   */
  claimDriver (): Promise<SetupResult | null>;
  /** Lets go of the set-up. A page that has set nothing yet leaves the printer as it was, for any other device. */
  release (): Promise<void>;
  /** The characters to compare with the printer's screen. */
  compare (ends?: CompareOptions['ends']): Promise<Compared>;
  /** The emergency stop, on the way this page has. Resolves to whether the printer said it stopped. */
  stopPrinter (): Promise<boolean>;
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
  let askTimer: ReturnType<typeof setTimeout> | null = null
  let polling = false
  let codeAskedAt = 0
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
        throw new SetupHttpError(response.status, message)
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
      wantLinkCode()
      return state
    } catch (error) {
      // The printer answered but has no muon_setup: firmware from before the
      // setup flow. Say so, rather than spinning on "Connecting".
      if (error instanceof SetupHttpError && error.status === 404) setupState.unavailable = true
      return null
    }
  }

  // One read at a time: over Bluetooth an answer can take longer than the pause between two. With a socket the printer
  // announces its changes, so it is asked only while there is no state to change: the rest of Control drops the state it
  // holds when it opens a printer, this one included.
  const poll = async () => {
    if (polling || (socketOpen && setupState.state)) return
    polling = true
    await get()
    polling = false
  }

  const startPolling = () => {
    if (pollTimer !== null) return
    pollTimer = setInterval(poll, POLL_INTERVAL_MS)
  }

  /** Only when the page is done with the printer. */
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
      wantLinkCode()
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
    const token = driverToken()
    const payload = {
      ...body,
      ...(opts.rev === false || 'rev' in body ? {} : { rev: setupState.state?.rev ?? 0 }),
      // Who is asking, with every write: a write without it makes the printer take up a page it cannot name.
      ...(fullPath.startsWith(`${SETUP_PATH}/`) ? { client_id: setupState.local.clientId, ...(token ? { driver_token: token } : {}) } : {})
    }
    // A secret goes to a plain address from an https page (KAN-12442) only as the Wi-Fi password the person was just
    // asked about (KAN-12698): that one request, with no sign-in and no redirect.
    let plain: RequestInit = {}
    if (!options.transport && carriesSecret(payload)) {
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
    noteGate(result?.error ?? null)
    return result
  }

  /** The printer says that this page may not set it up, and why. */
  const noteGate = (error: SetupError | null) => {
    if (!error) return
    const seconds = Number(error.detail?.expires_in ?? error.detail?.retry_in)
    const until = Number.isFinite(seconds) ? Date.now() + seconds * 1000 : null
    const kind: SetupGate['kind'] | null = error.code === 'held'
      ? 'held'
      : error.code === 'ask_at_printer'
        ? 'ask'
        : error.code === 'no_answer' || error.code === 'turned_away'
          ? error.code
          : error.code === 'busy' && error.detail?.op === 'ask' ? 'wait' : null
    if (!kind) return
    setupState.gate = { kind, until }
    if (setupState.local.claimed) setLocal({ claimed: false })
    // Somebody at the printer is asked, or will be: the page says that it is still there until there is an answer.
    if ((kind === 'ask' || kind === 'wait') && running && askTimer === null) {
      askTimer = setTimeout(() => {
        askTimer = null
        if (running && setupState.gate) claimDriver().catch(() => {})
      }, ASK_AGAIN_MS)
    }
  }

  const claimDriver = async () => {
    const result = await post('driver', { kind: driverKind, app_setup: 1, device: thisDevice() }, { rev: false })
    if (result?.driver_token) keepDriverToken(result.driver_token)
    if (result?.ok) {
      setupState.gate = null
      setLocal({ claimed: true, droveSetup: true })
    }
    return result
  }

  // While this page holds the driver and is on screen, it says so every 10 s.
  const renew = () => {
    if (!running || !visible() || !holdsSetup(setupState.state, setupState.local)) return
    claimDriver().catch(() => {})
  }

  /** The account link's code is in no read, only in an answer to the page that sets the printer up: ask for one. */
  const wantLinkCode = () => {
    const link = setupState.state?.steps?.remote?.link
    if (link?.phase !== 'code' || link.code || Date.now() - codeAskedAt < POLL_INTERVAL_MS) return
    codeAskedAt = Date.now()
    renew()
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
      if (askTimer !== null) clearTimeout(askTimer)
      askTimer = null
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

    async release () {
      if (!holdsSetup(setupState.state, setupState.local)) return
      setLocal({ claimed: false })
      await post('driver/release', {}, { rev: false }).catch(() => null)
    },

    compare (ends) {
      return compareWithPrinter({ ends, post: body => post('driver/compare', body, { rev: false }).catch(() => null) })
    },

    async stopPrinter () {
      // Sent again rather than waited for: a second stop does no harm, a lost one does.
      for (let sent = 0; sent < STOP_TRIES; sent++) {
        try {
          await request('/printer/emergency_stop', { method: 'POST' }, STOP_TIMEOUT_MS)
          return true
        } catch (error) {
          consola.debug('Emergency stop not confirmed', error)
        }
      }
      return false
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
