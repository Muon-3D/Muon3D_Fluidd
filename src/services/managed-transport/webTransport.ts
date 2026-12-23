import type { ManagedIrohRelay, PrinterSocket, PrinterTransport, UploadProgress } from './types'
import { RequestExpired } from './types'

/**
 * KAN-9628: a printer on this network reached over WebTransport, as a `PrinterTransport`.
 *
 * The request framing is the relay's own: `muon/gateway/1` lives in muon-link-web, which (`dial`) opens the
 * WebTransport session to `https://<private IPv4>:<port>/muon/wt/1`, pins the printer's certificate by the hashes the
 * Muon3D service reports, checks the printer's identity itself, and runs the same client codec over one bidirectional
 * stream per request or socket. What `dial` returns is the very adapter the relay path uses (`IrohPrinter`), so the
 * headers, body, upload progress and socket handling are shared, not copied. Nothing here frames bytes.
 *
 * Like the relay transport, a session that dies is dropped and the next request dials again, with backoff, from fresh
 * addresses and hashes (`refresh`). Only a dead session counts: muon-link-web rejects kind "lost" (message "wt: closed")
 * when it cannot open a stream; kind "protocol" is one stream failing, and a refusal arrives as a 403 answer.
 */
export type WebTransportDial = (url: string, certHashes: string[], printerId: string) => Promise<ManagedIrohRelay>

/** Where to dial: the printer's addresses on this network, its port and pinned certificate hashes. */
export interface WebTransportTarget {
  addrs: ReadonlyArray<string>;
  port: number;
  certHashes: string[];
}

export interface WebTransportOptions {
  printerId: string;
  target: WebTransportTarget;
  dial: WebTransportDial;
  /** Builds the session URL; null skips an address. */
  urlFor: (addr: string, port: number) => string | null;
  /** The whole budget for connecting, across every address (they are raced). */
  budgetMs?: number;
  /** A fresh target for a redial (the service's nearby list, read again), or null to dial the last one again. */
  refresh?: () => Promise<WebTransportTarget | null>;
  /** The most a redial waits for `refresh` before dialling the last target (a LAN-only page with the internet down). */
  refreshBudgetMs?: number;
  /** The wait before a redial after this many failed dials in a row; the relay's backoff by default. */
  backoffMs?: (failures: number) => number;
  /** Prove the session with `/server/info` before it counts. False for the emergency stop, which waits for nothing. */
  probe?: boolean;
  /** Whether the browser is still asking the person about the local network (Chrome 147+ gates WebTransport too). */
  asking?: () => Promise<boolean>;
}

/** One overall budget for opening the session, whatever the number of addresses. */
export const WT_CONNECT_BUDGET_MS = 7_000
/** muon-link-web's own limit on setting a session up: a dial that ran this long was not refused. */
const WT_CLIENT_LIMIT_MS = 9_500
/** After such a failure, how long an answer is still looked for. */
const WT_DISMISSED_MS = 2_000
/** How long the browser's local-network question is waited for, as on the plain way. */
export const WT_ASK_MS = 45_000
const MAX_REDIAL_DELAY_MS = 30_000
/**
 * KAN-12810: a printer with its socket open says something about every second. This long without a word and it is
 * asked for `/server/info`; unanswered this long too, the session is dead. Chrome alone takes about 30 s to say so.
 */
export const WT_QUIET_MS = 2_500
export const WT_ANSWER_MS = 2_500
const WT_WATCH_MS = 500
/** A session that lived this long was a good one: the next redial starts without a wait again. */
export const WT_STABLE_MS = 30_000
/** A redial waits this long at most for the service's answer: the cloud may be unreachable while the LAN is not. */
export const WT_REFRESH_BUDGET_MS = 2_000
const defaultBackoff = (failures: number) => Math.min(MAX_REDIAL_DELAY_MS, 1000 * 2 ** (failures - 1))

/** The one signal that a session is dead: kind "lost", or "wt: closed". */
export function webTransportSessionLost (error: unknown): boolean {
  const e = error as { kind?: unknown, message?: unknown } | null
  if (!e) return false
  if (e.kind === 'lost') return true
  return typeof e.message === 'string' && /^wt: closed/.test(e.message)
}

/** Every transport not yet closed: its session is closed as the page is left (KAN-12988). */
const transports = new Set<WebTransportPrinterTransport>()
/** The page is being left: nothing is dialled. A page brought back (`pageshow`) dials again. */
let leaving = false
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    leaving = true
    for (const transport of transports) transport.leave()
  })
  window.addEventListener('pageshow', () => { leaving = false })
}

export class WebTransportPrinterTransport implements PrinterTransport {
  private relay: ManagedIrohRelay | null = null
  private dialling: Promise<ManagedIrohRelay> | null = null
  private ended = false
  private failures = 0
  /** A session has been up: whatever comes next is a redial, from a target read again. */
  private hadSession = false
  private nextDialAt = 0
  private upSince = 0
  private target: WebTransportTarget
  /** When the printer last said or took anything. */
  private heard = 0
  private watch: ReturnType<typeof setInterval> | null = null
  private asked = false
  /** Emergency stops on their way over each session: it is not taken down under one. */
  private readonly stops = new WeakMap<ManagedIrohRelay, number>()
  /** Each socket with the session it runs on: a session's end closes its own and no other. */
  private readonly sockets = new Map<PrinterSocket, ManagedIrohRelay>()
  /** The address that answered. */
  addr = ''

  private constructor (private readonly o: WebTransportOptions) {
    this.target = o.target
    transports.add(this)
  }

  /** Opens the session: every address is tried at once, and the first that sets up and answers wins. */
  static async connect (o: WebTransportOptions): Promise<WebTransportPrinterTransport> {
    const transport = new WebTransportPrinterTransport(o)
    await transport.ensure()
    return transport
  }

  /** Whether a session is up. */
  get live (): boolean {
    return !!this.relay && !this.relay.closed
  }

  /** Whether a session is being dialled. */
  get pending (): boolean {
    return !!this.dialling
  }

  get closed (): boolean {
    return this.ended
  }

  async fetch (path: string, init?: RequestInit, progress?: UploadProgress, sending?: () => void): Promise<Response> {
    const stop = path.includes('emergency_stop')
    const relay = await this.ensure()
    if (stop) this.stops.set(relay, (this.stops.get(relay) ?? 0) + 1)
    try {
      // Given up while the session was dialled: nothing of it is sent.
      if (init?.signal?.aborted && init.signal.reason instanceof RequestExpired) throw init.signal.reason
      // KAN-12607: a request that must not arrive late takes the session with it, at once: what is queued on it goes too.
      const expired = () => { if (init?.signal?.reason instanceof RequestExpired) this.drop(relay) }
      init?.signal?.addEventListener('abort', expired)
      try {
        const say: [] | [() => void] = sending ? [sending] : []
        const response = await relay.fetch(path, init, progress && ((sent, total) => {
          this.hear(relay)
          progress(sent, total)
        }), ...say)
        this.hear(relay)
        return response
      } catch (error) {
        this.noteFailure(relay, error)
        throw error
      } finally {
        init?.signal?.removeEventListener('abort', expired)
      }
    } finally {
      if (stop) this.stops.set(relay, this.stops.get(relay)! - 1)
    }
  }

  async openWebSocket (path: string): Promise<PrinterSocket> {
    const relay = await this.ensure()
    try {
      const socket = await relay.openWebSocket(path)
      if (this.ended) {
        socket.close()
        throw new Error('WebTransport printer connection is closed')
      }
      // Its session was dropped while it opened: nothing would ever close it.
      if (this.relay !== relay) {
        socket.close()
        throw new Error('wt: closed')
      }
      this.sockets.set(socket, relay)
      this.hear(relay)
      socket.addEventListener('message', () => this.hear(relay))
      socket.addEventListener('close', () => this.sockets.delete(socket))
      this.watch ??= setInterval(() => this.listen(), WT_WATCH_MS)
      return socket
    } catch (error) {
      this.noteFailure(relay, error)
      throw error
    }
  }

  /**
   * WebKit does not close a left page's sessions: they would keep the printer's few places for this address until they
   * time out, and the next page would be refused. A stop on its way is left to arrive.
   */
  leave () {
    const relay = this.relay
    if (!relay || this.stops.get(relay)) return
    this.relay = null
    this.nextDialAt = 0
    this.unwatch()
    closeQuietly(relay)
    for (const socket of this.sockets.keys()) socket.close()
    this.sockets.clear()
  }

  close () {
    this.ended = true
    transports.delete(this)
    this.unwatch()
    const relay = this.relay
    this.relay = null
    for (const socket of this.sockets.keys()) socket.close()
    this.sockets.clear()
    closeQuietly(relay)
  }

  /** The live session, dialling one when there is none (once, with backoff after failures). */
  private ensure (): Promise<ManagedIrohRelay> {
    if (this.ended) return Promise.reject(new Error('WebTransport printer connection is closed'))
    if (this.relay && !this.relay.closed) return Promise.resolve(this.relay)
    if (leaving) return Promise.reject(new Error('wt: the page is being left'))
    if (this.relay) this.drop(this.relay)
    if (!this.dialling) {
      const dial = this.redial()
      this.dialling = dial
      const done = () => { if (this.dialling === dial) this.dialling = null }
      dial.then(done, done)
    }
    return this.dialling
  }

  private async redial (): Promise<ManagedIrohRelay> {
    const wait = this.nextDialAt - Date.now()
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
    if (this.ended) throw new Error('WebTransport printer connection is closed')
    try {
      if ((this.failures > 0 || this.hadSession) && this.o.refresh) {
        // The addresses or the certificate may have changed (a new lease, a rotated certificate): read them again.
        try {
          this.target = (await withinMs(this.o.refresh(), this.o.refreshBudgetMs ?? WT_REFRESH_BUDGET_MS)) ?? this.target
        } catch { /* the last target is still the best there is */ }
      }
      const { relay, addr } = await this.race(this.target)
      if (this.ended || leaving) {
        closeQuietly(relay)
        throw new Error('WebTransport printer connection is closed')
      }
      this.relay = relay
      this.hadSession = true
      this.addr = addr
      // The waiting time stands until this session has lived: a flapping link must not redial every few seconds.
      this.upSince = Date.now()
      return relay
    } catch (error) {
      this.failures += 1
      this.nextDialAt = Date.now() + (this.o.backoffMs ?? defaultBackoff)(this.failures)
      throw error
    }
  }

  /**
   * Every address at once, inside one budget. The first whose dial and `/server/info` probe both succeed wins. A session
   * that comes up after that (the others, or one past the budget) is closed, never left open.
   */
  private async race (target: WebTransportTarget): Promise<{ relay: ManagedIrohRelay, addr: string }> {
    let asked = this.o.asking ? await this.o.asking() : false
    const until = Date.now() + WT_ASK_MS
    for (;;) {
      const began = Date.now()
      try {
        // While the question is open the clock does not run.
        return await this.raceOnce(target, asked ? this.answered(until) : undefined)
      } catch (error) {
        // The client's own connect limit can run out with the question still open: dial once more.
        if (!asked || Date.now() >= until || this.ended) throw error
        // Failed before the client's own limit: refused, or the question was put away. It is not raised again: only
        // an answer (the permission changing) starts another dial. The printer also limits handshakes. A moment is
        // given for an answer on its way; after that the other ways are offered, not 45 s later.
        if (Date.now() - began < WT_CLIENT_LIMIT_MS) {
          await this.answered(Math.min(until, Date.now() + WT_DISMISSED_MS))
          if (await this.o.asking!()) throw error
        }
        asked = await this.o.asking!()
      }
    }
  }

  private async answered (until: number): Promise<void> {
    while (Date.now() < until && await this.o.asking!()) await new Promise(resolve => setTimeout(resolve, 250))
  }

  private raceOnce (target: WebTransportTarget, clock?: Promise<void>): Promise<{ relay: ManagedIrohRelay, addr: string }> {
    const urls = target.addrs.map(addr => ({ addr, url: this.o.urlFor(addr, target.port) })).filter((u): u is { addr: string, url: string } => !!u.url)
    return new Promise((resolve, reject) => {
      let settled = false
      let pending = urls.length
      let last: unknown = new Error('wt: no address')
      if (!pending) return reject(last)
      let timer: ReturnType<typeof setTimeout> | undefined
      const start = () => {
        if (settled) return
        timer = setTimeout(() => {
          if (settled) return
          settled = true
          reject(new Error('wt: timed out'))
        }, this.o.budgetMs ?? WT_CONNECT_BUDGET_MS)
      }
      if (clock) clock.then(start, start)
      else start()
      for (const { addr, url } of urls) {
        this.attempt(url, target.certHashes).then(relay => {
          if (settled) return closeQuietly(relay)
          settled = true
          clearTimeout(timer)
          resolve({ relay, addr })
        }, error => {
          last = error
          if (--pending === 0 && !settled) {
            settled = true
            clearTimeout(timer)
            reject(last)
          }
        })
      }
    })
  }

  /** One address: the session, then a request to prove it carries one. A session that fails the probe is closed. */
  private async attempt (url: string, certHashes: string[]): Promise<ManagedIrohRelay> {
    const relay = await this.o.dial(url, certHashes, this.o.printerId)
    if (this.o.probe === false) return relay
    try {
      await relay.fetch('/server/info')
    } catch (error) {
      closeQuietly(relay)
      throw error
    }
    return relay
  }

  /** Only the current session's word is the printer speaking now: an old one's, heard late, is not. */
  private hear (relay: ManagedIrohRelay) {
    if (this.relay === relay) this.heard = Date.now()
  }

  /** Only a dead session ends it: one stream failing, an answer of 403, an abort, are the request's. */
  private noteFailure (relay: ManagedIrohRelay, error: unknown) {
    if (webTransportSessionLost(error)) this.drop(relay)
  }

  private unwatch () {
    if (this.watch) clearInterval(this.watch)
    this.watch = null
  }

  private listen () {
    if (!this.sockets.size) return this.unwatch()
    const relay = this.relay
    if (!relay || this.asked || this.stops.get(relay) || Date.now() - this.heard < WT_QUIET_MS) return
    this.asked = true
    const began = Date.now()
    // Any answer, a refusal too, is the printer speaking.
    withinMs(relay.fetch('/server/info').then(() => true), WT_ANSWER_MS).then(answered => {
      if (answered) this.hear(relay)
      // Far past its time, the page itself was asleep: that says nothing about the printer.
      else if (this.heard < began && !this.stops.get(relay) && Date.now() - began < 2 * WT_ANSWER_MS) this.drop(relay)
    }, error => this.noteFailure(relay, error)).finally(() => { this.asked = false })
  }

  private drop (relay: ManagedIrohRelay) {
    if (this.relay === relay) {
      this.relay = null
      this.failures = Date.now() - this.upSince < WT_STABLE_MS ? this.failures + 1 : 0
      this.nextDialAt = this.failures ? Date.now() + (this.o.backoffMs ?? defaultBackoff)(this.failures) : 0
    }
    closeQuietly(relay)
    for (const [socket, session] of this.sockets) {
      if (session !== relay) continue
      this.sockets.delete(socket)
      socket.close()
    }
  }
}

/** `work`'s answer, or null once `ms` pass (its result is then dropped; a rejection is dropped too). */
export function withinMs<T> (work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  work.catch(() => {})
  return Promise.race([
    work,
    new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms) })
  ]).finally(() => clearTimeout(timer))
}

function closeQuietly (relay: ManagedIrohRelay | null) {
  try { relay?.close() } catch { /* already closed */ }
}
