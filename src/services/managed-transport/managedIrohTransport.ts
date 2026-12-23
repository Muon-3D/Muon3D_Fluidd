import { policyRefusal, requestRefused, routePolicyText } from './refusal'
import { RequestExpired } from './types'
import type {
  AuthorizedManagedRelaySession,
  ManagedIrohEndpoint,
  ManagedIrohRelay,
  ManagedIrohTransportOptions,
  ManagedTransportConnection,
  ManagedTransportRequestUsage,
  ManagedTransportStatus,
  ManagedTransportUsage,
  PrinterSocket,
  PrinterTransport,
  UploadProgress
} from './types'

/** The longest wait between two dials of the same printer. */
const MAX_DIAL_DELAY_MS = 30_000

/**
 * KAN-6081: a grant lives 12 h and every ask mints (and pushes to the printer)
 * a new one, so a redial reuses the grant it holds until it is this old, or
 * until the console saw the printer go offline and come back.
 */
export const REGRANT_AFTER_MS = 10 * 60_000

/** A relay that fails sooner than this after its dial counts as a failed dial for backoff. */
export const STABLE_AFTER_MS = 30_000

/** A session this close to its expiry is renewed before a dial. */
const EXPIRY_MARGIN_MS = 60_000

/** The longest wait the flap backoff adds between two dials. */
export const MAX_FLAP_DELAY_MS = 60_000

/**
 * Dials that fail in a row before a new handoff is asked for. The grant lasts
 * hours, so a failed dial is usually the path, not the grant; but a printer
 * that restarted has forgotten it, and only a new handoff gets back in.
 */
const REAUTHORIZE_AFTER_FAILURES = 2

/**
 * How long a redial waits for a fresh grant before dialling with the one it
 * has. The console answers only once the printer holds the grant, so a printer
 * that is slow to answer must not hold a path that could be open (same Wi-Fi).
 */
export const REGRANT_WAIT_MS = 8_000

/**
 * Contract-only browser adapter for an authorized managed relay session.
 * Endpoint creation is delayed until selected-printer traffic begins. It owns
 * no discovery, account, grant, loopback, encryption, or device-side logic.
 *
 * A relay that fails a request is assumed gone: it is dropped, and the next
 * request dials the printer again, with backoff. Once dropped, a connection
 * is never reused, because a dead one fails every request at once and only a
 * reload used to recover.
 */
export class ManagedIrohPrinterTransport implements PrinterTransport {
  private readonly options: ManagedIrohTransportOptions
  private session: AuthorizedManagedRelaySession
  private endpoint: ManagedIrohEndpoint | null = null
  private relayPromise: Promise<ManagedIrohRelay> | null = null
  private readonly dialled = new WeakMap<Promise<ManagedIrohRelay>, ManagedIrohRelay>()
  private selectionGeneration = 0
  private failedDials = 0
  /** A relay has been up: the printer's grant for this key may since have lapsed or been forgotten. */
  private hadRelay = false
  private nextDialAt = 0
  /** KAN-6081: when the session in hand was granted by the console (the handoff counts), and the presence epoch then. */
  private grantedAt = Date.now()
  private grantedEpoch: number
  /** The grant in hand is suspect: a relay on it fell fast, or the printer refused a request on it. */
  private grantSuspect = false
  /** Relays that went up and fell again within STABLE_AFTER_MS, in a row. */
  private flaps = 0
  private relayUpAt = 0
  private readonly sockets = new Set<PrinterSocket>()
  /** Relays dropped or found closed: nothing they still say is about the printer's connection now. */
  private readonly gone = new WeakSet<Promise<ManagedIrohRelay>>()
  private currentStatus: ManagedTransportStatus = {
    contractVersion: 'managed-iroh/v1',
    connection: 'idle',
    usage: 'IdleStatus'
  }

  constructor (options: ManagedIrohTransportOptions) {
    this.options = options
    this.session = options.authorizedSession
    this.grantedEpoch = options.presenceEpoch?.() ?? 0
  }

  get status (): ManagedTransportStatus {
    return { ...this.currentStatus }
  }

  fetch (path: string, init?: RequestInit, progress?: UploadProgress, sending?: () => void): Promise<Response> {
    return this.fetchWithUsage(path, init, 'Http', progress, sending)
  }

  async fetchWithUsage (
    path: string,
    init: RequestInit | undefined,
    usage: ManagedTransportRequestUsage,
    progress?: UploadProgress,
    sending?: () => void
  ): Promise<Response> {
    this.assertOpen()
    this.updateStatus('connecting', usage)
    const relay = this.relay()
    let sent = false
    try {
      const open = await relay
      // Aborted while it was dialling: nothing goes out, and the new connection is fine.
      if (init?.signal?.aborted) throw init.signal.reason
      sent = true
      // The relay says when the request leaves it: one whose radio has gone sends nothing.
      const say: [] | [() => void] = sending ? [sending] : []
      const response = await open.fetch(path, init, progress, ...say)
      this.assertOpen()
      if (response.status === 401 || response.status === 403) {
        // Inspect a copy so the caller still receives the printer's original explanation.
        const policy = response.status === 403 && await response.clone().text().then(routePolicyText, () => false)
        if (!policy) this.noteRefused(relay)
      } else if (this.relayPromise === relay && this.relayUpAt > 0 && Date.now() - this.relayUpAt >= STABLE_AFTER_MS) {
        // An answer from a relay that has stayed up: the path is good, so failed dials stop counting.
        this.failedDials = 0
        this.flaps = 0
      }
      this.answeredOn(relay)
      return response
    } catch (error) {
      // Cancelling an upload or file read must not disconnect every other
      // caller of a shared relay, including the dashboard socket. One that
      // must not arrive late is the exception (KAN-12607).
      if (init?.signal?.aborted && !(sent && init.signal.reason instanceof RequestExpired)) throw error
      // A permission refusal is an answer, not a dead path: the relay stays.
      const denied = policyRefusal(error)
      if (denied || requestRefused(error)) {
        if (!denied) this.noteRefused(relay)
        this.answeredOn(relay)
        throw error
      }
      // The printer ended this one request's stream (QUIC STOP_SENDING or
      // RESET_STREAM): the connection is still up, and dropping it would fail
      // every other request in flight on it with "closed".
      if (isStreamLevelError(error)) throw error
      this.dropRelay(relay, !!init?.signal?.aborted && init.signal.reason instanceof RequestExpired)
      this.markUnavailableUnlessClosed()
      throw error
    }
  }

  async openWebSocket (path: string): Promise<PrinterSocket> {
    this.assertOpen()
    this.updateStatus('connecting', 'WebSocket')
    const relay = this.relay()
    let socket: PrinterSocket
    try {
      socket = await (await relay).openWebSocket(path)
      if (this.currentStatus.connection === 'closed') {
        socket.close()
        throw new Error('Managed Iroh printer selection closed before socket was ready')
      }
    } catch (error) {
      if (requestRefused(error)) {
        this.noteRefused(relay)
        this.answeredOn(relay)
        throw error
      }
      this.dropRelay(relay)
      this.markUnavailableUnlessClosed()
      throw error
    }
    // Its relay was dropped while it opened: it is not handed out. One only retired by a refusal is still up, and a
    // first open is not tried again: it keeps its socket.
    if (this.gone.has(relay)) {
      socket.close()
      throw new Error('Managed Iroh relay was replaced before socket was ready')
    }
    this.sockets.add(socket)
    this.updateStatus('connected', 'WebSocket')
    socket.addEventListener('close', () => {
      this.sockets.delete(socket)
      if (this.currentStatus.connection !== 'closed') this.answeredOn(relay)
    })
    return socket
  }

  close () {
    this.selectionGeneration += 1
    const endpoint = this.endpoint
    this.endpoint = null
    for (const socket of this.sockets) socket.close()
    this.sockets.clear()
    this.relayPromise?.then(relay => relay.close()).catch(() => {})
    endpoint?.close()
    this.relayPromise = null
    this.updateStatus('closed', 'IdleStatus')
  }

  private relay (): Promise<ManagedIrohRelay> {
    // A relay that closed itself (a cancelled Bluetooth upload closes the
    // session) is dead: dial a new one now, so the very next call works.
    if (this.relayPromise && this.dialled.get(this.relayPromise)?.closed) {
      this.gone.add(this.relayPromise)
      this.relayPromise = null
    }
    if (!this.relayPromise) {
      const dial = this.dial(this.selectionGeneration)
      this.relayPromise = dial
      dial.then(relay => { this.dialled.set(dial, relay) }, () => {})
      // A failed dial is not kept: the next request dials again.
      dial.catch(() => {
        if (this.relayPromise === dial) this.relayPromise = null
      })
    }
    return this.relayPromise
  }

  private assertOpen () {
    if (this.currentStatus.connection === 'closed') throw new Error('Managed Iroh printer selection is closed')
  }

  private async dial (generation: number): Promise<ManagedIrohRelay> {
    const closed = () => new Error('Managed Iroh printer selection closed before endpoint was ready')
    const wait = this.nextDialAt - Date.now()
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
    if (generation !== this.selectionGeneration) throw closed()
    try {
      if (this.failedDials >= REAUTHORIZE_AFTER_FAILURES && this.options.reauthorize) {
        this.session = await this.options.reauthorize()
        this.noteGranted()
        if (generation !== this.selectionGeneration) throw closed()
      } else if (this.hadRelay && this.grantIsStale() && (this.options.regrant ?? this.options.reauthorize)) {
        // KAN-3636: a printer admits a signed-in owner only while it holds the
        // console's grant for this browser's key, and it forgets one when it
        // restarts or the grant lapses. A redial that goes out without asking
        // again reaches the printer as a stranger: over the same Wi-Fi that is
        // the "let this device in" prompt on the panel. So every redial asks
        // first. Best effort: a console that is slow or down must not stop a
        // direct path that may still work.
        const fresh = await this.regrant()
        if (generation !== this.selectionGeneration) throw closed()
        if (fresh) {
          this.session = fresh
          this.noteGranted()
        }
      }
      let endpoint = this.endpoint
      if (!endpoint) {
        endpoint = await this.options.createEndpoint()
        if (generation !== this.selectionGeneration) {
          endpoint.close()
          throw closed()
        }
        this.endpoint = endpoint
      }
      const relay = await endpoint.openRelay(this.session)
      if (generation !== this.selectionGeneration) {
        relay.close()
        throw closed()
      }
      // A dial that went through is not yet a good path: failedDials stays
      // until the relay has stayed up (see dropRelay), or a relay that dies
      // at once never counts toward asking for a new handoff.
      this.nextDialAt = 0
      this.hadRelay = true
      this.relayUpAt = Date.now()
      return relay
    } catch (error) {
      if (generation === this.selectionGeneration) {
        this.failedDials += 1
        this.nextDialAt = Date.now() + Math.min(MAX_DIAL_DELAY_MS, 1000 * 2 ** (this.failedDials - 1))
      }
      throw error
    }
  }

  /**
   * The printer refused a request (401/403) on this grant. It is suspect, and a failed dial counts toward asking for a
   * new handoff. A grant the printer forgot would otherwise leave a live relay refused for ever: nothing redials. So a
   * grant older than STABLE_AFTER_MS is retired once (the relay is closed a little later, so the refused answer can
   * still be read) and the next dial renews it. A grant just minted is left alone: this is then a real permission
   * answer, and it must not loop.
   */
  private noteRefused (relay: Promise<ManagedIrohRelay>) {
    // KAN-9638: a grantless session that no new handoff can turn into a grant
    // (printer off the account, or the cloud out of reach) has nothing to
    // renew, so a refusal on it is the printer's answer: an open guest is
    // refused Owner-only calls for good. Retiring its relay renewed nothing,
    // and the redial rebuilt the browser endpoint, which hung up the Bluetooth
    // link about every 30 s and on every page switch. A grantless session on
    // the owner's own printer (its ask missed the grace) still retires once,
    // so the redial's handoff can bring the owner's grant.
    if (this.session.grantless && this.session.regrantable === false) return
    // An old relay's refusal says nothing about the grant in hand now.
    if (this.isOld(relay)) return
    this.grantSuspect = true
    if (Date.now() - this.grantedAt < STABLE_AFTER_MS || this.relayPromise !== relay) return
    this.failedDials += 1
    this.relayPromise = null
    setTimeout(() => { relay.then(r => r.close()).catch(() => {}) }, 5000)
  }

  private grantIsStale (): boolean {
    if (this.grantSuspect || Date.now() - this.grantedAt >= REGRANT_AFTER_MS) return true
    // A grant about to lapse is not worth dialling with.
    const expires = Date.parse(this.session.expiresAt)
    if (Number.isFinite(expires) && expires - Date.now() < EXPIRY_MARGIN_MS) return true
    return (this.options.presenceEpoch?.() ?? 0) !== this.grantedEpoch
  }

  private noteGranted () {
    this.grantedAt = Date.now()
    this.grantSuspect = false
    this.grantedEpoch = this.options.presenceEpoch?.() ?? 0
  }

  private async regrant (): Promise<AuthorizedManagedRelaySession | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        (this.options.regrant ?? this.options.reauthorize)!(),
        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), REGRANT_WAIT_MS) })
      ])
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  /** Dropped, found closed, or another relay has taken its place. One retired by a refusal is not old until then. */
  private isOld (relay: Promise<ManagedIrohRelay>): boolean {
    return this.gone.has(relay) || (!!this.relayPromise && this.relayPromise !== relay)
  }

  /** An answer on `relay`: the connection's status, unless that relay is an old one. */
  private answeredOn (relay: Promise<ManagedIrohRelay>) {
    if (!this.isOld(relay)) this.updateStatus('connected', 'IdleStatus')
  }

  /**
   * A request failed on `relay`: close it, so the next request dials a new one. One already retired stays up for the
   * answers still on it, unless a request on it `expired`: that must not arrive late, so it closes at once.
   */
  private dropRelay (relay: Promise<ManagedIrohRelay>, expired = false) {
    const current = this.relayPromise === relay
    this.gone.add(relay)
    if (current || expired) relay.then(r => r.close()).catch(() => {})
    if (!current) return
    this.relayPromise = null
    // KAN-6081: a relay that fell soon after its dial is a failed dial, whatever
    // the dial itself said; without this the status poll redialled every 3 s.
    if (this.relayUpAt > 0) {
      if (Date.now() - this.relayUpAt < STABLE_AFTER_MS) {
        this.flaps += 1
        // Fell soon after its dial: a failed dial for the handoff rule, and the grant is suspect (a rebooted printer forgot it).
        this.failedDials += 1
        this.grantSuspect = true
        this.nextDialAt = Math.max(this.nextDialAt, Date.now() + Math.min(MAX_FLAP_DELAY_MS, 1000 * 2 ** this.flaps))
      } else {
        this.flaps = 0
        this.failedDials = 0
      }
      this.relayUpAt = 0
    }
  }

  /** Called after dropRelay: a relay still held is a newer one, and an old one's failure says nothing about it. */
  private markUnavailableUnlessClosed () {
    if (!this.relayPromise && this.currentStatus.connection !== 'closed') {
      this.updateStatus('unavailable', 'IdleStatus')
    }
  }

  private updateStatus (
    connection: ManagedTransportConnection,
    usage: ManagedTransportUsage
  ) {
    this.currentStatus = {
      contractVersion: 'managed-iroh/v1',
      connection,
      usage
    }
    this.options.onStatusChange?.(this.status)
  }
}

/**
 * Whether an error ended one request's QUIC stream rather than the
 * connection: quinn's "sending stopped by peer: error N" (STOP_SENDING) and
 * "stream reset by peer: error N" (RESET_STREAM), as muon_link_web reports them.
 */
export function isStreamLevelError (error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return /\b(sending stopped|stream reset) by peer\b/.test(message)
}
