/* eslint-disable lines-between-class-members */
/* eslint-disable no-unused-expressions */
/* eslint-disable array-callback-return */

/**
 * Taken from https://github.com/DimanVorosh/vue-json-rpc-websocket/blob/master/src/wsClient.js
 * and refactored.
 */
import _Vue from 'vue'
import { Globals } from '@/globals'
import { consola } from 'consola'
import { camelCase, mergeWith } from 'lodash-es'
import { httpClientActions } from '@/api/httpClientActions'
import type { Store } from 'vuex'
import type { RootState } from '@/store/types'
import {
  PRINTER_SOCKET_OPEN,
  type PrinterSocket
} from '@/services/managed-transport'
import axios from 'axios'
import { currentAccount, onAccountCleared } from '@/services/muon-cloud/account-events'
import { forgetPrinterSession, isGateErrorCode, lanFetchNoSession, mayHaveSession, needsBindings, printerSessionFor, socketUrlWithTicket } from '@/services/muon-cloud/printer-session'
import { cloudState } from '@/services/muon-cloud/state'
import { bluetoothCarrying } from '@/services/muon-ble/link'
import { headStatus } from '@/services/control/safe-move'
import { carriesSecret, plainAddress } from '@/services/printer-credentials'

/** The longest wait between two tries to reconnect. */
const MAX_RECONNECT_DELAY_MS = 30_000

/** How long the one-shot token request may take before the try counts as failed. */
const TOKEN_TIMEOUT_MS = 5_000

/**
 * The token endpoint said there is no one-shot token for this caller, rather
 * than that the caller must sign in (401). Behind the muon-link Bluetooth
 * bridge the printer refuses `/access/oneshot_token` for every role (403):
 * the link authenticates the session, so the socket opens without one. A
 * Moonraker with no authorization component answers 404 and needs no token
 * either. The printer still decides whether the socket may open.
 */
function tokenNotOffered (status: number | undefined): boolean {
  return status === 403 || status === 404
}

const FAST_RECONNECT_WINDOW_MS = 60_000

/**
 * Sockets opened with a session ticket (KAN-9775). The gate cannot revoke a session, so on an account change (sign-out or
 * a switch) every one of them is closed and opened again under whoever is signed in now: the leaving account's rights
 * do not outlive it on a socket that is already open.
 */
const ticketSockets = new Set<WebSocketClient>()
onAccountCleared(() => {
  for (const client of [...ticketSockets]) client.accountChanged()
})

export class WebSocketClient {
  private lastFastReconnectAt = -Infinity
  /** Whether the open (or opening) socket was opened with a session ticket. */
  private ticketed = false
  url = ''
  connection: PrinterSocket | null = null
  reconnectEnabled = false
  /** The first retry's wait. Each failed try doubles it, up to MAX_RECONNECT_DELAY_MS. */
  reconnectInterval = 1000
  /** Tries since the last connection opened. Fluidd never gives up on its own. */
  reconnectCount = 0
  logPrefix = '[WEBSOCKET]'
  requests: Array<Request> = []
  /** The next JSON-RPC id. Starts somewhere random so a reload doesn't reuse a recent one. */
  private nextRequestId = 10000 + Math.floor(Math.random() * 80000)
  store: any | null = null
  pingTimeout: any
  deadTimeout: any
  /** When the last frame of any kind (result, notify, anything) came in on the open connection. */
  private lastFrameAt = 0
  cache: CachedParams | null = null
  private readonly openedConnections = new WeakSet<object>()
  private transportReconnect: (() => Promise<PrinterSocket>) | null = null
  /** Set while Fluidd closes the socket itself, so that close is not retried. */
  private closing = false
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private retryAction: (() => void) | null = null
  /** When the waiting retry runs (Date.now() ms), or null when none is waiting. */
  private retryAt: number | null = null
  /**
   * Counts every connect, close and adopted socket. A connect still waiting
   * for its token when another printer's socket was adopted or Fluidd closed
   * the connection must not open a socket to its old address afterwards.
   */
  private attempt = 0
  /** The connection is a plain `ws://` one from an https page: nothing secret is sent on it (KAN-12442). */
  private plain = false
  private readonly stillThere: SocketPluginOptions['stillThere']

  constructor (options: SocketPluginOptions) {
    this.stillThere = options.stillThere
    this.url = options.url
    this.reconnectEnabled = options.reconnectEnabled || false
    this.reconnectInterval = options.reconnectInterval || 1000
    this.store = options.store ? options.store : null
    // A network or a tab coming back is the best moment to try again: don't
    // wait out the backoff.
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.retryNow())
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.retryNow()
      })
    }
  }

  /**
   * Called on every message. A quiet socket is not a closed one: after
   * SOCKET_PING_INTERVAL with no message the page says it is waiting, and
   * keeps the dashboard. Only after SOCKET_DEAD_AFTER is the connection given
   * up and replaced. Moonraker sends something every second, so silence that
   * long means the path is gone.
   */
  pong () {
    this.lastFrameAt = Date.now()
    this.probing = false
    if (
      !this.store.state.socket.disconnecting && // We arent about to disonnect and..
      !this.store.state.files.download // We're not in the middle of a download.
    ) {
      // Moonraker talks several times a second: only a change goes to the store.
      if (!this.store.state.socket.open) this.store.commit('socket/setSocketOpen', true)
      if (this.store.state.socket.stalled) this.store.commit('socket/setSocketStalled', false)
      if (this.store.state.socket.connecting) this.store.dispatch('socket/onSocketConnecting', false)
    }
    this.armSilenceTimers()
  }

  /** Starts the clocks that notice a connection has gone quiet, from now. */
  private armSilenceTimers () {
    clearTimeout(this.pingTimeout)
    clearTimeout(this.deadTimeout)
    const connection = this.connection
    // Over Bluetooth the radio is slow, not gone: the clocks are longer (KAN-7616).
    const printerId = cloudState.activePrinterId
    const overBluetooth = !!printerId && bluetoothCarrying(printerId)
    const pingAfter = overBluetooth ? Globals.SOCKET_PING_INTERVAL_BLUETOOTH : Globals.SOCKET_PING_INTERVAL
    const deadAfter = overBluetooth ? Globals.SOCKET_DEAD_AFTER_BLUETOOTH : Globals.SOCKET_DEAD_AFTER
    this.pingTimeout = setTimeout(() => {
      if (!connection || this.connection !== connection || this.quietIsExpected()) return
      // A quiet printer is not a dead one: ask it something cheap before saying anything (KAN-9451). Its
      // answer is a frame, and any frame re-arms these clocks. Marked stalled only if the next interval
      // passes with no answer either.
      this.probe(connection)
      this.pingTimeout = setTimeout(() => {
        if (this.connection !== connection || this.quietIsExpected()) return
        consola.debug(`${this.logPrefix} No message for ${pingAfter * 2} ms`)
        if (this.store) this.store.commit('socket/setSocketStalled', true)
      }, pingAfter)
    }, pingAfter)
    // At least twice the ping interval plus slack, whatever the globals say (KAN-9451).
    const deadAfterMs = Math.max(deadAfter, 2 * pingAfter + 5000)
    const checkDead = () => {
      if (!connection || this.connection !== connection) return
      // A frame the page has not got to yet (a busy main thread runs this timer ahead of the queued message
      // event) is life: wait out what is left of the silence rather than replace a live connection (KAN-9451).
      const left = deadAfterMs - (Date.now() - this.lastFrameAt)
      if (left > 50) {
        this.deadTimeout = setTimeout(checkDead, left)
        return
      }
      // Quiet was expected (a download, a restart Fluidd asked for): look
      // again later rather than stop looking, or a socket that dies in the
      // meantime is never replaced.
      if (this.quietIsExpected()) {
        this.armSilenceTimers()
        return
      }
      consola.debug(`${this.logPrefix} No message for ${deadAfterMs} ms, replacing the connection`)
      this.giveUp(connection)
    }
    this.deadTimeout = setTimeout(checkDead, deadAfterMs)
  }

  /** One keepalive request in flight at a time; its answer (or any frame) ends it. */
  private probing = false

  private probe (connection: PrinterSocket) {
    if (this.probing || this.connection !== connection) return
    this.probing = true
    const asked = this.emit('server.info')
    // Nothing was sent (not open yet): nothing is in flight.
    if (!asked) { this.probing = false; return }
    asked.then(() => { if (this.connection === connection) this.probing = false }).catch(() => { this.probing = false })
  }

  private quietIsExpected () {
    return !this.store || this.store.state.socket.disconnecting || this.store.state.files.download
  }

  /**
   * Treats a connection that stopped answering as closed now. A browser
   * WebSocket on a dead path can take minutes to report its close, so the
   * old one is closed in the background and its own close event ignored.
   */
  private giveUp (connection: PrinterSocket) {
    this.onConnectionClose(connection, { code: 4000, reason: 'no messages', wasClean: false })
    connection.close()
  }

  /**
   * Replaces the connection when nothing at all has come in on it since `since`: what was sent on it must not be
   * delivered if the path comes back later (an emergency stop that was given up on, KAN-12607).
   */
  replaceIfSilentSince (since: number) {
    if (this.connection && this.lastFrameAt <= since) this.giveUp(this.connection)
  }

  close () {
    this.attempt++
    this.purgeRequests()
    this.cancelRetry()
    clearTimeout(this.pingTimeout)
    clearTimeout(this.deadTimeout)
    if (this.connection) {
      this.closing = true
      this.cache = null
      this.connection.close()
      this.reconnectCount = 0
    }
  }

  async connect (url?: string) {
    if (url) this.url = url
    const attempt = ++this.attempt
    this.purgeRequests()
    const target = this.url
    const account = currentAccount().id
    this.cache = null
    this.closing = false
    this.cancelRetry()

    const plain = plainAddress(target)
    // Going back to a plain address by itself, or on Try again: another printer may have it by now (KAN-12442).
    if (plain && !url && this.stillThere) {
      const who = await this.stillThere(target)
      if (attempt !== this.attempt || target !== this.url) return
      if (who === 'silent') return this.reconnect()
      if (who === 'different') {
        this.connection = null
        if (this.store) this.store.dispatch('socket/onSocketConnecting', false)
        return
      }
    }

    // The printer session (KAN-9775): on a printer with the gate, the session goes on the HTTP calls below and a
    // one-shot ticket on the upgrade. An old printer, or no gate: nothing is added. A retry starts from a fresh probe.
    if (this.reconnectCount > 0) forgetPrinterSession(target)
    // Only a printer Control can ask a claim for waits here; every other connect starts the token call at once.
    if (mayHaveSession(target) || needsBindings(target)) {
      await printerSessionFor(target, lanFetchNoSession)
      if (attempt !== this.attempt || target !== this.url) return
    }

    // The ticket first, then the one-shot token: a renewal or a probe that takes a while cannot let the token lapse.
    let ticketed: string
    try {
      ticketed = await socketUrlWithTicket(this.url, lanFetchNoSession)
    } catch {
      this.reconnect()
      return
    }
    if (attempt !== this.attempt || target !== this.url) return

    let token: string | null = null
    // A one-time token would travel in the address, for anyone to read: a plain socket opens without one, or not at all.
    if (!plain) {
      try {
        const response = await httpClientActions.accessOneshotTokenGet({ timeout: TOKEN_TIMEOUT_MS })
        token = response.data.result
      } catch (error: unknown) {
        if (attempt !== this.attempt) return
        const status = axios.isAxiosError(error) ? error.response?.status : undefined
        // The printer's gate saying there is no session (a locked printer, a mint that failed just now) is no access
        // yet, not a refused sign-in: show it, and try again with the usual backoff. Never open as a guest.
        const gateCode = axios.isAxiosError(error) ? (error.response?.data as { error?: unknown } | undefined)?.error : undefined
        if (status === 401 && isGateErrorCode(gateCode)) {
          if (this.store) this.store.dispatch('socket/onSocketClose', { code: 1008, reason: String(gateCode), wasClean: false })
          this.reconnect()
          return
        }
        // Bad. If this is a 401, then don't retry.
        if (status === 401) return
        if (!tokenNotOffered(status)) {
          this.reconnect()
          return
        }
        // No one-shot token to be had, and none needed: open without one.
        token = null
      }
    }
    // Fluidd moved on while the token came: another printer, or closed.
    if (attempt !== this.attempt || target !== this.url) return
    // The account changed while the ticket was being had: it is the leaving account's. Start again under the new one.
    const hasTicket = ticketed !== this.url
    if (hasTicket && currentAccount().id !== account) {
      this.connect()
      return
    }

    // Good. Move on with setting up the socket.
    if (this.store) this.store.dispatch('socket/onSocketConnecting', true)
    let socket: WebSocket
    try {
      socket = new WebSocket(token === null ? ticketed : `${ticketed}${ticketed.includes('?') ? '&' : '?'}token=${token}`)
    } catch {
      // A browser that won't open this address (mixed content, a bad URL): try again later.
      this.reconnect()
      return
    }
    this.plain = plain
    this.ticketed = hasTicket
    if (hasTicket) ticketSockets.add(this)
    else ticketSockets.delete(this)
    this.bindConnection(socket)
  }

  /**
   * The signed-in account changed (sign-out, or another account). A socket opened by a session ticket holds the leaving
   * account's rights and the gate cannot revoke them: close it and open again under the account that is signed in now.
   */
  accountChanged () {
    if (!this.ticketed || !this.connection || this.closing || this.transportReconnect) return
    const old = this.connection
    this.ticketed = false
    ticketSockets.delete(this)
    this.openedConnections.delete(old as object)
    this.connection = null
    clearTimeout(this.pingTimeout)
    clearTimeout(this.deadTimeout)
    try { old.close() } catch { /* already gone */ }
    if (this.store) this.store.dispatch('socket/onSocketClose', { code: 1008, reason: 'account_changed', wasClean: false })
    this.reconnectCount = 0
    if (!this.reconnectEnabled) return
    // After the sign-in change has finished (the stored token swaps in the same call), never inside it.
    queueMicrotask(() => { this.connect() })
  }

  /**
   * Bind a socket returned by an authorized printer transport. Event handlers
   * are installed before an already-open socket enters the normal open path.
   */
  /** Whether the socket is one of a printer transport's, which gets it back by itself. */
  get overTransport (): boolean {
    return !!this.transportReconnect
  }

  adoptTransportSocket (
    connection: PrinterSocket,
    reconnect?: () => Promise<PrinterSocket>
  ) {
    this.attempt++
    this.purgeRequests()
    this.closing = false
    this.cancelRetry()
    // A new route (auto mode failing over, or a chosen route) starts its own backoff:
    // the old route's failed tries say nothing about this one (#370).
    this.reconnectCount = 0
    this.plain = false
    this.bindConnection(connection, reconnect ?? null)
  }

  /** Ends an adopted session without allowing its close event to reconnect. */
  releaseTransportSocket (closeConnection = true) {
    // A printer switch or a released transport: the head position held is the old one's.
    headStatus.fresh = false
    this.attempt++
    this.purgeRequests()
    this.cancelRetry()
    const connection = this.connection
    this.connection = null
    this.transportReconnect = null
    this.cache = null
    this.reconnectCount = 0
    if (connection) {
      this.openedConnections.delete(connection as object)
      if (closeConnection) connection.close()
    }
  }

  private bindConnection (
    connection: PrinterSocket,
    reconnect: (() => Promise<PrinterSocket>) | null = null
  ) {
    this.connection = connection
    this.transportReconnect = reconnect
    connection.addEventListener('open', () => this.onConnectionOpen(connection))
    connection.addEventListener('close', event => this.onConnectionClose(connection, event as SocketCloseEvent))
    connection.addEventListener('error', event => this.onConnectionError(connection, event))
    connection.addEventListener('message', event => this.onConnectionMessage(connection, event as SocketMessageEvent))

    if (connection.readyState === PRINTER_SOCKET_OPEN) {
      this.onConnectionOpen(connection)
    }
  }

  private onConnectionOpen (connection: PrinterSocket) {
    if (this.connection !== connection || this.openedConnections.has(connection as object)) return

    this.openedConnections.add(connection as object)
    this.reconnectCount = 0
    this.lastFrameAt = Date.now()
    this.armSilenceTimers()
    if (this.store) {
      this.store.dispatch('socket/onSocketConnecting', false)
      this.store.dispatch('socket/onSocketOpen', true)
    }
  }

  /**
   * Any close Fluidd did not ask for is retried, clean or not: Moonraker
   * closes cleanly when it reaps a socket that stopped answering, and over
   * Iroh every close from the printer arrives as clean. The store hears a
   * close Fluidd asked for as clean and any other as not.
   */
  private onConnectionClose (connection: PrinterSocket, event: SocketCloseEvent) {
    if (this.connection !== connection) return

    consola.debug(`${this.logPrefix} Connection closed:`, event.code, event.reason)
    this.probing = false
    clearTimeout(this.pingTimeout)
    clearTimeout(this.deadTimeout)
    this.purgeRequests()
    const asked = this.closing
    this.closing = false
    if (this.store) {
      if (this.store.state.socket.stalled) this.store.commit('socket/setSocketStalled', false)
      this.store.dispatch('socket/onSocketClose', { code: event.code, reason: event.reason, wasClean: asked })
    }
    if (asked) return
    // The gate closes a socket whose session ran out with 1008. The session was renewed in the background, so the next
    // open takes a fresh ticket at once, with no backoff: a quiet reconnect, not an outage.
    // The gate also closes with 1008 when a caller is over its request budget, so the fast reconnect is taken once a
    // minute at most; any other 1008 backs off as every close does.
    if (event.code === 1008 && !this.transportReconnect && this.reconnectEnabled && Date.now() - this.lastFastReconnectAt >= FAST_RECONNECT_WINDOW_MS) {
      this.lastFastReconnectAt = Date.now()
      this.connection = null
      this.reconnectCount = 0
      this.connect()
      return
    }
    if (this.transportReconnect) {
      this.reconnectTransport(this.transportReconnect)
    } else {
      this.reconnect()
    }
  }

  private onConnectionError (connection: PrinterSocket, event: unknown) {
    if (this.connection !== connection) return

    consola.error(`${this.logPrefix} Connection error`)
    if (this.store) this.store.dispatch('socket/onSocketError', event)
  }

  private onConnectionMessage (connection: PrinterSocket, message: SocketMessageEvent) {
    if (this.connection !== connection) return

    // Any frame at all is life, even one that is dropped or fails to parse below (KAN-9451).
    this.pong()

    // Parse the data packet.
    const d: SocketResponse = JSON.parse(message.data)

    // Is this a socket notification, or an answer to a specific request?
    let request: Request | undefined
    const requestIndex = this.requests.findIndex(request => request.id === d.id)
    if (requestIndex > -1) {
      request = this.requests[requestIndex]
      this.requests.splice(requestIndex, 1)
    }

    // A response captured by an earlier connection attempt has no authority
    // over the newly selected session, even if a transport delivers it late.
    if (request?.requestContext?.connectionAttempt !== undefined && request.requestContext.connectionAttempt !== this.attempt) return

    // Remove a wait if defined.
    if (this.store && request && request.wait && request.wait.length) {
      this.store.commit('wait/setRemoveWait', request.wait)
    }

    if (d.error) {
      if (request) {
        Object.defineProperty(d.error, '__request__', { enumerable: false, value: request })
      }
      consola.debug(`${this.logPrefix} Response error:`, d.error)
      if (this.store) this.store.dispatch('socket/onSocketError', d.error)
      request?.resolve?.(undefined)
      return
    }

    if (request) {
      let result = (d.result) ? d.result : d.params
      if (typeof result === 'string') result = { result }

      Object.defineProperty(result, '__request__', { enumerable: false, value: request })
      consola.debug(`${this.logPrefix} Response:`, result)
      if (request.dispatch && this.store) this.store.dispatch(request.dispatch, request.requestContext ? { payload: result, requestContext: request.requestContext } : result)
      if (request.commit && this.store) this.store.commit(request.commit, result)
      request.resolve?.(result)
    } else if (d.params && d.params[0]) {
      const [params, eventtime] = d.params

      if (d.method !== 'notify_status_update') {
        if (this.store) this.store.dispatch('socket/' + camelCase(d.method), params)
      } else {
        for (const key of ['motion_report']) {
          if (this.store && key in params) {
            this.store.dispatch('printer/onFastNotifyStatusUpdate', { key, payload: params[key] }, { root: true })
            delete params[key]
          }
        }

        const timestamp = eventtime ? eventtime * 1000 : Date.now()
        this.cache = (!this.cache)
          ? { timestamp, params }
          : { timestamp: this.cache.timestamp, params: mergeWith(this.cache.params, params, (dest, src) => Array.isArray(dest) ? src : undefined) }

        if (timestamp - this.cache.timestamp >= 1000) {
          if (this.store) this.store.dispatch('socket/' + camelCase(d.method), this.cache.params)
          this.cache = { timestamp, params: {} }
        }
      }
    } else {
      if (this.store) this.store.dispatch('socket/' + camelCase(d.method))
    }
  }

  /** The wait before the next try: doubling from reconnectInterval, capped, with jitter. */
  nextDelay () {
    const base = Math.min(MAX_RECONNECT_DELAY_MS, this.reconnectInterval * 2 ** Math.min(this.reconnectCount, 16))
    return Math.round(base * (0.8 + Math.random() * 0.4))
  }

  private scheduleRetry (action: () => void) {
    this.cancelRetry()
    const delay = this.nextDelay()
    this.reconnectCount += 1
    consola.debug(`${this.logPrefix} Reconnecting in ${delay}`)
    this.retryAction = action
    this.retryAt = Date.now() + delay
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.retryAction = null
      this.retryAt = null
      action()
    }, delay)
  }

  private cancelRetry () {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.retryAction = null
    this.retryAt = null
  }

  /** Forget unanswered RPCs and their loading indicators when a session ends. */
  private purgeRequests () {
    if (this.store) {
      for (const request of this.requests) {
        if (request.wait?.length) this.store.commit('wait/setRemoveWait', request.wait)
      }
    }
    // Settle their promises too, so nothing waiting on an answer waits forever
    // (the in-flight G-code count, safe-move.ts, ends with them).
    for (const request of this.requests) request.resolve?.(undefined)
    this.requests = []
  }

  /** Runs a waiting retry now, from the first step of the backoff. */
  retryNow () {
    const action = this.retryAction
    if (!action) return
    this.cancelRetry()
    this.reconnectCount = 0
    action()
  }

  /** When the waiting try to reconnect runs (Date.now() ms), or null when none is waiting. */
  get nextRetryAt (): number | null {
    return this.retryAt
  }

  /** Whether a try to reconnect is waiting for its turn. */
  get retryPending () {
    return this.retryAction !== null
  }

  private reconnectTransport (reconnect: () => Promise<PrinterSocket>) {
    this.connection = null
    this.scheduleRetry(async () => {
      if (this.transportReconnect !== reconnect) return
      try {
        const connection = await reconnect()
        if (this.transportReconnect === reconnect) {
          this.bindConnection(connection, reconnect)
        } else {
          connection.close()
        }
      } catch (_error) {
        if (this.transportReconnect === reconnect) this.reconnectTransport(reconnect)
      }
    })
  }

  reconnect () {
    this.connection = null
    if (!this.reconnectEnabled) {
      if (this.store) this.store.dispatch('socket/onSocketConnecting', false)
      return
    }
    this.scheduleRetry(() => { this.connect() })
  }

  /**
   * Sends data TO the socket. An answer of `undefined` is never a success: it was not sent, the printer answered with an
   * error, or the connection ended first.
   * @param method
   * @param params
   */
  emit (method: string, options?: NotifyOptions) {
    if (!options?.urgent && (this.store.state.socket.disconnecting || this.store.state.socket.connecting)) {
      consola.debug(`${this.logPrefix} Socket emit denied, in disconnecting state:`, method, options)

      return
    }

    if (this.plain && (/^access\./.test(method) || carriesSecret(options?.params))) {
      consola.warn(`${this.logPrefix} Not sent without encryption:`, method)
      return Promise.resolve(undefined)
    }

    if (this.connection?.readyState === PRINTER_SOCKET_OPEN) {
      // moonraker expects a unique id for us to reference back to when data is
      // returned. Counted, not random: two pending requests must never share
      // one, or one's answer would settle the other (a running G28 ending early
      // for the in-flight G-code count, safe-move.ts).
      const id = this.nextRequestId++
      const packet: SocketRequest = {
        id,
        method,
        jsonrpc: '2.0'
      }
      const request: Request = {
        id,
        method
      }
      if (options && options.wait) {
        request.wait = options.wait
        if (this.store) this.store.dispatch('wait/addWait', options.wait)
      }
      if (options && options.params) {
        packet.params = options.params
        request.params = options.params
      }
      if (options && options.dispatch) request.dispatch = options.dispatch
      if (options?.handMove) request.handMove = true
      if (options?.captureContext && this.store) {
        request.requestContext = {
          apiUrl: this.store.state.config.apiUrl,
          connectionId: this.store.state.socket.connectionId,
          printerId: cloudState.activePrinterId,
          connectionAttempt: this.attempt
        }
      }
      if (options && options.commit) request.commit = options.commit
      const response = new Promise<unknown>(resolve => { request.resolve = resolve })
      this.requests.push(request)
      this.connection.send(JSON.stringify(packet))
      return response
    } else {
      consola.debug(`${this.logPrefix} Not ready, or closed.`, method, options, this.connection?.readyState)
      return Promise.resolve(undefined)
    }
  }
}

export const SocketPlugin = {
  install (Vue: typeof _Vue, options?: SocketPluginOptions) {
    if (options?.url == null || options.store == null) {
      throw new Error('options required')
    }

    const socket = new WebSocketClient(options)
    Vue.prototype.$socket = socket
    Vue.$socket = socket
  }
}

declare module 'vue/types/vue' {
  interface Vue {
    $socket: WebSocketClient;
  }

  interface VueConstructor {
    $socket: WebSocketClient;
  }
}

interface SocketPluginOptions {
  url: string;
  /** Who answers at a plain address the socket is about to go back to (KAN-12442). Handed in by main.ts. */
  stillThere?: (socketUrl: string) => Promise<'same' | 'different' | 'silent'>;
  token?: string;
  reconnectEnabled?: boolean;
  reconnectInterval?: number;
  store: Store<RootState>;
}

export interface NotifyOptions {
  params?: any;
  dispatch?: string;
  commit?: string;
  wait?: string;
  captureContext?: boolean;
  /** Sent by a control's own move or home: a refusal is shown beside the controls, not as a toast (KAN-2606). */
  handMove?: boolean;
  /** An emergency stop: goes out whenever the connection itself is open, whatever Control thinks it is doing (KAN-12607). */
  urgent?: boolean;
}

interface Request {
  id: number;
  method?: string;
  dispatch?: string;
  commit?: string;
  params?: any;
  wait?: string;
  handMove?: boolean;
  resolve?: (result: unknown) => void;
  requestContext?: { apiUrl: string; connectionId: string | null, printerId: string | null, connectionAttempt: number };
}

interface SocketRequest {
  jsonrpc: string;
  id: number;
  method: string;
  params?: any;
}

interface SocketResponse {
  jsonrpc: string; // always available
  method?: string; // generic responses
  params?: [any, number?]; // generic responses
  id?: number; // specific response
  result?: any; // specific response
  error?: string | SocketError; // specific response
}

interface SocketError {
  code: number;
  message: string;
}

interface CachedParams {
  timestamp: number;
  params: any;
}

interface SocketCloseEvent {
  code?: number;
  reason?: string;
  wasClean: boolean;
}

interface SocketMessageEvent {
  data: string;
}
