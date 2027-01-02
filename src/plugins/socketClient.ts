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
import { cloudState } from '@/services/muon-cloud/state'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { overTheRadio } from '@/services/muon-ble/link'
import { headStatus } from '@/services/control/safe-move'
import { carriesSecret, plainAddress } from '@/services/printer-credentials'
import { numberDrafts } from '@/services/control/number-drafts'
import { noteSocketRequest } from '@/services/print-start/interrupt'
import { notOpenYet, pageWaitsFor } from '@/router/printerSlugSource'
import { EventBus } from '@/eventBus'
import { beingOpened } from '@/services/connection/being-opened'

/** What starts, heats, moves or restarts a printer, or changes its print. The emergency stop is not among them. A queued job may warm the bed. */
const ACTS = /^(printer\.(gcode\.script|print\.(start|resume|pause|cancel)|restart|firmware_restart)|server\.job_queue\.(start|post_job)|machine\.(reboot|shutdown|device_power\.(on|off)))$/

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

/** Whether the browser is still making it. */
const stillMade = ({ connection }: { connection: PrinterSocket }) => connection.readyState === 0

/** The host and port of an address, as written. */
function hostOf (url: string): string {
  try { return new URL(url).host } catch { return url }
}

export class WebSocketClient {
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
  /**
   * The connections Fluidd closed itself: their close is never retried, whenever it arrives. Kept per connection, not as
   * one flag: a new connect can be waiting for its token while the old socket, still `connection`, reports its close.
   */
  private readonly closedByUs = new WeakSet<object>()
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
  /** The browser sockets still being made: where to, and since when. One that another replaced may still be. */
  private making: Array<{ connection: PrinterSocket, url: string, since: number }> = []
  /** The addresses a stop is making a connection of its own to, each until that has opened or failed (`makeWay`). */
  private readonly stopsAt = new Set<{ host: string, over: Promise<unknown> }>()
  private readonly stillThere: SocketPluginOptions['stillThere']
  private readonly opened: SocketPluginOptions['opened']

  constructor (options: SocketPluginOptions) {
    this.stillThere = options.stillThere
    this.opened = options.opened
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
    const overBluetooth = !!printerId && overTheRadio(printerId)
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
    this.closeOurselves(connection)
  }

  private closeOurselves (connection: PrinterSocket) {
    this.closedByUs.add(connection as object)
    connection.close()
  }

  /**
   * Replaces the connection when nothing at all has come in on it since `since`: what was sent on it must not be
   * delivered if the path comes back later (an emergency stop that was given up on, KAN-12607).
   */
  replaceIfSilentSince (since: number) {
    if (this.connection && this.lastFrameAt <= since) this.giveUp(this.connection)
  }

  private nextAttempt (): number {
    beingOpened.token = 'idle'
    return ++this.attempt
  }

  close () {
    this.nextAttempt()
    this.purgeRequests()
    this.cancelRetry()
    clearTimeout(this.pingTimeout)
    clearTimeout(this.deadTimeout)
    if (this.connection) {
      this.cache = null
      this.closeOurselves(this.connection)
      this.reconnectCount = 0
    }
  }

  async connect (url?: string) {
    if (url) {
      this.url = url
      // Given an address, this is a new open (a person's press, or another printer), not a retry: its backoff starts
      // over. close() between two tries has no connection to reset it by, so the failed tries of the open before it
      // would otherwise set the wait here. Automatic retries give no address and keep theirs.
      this.reconnectCount = 0
    }
    const attempt = this.nextAttempt()
    this.purgeRequests()
    const target = this.url
    this.cache = null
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

    let token: string | null = null
    // A one-time token would travel in the address, for anyone to read: a plain socket opens without one, or not at all.
    if (!plain) {
      if (url) beingOpened.token = 'pending'
      try {
        const response = await httpClientActions.accessOneshotTokenGet({ timeout: TOKEN_TIMEOUT_MS })
        token = response.data.result
      } catch (error: unknown) {
        if (attempt !== this.attempt) return
        beingOpened.token = 'idle'
        const status = axios.isAxiosError(error) ? error.response?.status : undefined
        // Bad. If this is a 401, then don't retry.
        if (status === 401) {
          beingOpened.token = 'refused'
          return
        }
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

    // A stop is making its own connection to this address, and a browser makes one at a time: from the start afterwards.
    const stop = [...this.stopsAt].find(({ host }) => host === hostOf(target))
    if (stop) {
      stop.over.then(() => { if (attempt === this.attempt && target === this.url) this.connect() })
      return
    }

    // Good. Move on with setting up the socket.
    if (this.store) this.store.dispatch('socket/onSocketConnecting', true)
    beingOpened.token = 'idle'
    let socket: WebSocket
    try {
      socket = new WebSocket(token === null ? this.url : `${this.url}?token=${token}`)
    } catch {
      // A browser that won't open this address (mixed content, a bad URL): try again later.
      this.reconnect()
      return
    }
    this.plain = plain
    this.making = [...this.making.filter(stillMade), { connection: socket, url: target, since: Date.now() }]
    this.bindConnection(socket)
  }

  /**
   * A stop has started a connection of its own to `url`, which is being made until `over` (KAN-14154, stop-socket.ts). A
   * browser makes one at a time to one address, so meanwhile none is started there from here, and any of ours still being
   * made there after `hangsAfter` ms is let go of (null: never). The page's is tried again right after `over`, within the
   * same press: held for longer, the stop would have one way fewer. An open connection, a younger one, one to another
   * address and a transport's are left alone.
   */
  makeWay (url: string, over: Promise<unknown>, hangsAfter: number | null) {
    const at = { host: hostOf(url), over }
    this.stopsAt.add(at)
    let letGo = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      if (hangsAfter === null || !this.reconnectEnabled) return
      let next = Infinity
      for (const { connection, url, since } of this.making.filter(stillMade)) {
        if (hostOf(url) !== at.host) continue
        const left = since + hangsAfter - Date.now()
        if (left > 0) {
          next = Math.min(next, left)
          continue
        }
        const current = connection === this.connection
        this.closeOurselves(connection)
        if (!current) continue
        letGo = true
        this.reconnect()
      }
      if (next < Infinity) timer = setTimeout(look, next)
    }
    look()
    over.then(() => {
      clearTimeout(timer)
      this.stopsAt.delete(at)
      if (letGo) this.retryNow()
    })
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
    this.nextAttempt()
    this.purgeRequests()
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
    this.nextAttempt()
    this.purgeRequests()
    this.cancelRetry()
    const connection = this.connection
    this.connection = null
    this.transportReconnect = null
    this.cache = null
    this.reconnectCount = 0
    if (connection) {
      this.openedConnections.delete(connection as object)
      if (closeConnection) this.closeOurselves(connection)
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
    // A try still waiting would replace this open connection, and leave it open with nothing holding it.
    this.cancelRetry()
    this.reconnectCount = 0
    this.lastFrameAt = Date.now()
    this.armSilenceTimers()
    // Who is at the other end is asked after every open; another printer there ends this connection.
    this.opened?.(this.url, connection).then(who => {
      if (who === 'different' && this.connection === connection) this.close()
    }, () => {})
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

    consola.debug(`${this.logPrefix} Connection closed:`, event)
    this.probing = false
    clearTimeout(this.pingTimeout)
    clearTimeout(this.deadTimeout)
    this.purgeRequests()
    const asked = this.closedByUs.has(connection as object)
    if (this.store) {
      if (this.store.state.socket.stalled) this.store.commit('socket/setSocketStalled', false)
      this.store.dispatch('socket/onSocketClose', { code: event.code, reason: event.reason, wasClean: asked })
    }
    if (asked) return
    if (this.transportReconnect) {
      this.reconnectTransport(this.transportReconnect)
    } else {
      this.reconnect()
    }
  }

  private onConnectionError (connection: PrinterSocket, event: unknown) {
    if (this.connection !== connection) return

    consola.error(`${this.logPrefix} Connection error:`, event)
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
      request?.onError?.(d.error as { code?: number, message?: string })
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
          this.closeOurselves(connection)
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
    // Before any gate below: a pressed stop, cancel or pause ends a start still being checked, sent or not.
    noteSocketRequest(method, options?.params)

    if (!options?.urgent && (this.store.state.socket.disconnecting || this.store.state.socket.connecting)) {
      consola.debug(`${this.logPrefix} Socket emit denied, in disconnecting state:`, method, options)

      return
    }

    // A session that ended while a stop holds its connection has no other say over the printer (KAN-13825). Only over that
    // session's own connection: a printer open at its own address needs none, whatever was opened through Muon3D before.
    if (method !== 'printer.emergency_stop' && cloudState.endedPage && cloudState.endedPage === cloudState.activePrinterId && !cloudState.account &&
      isManagedApiUrl(this.store.state.config.apiUrl)) {
      if (ACTS.test(method)) EventBus.$emit("You're signed out.", { type: 'warning', timeout: 5000 })
      return Promise.resolve(undefined)
    }

    // Every such command of the page, the header, a key or a dialog leaves here, for the open printer only.
    const waiting = ACTS.test(method) ? pageWaitsFor() : null
    if (waiting) {
      EventBus.$emit(`Not sent. ${notOpenYet(waiting)}`, { type: 'warning', timeout: 5000 })
      return Promise.resolve(undefined)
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
      if (options?.quiet) request.quiet = true
      if (options?.onError) request.onError = options.onError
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
      if (numberDrafts.active && (ACTS.test(method) || method === 'printer.emergency_stop')) {
        // After everything this press still sends: a stop goes other ways too. Nothing here can reach the request.
        const draft = numberDrafts.active
        queueMicrotask(() => {
          try { if (numberDrafts.active === draft) draft.refuse() } catch (error) { consola.error(error) }
        })
      }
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
  /** Asked after each open, and marks the connection when it is the printer meant. */
  opened?: (socketUrl: string, connection: object) => Promise<'same' | 'different' | 'silent'>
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
  /** A background read: an error answer is not told to the person. */
  quiet?: boolean;
  /** Told the printer's error answer, before the request settles with `undefined`. */
  onError?: (error: { code?: number, message?: string }) => void;
}

interface Request {
  id: number;
  method?: string;
  dispatch?: string;
  commit?: string;
  params?: any;
  wait?: string;
  handMove?: boolean;
  quiet?: boolean;
  resolve?: (result: unknown) => void;
  onError?: NotifyOptions['onError'];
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
