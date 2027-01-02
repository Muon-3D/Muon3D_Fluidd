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
import { applyState, dropDriverToken, driverToken, keepDriverToken, setConnection, setLocal, setupState, undecidedExpired, type SetupGate } from './state'
import { compareWithPrinter, type Compared, type CompareOptions } from './compare'
import { printerIsReady } from './waiting'
import { setupAddressMessage } from './refused'
import { OWN_HOTSPOT } from '@/services/muon-cloud/private-address'
import { thisDevice } from './device'
import { holdsSetup } from './screen'
import { CONSOLE_ORIGINS } from '@/services/muon-cloud/api'
import type { StopAnswer, StopTarget, StopWay } from '@/services/control/emergency-stop'
import { carriesSecret, plainAddress, PLAIN_NO_SECRETS } from '@/services/printer-credentials'
import { unencrypted } from '@/services/wifi/plain-send'
import { COMPLETE_GRACE_MS, isUndecidedAt, isUndecidedState, saysCompleteTooEarly, settleIntervalFor } from './types'
import type { NetworksResult, SetupError, SetupOptions, SetupResult, SetupState, StepId } from './types'

export const SETUP_PATH = '/server/muon/setup'
/** The printer's own address on its hotspot, ap0. */
export const HOTSPOT_ADDRESS = OWN_HOTSPOT

export const RECONNECT_INTERVAL_MS = 1000
export const POLL_INTERVAL_MS = 2000
export const WRITE_TIMEOUT_MS = 10000
export const DRIVER_RENEW_INTERVAL_MS = 10000
/** Networks are scanned synchronously on the printer, capped at 15 s (02 §5.5). */
export const SCAN_TIMEOUT_MS = 20000
const STOP_PATH = '/printer/emergency_stop'
/** How long after its press is over a stop may still be taken before its connection is closed. */
const STOP_HELD_MS = 2000
/** While somebody at the printer is asked about this page: how often it says that it still waits. */
export const ASK_AGAIN_MS = 3000
/** A hung token fetch would otherwise stretch the 1 s reconnect to the write timeout. */
export const ONESHOT_TIMEOUT_MS = 2000

/** Moonraker refused the request itself: 400, 403 or 415 (02 §5). */
export class SetupHttpError extends Error {
  readonly status: number
  readonly wrongAddress: boolean

  constructor (status: number, message: string) {
    const advice = setupAddressMessage(message)
    super(advice ?? message)
    this.wrongAddress = !!advice
    this.name = 'SetupHttpError'
    this.status = status
  }
}

/** What something between this page and the printer answers when it cannot reach it. */
export const GATEWAY_STATUSES = [502, 503, 504]

export interface PostOptions {
  timeoutMs?: number;
  rev?: boolean;
  /** The person was just asked, and said to send this one Wi-Fi password without encryption (KAN-12698). */
  plainConfirmed?: boolean;
}

export interface SetupClient {
  /** Reads and stop are available while the page prepares the steps needed to claim. */
  start (canClaim?: () => boolean): void;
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
  /**
   * What the app's emergency stop (services/control/emergency-stop) is told: this printer, and this page's own connections
   * as additional ways. Null where this client has no printer: the website's own address is none.
   */
  stopTarget (name: string): StopTarget | null;
  /** Asks who is at this address now, so that a stop's answer from there can be proven. `suffix`: who is meant. */
  /** True where another printer answers at the address. */
  learnPrinter (suffix?: string, id?: string): Promise<boolean>;
  /** Whether a stop handed to a link may have arrived, with nothing to say so. */
  mayHaveStop (): boolean;
  /** The characters were compared: files the token this link was given. Until then it is held here only. */
  keepToken (): void;
  /** Drops the claim token this connection holds and stored. */
  forgetToken (): void;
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
  /** The printer's full id, where the caller knows it (the Bluetooth link's). */
  printerId?: string;
  /** Over Bluetooth: whether the characters were compared on this connection. Until then its answer proves nothing. */
  compared?: () => boolean;
  /** Closes the transport: for a stop that was never taken, so that it does not go later. */
  hangUp?: () => void;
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
  let canClaim: (() => boolean) | undefined
  let socket: WebSocket | null = null
  let socketOpen = false
  let failedBeforeOpen = false
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  let renewTimer: ReturnType<typeof setInterval> | null = null
  let askTimer: ReturnType<typeof setTimeout> | null = null
  let polling = false
  let generation = 0
  let codeAskedAt = 0
  let silence: ReturnType<typeof setTimeout> | null = null
  let rpcId = 0
  let printerId = options.printerId ?? ''
  /** Stops sent on this page's socket, waiting for their answer. */
  type Answered = (answer: StopAnswer) => void
  const stops = new Map<number, Answered>()
  /** The transport is closed, or given up: nothing more goes over it. */
  let gone = false
  const compared = () => options.compared?.() ?? true
  const knownId = () => compared() && printerId ? printerId : null
  /** Where this connection's claim token is filed. A link: under its proven id only. */
  const tokenName = () => options.transport
    ? options.printerId ? `link:${options.printerId.toLowerCase()}` : ''
    : `${origin || window.location.origin}|${setupState.state?.printer?.hostname || ''}`
  /** What the printer gave this very connection for its claim: it may go back the same way at once, and dies with it. */
  let given: string | undefined
  /** A stop was handed to the link and not turned back: it may have arrived, though nothing says so. */
  let mayHaveStop = false
  const dropStops = () => [...stops.values()].forEach(answer => answer('lost'))

  const visible = () => doc.visibilityState !== 'hidden'
  const sendsPlain = () => !options.transport && unencrypted(origin)

  const request = async (path: string, init: RequestInit = {}, timeoutMs = WRITE_TIMEOUT_MS) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      let response: Response
      try {
        response = await doFetch(`${origin}${path}`, { ...init, signal: controller.signal, cache: 'no-store' })
      } catch (error) {
        setupState.unreachable = true
        throw error
      }
      // A gateway's error is no answer of the printer's, and never its refusal.
      setupState.unreachable = GATEWAY_STATUSES.includes(response.status)
      if (setupState.unreachable) throw new Error('The printer can\'t be reached right now.')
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
    if (since === null || !running || !visible()) return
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

  let completeTimer: ReturnType<typeof setTimeout> | null = null
  let pendingComplete: SetupState | null = null
  let completeFrom: number | null = null
  const clearComplete = () => {
    if (completeTimer !== null) clearTimeout(completeTimer)
    completeTimer = null
    pendingComplete = null
    completeFrom = null
  }

  const receive = (state: SetupState, fromGet = false) => {
    // Older printers can say complete briefly while deciding. Keep the latest answer until the grace period ends.
    if (state && saysCompleteTooEarly(state)) {
      pendingComplete = state
      completeFrom ??= Date.now()
    } else clearComplete()
    const completeWaitedMs = completeFrom === null ? 0 : Date.now() - completeFrom
    if (completeFrom !== null && isUndecidedAt(state, completeWaitedMs)) {
      completeTimer ??= setTimeout(() => {
        completeTimer = null
        if (pendingComplete) receive(pendingComplete, true)
      }, COMPLETE_GRACE_MS - completeWaitedMs)
    }
    const applied = applyState(state, { fromGet, completeWaitedMs })
    if (applied && state.state === 'complete') dropDriverToken(tokenName())
    if (applied && state.state === 'complete' && (!options.transport || knownId())) printerIsReady(origin, knownId())
    return applied
  }

  const get = async (): Promise<SetupState | null> => {
    const started = generation
    try {
      const state = unwrap<SetupState>(await request(SETUP_PATH))
      if (started !== generation) return null
      // A GET answer replaces the held state whatever its rev (02 §6).
      if (!receive(state, true) && isUndecidedState(state)) {
        settle()
        return null
      }
      wantLinkCode()
      return state
    } catch (error) {
      // The printer answered but has no muon_setup: firmware from before the
      // setup flow. Say so, rather than spinning on "Connecting".
      if (started === generation && error instanceof SetupHttpError && error.status === 404) setupState.unavailable = true
      return null
    }
  }

  // One read at a time: over Bluetooth an answer can take longer than the pause between two. With a socket the printer
  // announces its changes, so it is asked only while there is no state to change: the rest of Control drops the state it
  // holds when it opens a printer, this one included.
  const poll = async () => {
    const state = setupState.state
    const waiting = setupState.gate?.kind === 'held' || (state?.driver && !holdsSetup(state, setupState.local))
    if (polling || !visible() || (socketOpen && state && !waiting && !setupState.unreachable)) return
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
      if (!visible()) return
      openSocket()
    }, RECONNECT_INTERVAL_MS)
  }

  const onSocketLost = (lost: WebSocket) => {
    if (socket !== lost) return
    if (silence !== null) clearTimeout(silence)
    if (!socketOpen) failedBeforeOpen = true
    socket = null
    socketOpen = false
    dropStops()
    if (!running) return
    setConnection('reconnecting')
    startPolling()
    scheduleReconnect()
  }

  const onMessage = (event: MessageEvent) => {
    let message: { method?: string, params?: unknown[], id?: number, result?: unknown, error?: { code?: number } }
    try {
      message = JSON.parse(typeof event.data === 'string' ? event.data : '')
    } catch {
      return
    }
    const stopped = typeof message.id === 'number' ? stops.get(message.id) : undefined
    if (stopped) {
      // Only the printer's own "ok" says it stopped.
      const code = message.error?.code
      stopped(message.result === 'ok' ? 'stopped' : code === 401 || code === 403 ? 'refused' : 'error')
    } else if (message.method === 'notify_muon_setup_changed' && Array.isArray(message.params)) {
      receive(message.params[0] as SetupState)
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
    watchSilence()
    ws.onopen = () => {
      if (socket !== ws) return
      watchSilence()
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
    ws.onmessage = event => {
      if (socket !== ws) return
      watchSilence()
      onMessage(event)
    }
    ws.onclose = () => onSocketLost(ws)
    ws.onerror = () => onSocketLost(ws)
  }

  /**
   * An open session may have delivered the stop even if the press ends without an answer. A closed one is
   * lost at once. One that has not taken it when the press is over is closed, so the stop never goes later.
   */
  const stopOverTransport: StopWay['send'] = async (signal, report) => {
    if (gone || !options.transport) {
      report?.over?.()
      return 'lost'
    }
    const proves = compared()
    let taken = false
    const sending = options.transport.fetch(STOP_PATH, { method: 'POST', cache: 'no-store' })
    mayHaveStop = true
    sending.then(() => { taken = true }, () => {
      taken = true
      mayHaveStop = false
    })
    const over = () => setTimeout(() => {
      if (taken) return
      gone = true
      options.hangUp?.()
    }, STOP_HELD_MS)
    const response = await new Promise<Response>((resolve, reject) => {
      const abort = () => {
        // Nothing has taken it, so it is never called sent.
        if (!taken && !gone) report?.unanswered?.()
        over()
        reject(new DOMException('The press is over.', 'AbortError'))
      }
      if (signal.aborted) return abort()
      signal.addEventListener('abort', abort, { once: true })
      sending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    })
    report?.sent()
    // Before the characters were compared, nothing says whose answer this is.
    if (!proves) {
      report?.over?.()
      return 'error'
    }
    if (response.status === 401 || response.status === 403) return 'refused'
    const body: unknown = await response.json().catch((): null => null)
    return response.ok && !!body && typeof body === 'object' && 'result' in body ? 'stopped' : 'error'
  }

  const stopOverSocket: StopWay['send'] = (signal, report) => new Promise<StopAnswer>(resolve => {
    const ws = socket
    if (!ws || !socketOpen) return resolve('lost')
    const id = ++rpcId
    const done = (answer: StopAnswer) => {
      stops.delete(id)
      signal.removeEventListener('abort', lost)
      resolve(answer)
    }
    // Given up with no answer: the socket is closed, so that a stop held in it is not sent later.
    const lost = () => {
      done('lost')
      if (signal.aborted) ws.close()
    }
    stops.set(id, done)
    signal.addEventListener('abort', lost)
    try {
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'printer.emergency_stop', id }))
      report?.sent()
    } catch {
      lost()
    }
  })

  const stopWays = (): StopWay[] => {
    if (options.transport) return [{ send: stopOverTransport, open: true }]
    // Its answer counts only once it is known who is at that address.
    return socketOpen ? [{ send: stopOverSocket, address: origin, open: true, maybe: true }] : []
  }

  const learnPrinter = async (suffix?: string, id?: string) => {
    if (options.transport || CONSOLE_ORIGINS.includes(origin)) return false
    let found = ''
    let another = false
    try {
      const identity = unwrap<{ endpoint_id?: unknown, suffix?: unknown } | null>(await request('/server/muon/identity', {}, ONESHOT_TIMEOUT_MS))
      another = (!!suffix && typeof identity?.suffix === 'string' && identity.suffix.toLowerCase() !== suffix.toLowerCase()) ||
        (!!id && typeof identity?.endpoint_id === 'string' && identity.endpoint_id.toLowerCase() !== id.toLowerCase())
      if (!another && typeof identity?.endpoint_id === 'string') found = identity.endpoint_id
    } catch { /* not known: a stop's answer from there stays unproven */ }
    // Asked on every look: the address can be another printer's by now.
    printerId = found
    return another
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
    // Before the comparison nothing stored goes over a link. Only the token this very connection was given on its own
    // claim goes back over it: without that the printer takes its own claimant for another device and shows no
    // characters. It dies with the connection (a redial is a new one) and where the characters differ.
    const token = options.transport
      ? given ?? (compared() ? driverToken(tokenName()) : undefined)
      : driverToken(tokenName())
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
        ...(path === 'driver/release' ? { keepalive: true } : {}),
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
    if (result?.state) receive(result.state)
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
      askAgain()
    }
  }

  /** While somebody at the printer is asked. An answer that got lost is asked for again, or the question would hang. */
  const askAgain = () => {
    const kind = setupState.gate?.kind
    if (!running || askTimer !== null || (kind !== 'ask' && kind !== 'wait')) return
    askTimer = setTimeout(() => {
      askTimer = null
      if (running && setupState.gate) claimDriver().then(askAgain, askAgain)
    }, ASK_AGAIN_MS)
  }

  const claimDriver = async () => {
    // Includes automatic renewals, visibility changes, link codes and gate polling.
    if (canClaim && !canClaim()) return null
    const result = await post('driver', { kind: driverKind, app_setup: 1, device: thisDevice() }, { rev: false })
    if (result?.driver_token && !gone) {
      // Over a link it is filed, under the link's id, only after the comparison (`keepToken`).
      if (options.transport) given = result.driver_token
      if (!options.transport || compared()) keepDriverToken(tokenName(), result.driver_token)
    }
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

  const refresh = () => {
    if (!running || !visible()) return
    generation++
    const old = socket
    if (old) {
      onSocketLost(old)
      old.close()
    }
    get()
    openSocket()
  }

  const watchSilence = () => {
    if (silence !== null) clearTimeout(silence)
    silence = setTimeout(refresh, 15000)
  }

  const onVisibilityChange = () => {
    if (!visible()) return
    clearComplete()
    setupState.undecidedSince = setupState.pendingSince = setupState.completeSince = null
    setupState.unavailable = false
    refresh()
    renew()
  }

  const release = async () => {
    if (!holdsSetup(setupState.state, setupState.local)) return
    setLocal({ claimed: false })
    await post('driver/release', {}, { rev: false }).catch(() => null)
  }

  return {
    start (ready) {
      if (running) return
      canClaim = ready
      running = true
      setConnection('connecting')
      startPolling()
      get()
      openSocket()
      renewTimer = setInterval(renew, DRIVER_RENEW_INTERVAL_MS)
      doc.addEventListener('visibilitychange', onVisibilityChange)
      window.addEventListener('pagehide', release, { once: true })
    },

    stop () {
      running = false
      generation++
      clearComplete()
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
      window.removeEventListener('pagehide', release)
      if (silence !== null) clearTimeout(silence)
      const ws = socket
      socket = null
      socketOpen = false
      dropStops()
      if (options.transport) {
        gone = true
        given = undefined
      }
      ws?.close()
    },

    get,
    post,
    sendsPlain,
    claimDriver,

    release,

    compare (ends) {
      return compareWithPrinter({ ends, post: body => post('driver/compare', body, { rev: false }).catch(() => null) })
    },

    stopTarget (name) {
      const own = !options.transport
      if (own && CONSOLE_ORIGINS.includes(origin)) return null
      return {
        id: knownId(),
        apiUrl: own ? origin : '',
        name: name || 'The printer',
        // Never the app's open connection: that may be another printer's.
        store: null,
        lateId: knownId,
        extra: stopWays
      }
    },

    learnPrinter,

    mayHaveStop: () => mayHaveStop,

    keepToken: () => {
      if (given && compared()) keepDriverToken(tokenName(), given)
    },

    forgetToken: () => {
      given = undefined
      dropDriverToken(tokenName())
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
