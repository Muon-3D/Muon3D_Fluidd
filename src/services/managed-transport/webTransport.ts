import { isStreamLevelError } from './managedIrohTransport'
import { requestRefused } from './refusal'
import type { ManagedIrohRelay, PrinterSocket, PrinterTransport, UploadProgress } from './types'

/**
 * KAN-9628: a printer on this network reached over WebTransport, as a `PrinterTransport`.
 *
 * The request framing is the relay's own: `muon/gateway/1` lives in muon-link-web, which (`dial`) opens the
 * WebTransport session to `https://<private IPv4>:<port>/muon/wt/1`, pins the printer's certificate by the hashes the
 * Muon3D service reports, and runs the same client codec over one bidirectional stream per request or socket. What
 * `dial` returns is the very adapter the relay path uses (`IrohPrinter`), so the headers, body, upload progress and
 * socket handling are shared, not copied. Nothing here frames bytes.
 *
 * Unlike the relay transport this one never redials by itself: a session that fails is closed, and the page opens the
 * printer again (the reconnect control), which tries the addresses afresh.
 */
export type WebTransportDial = (url: string, certHashes: string[], printerId: string) => Promise<ManagedIrohRelay>

export interface WebTransportConnectOptions {
  /** The printer's private IPv4 addresses, in the order to try. */
  addrs: ReadonlyArray<string>;
  port: number;
  certHashes: string[];
  printerId: string;
  dial: WebTransportDial;
  /** How long one address may take to answer. */
  timeoutMs?: number;
  /** Builds the session URL; null skips an address. */
  urlFor: (addr: string, port: number) => string | null;
}

/** How long one address gets to set up and answer a first request. */
export const WT_DIAL_TIMEOUT_MS = 6_000

export class WebTransportPrinterTransport implements PrinterTransport {
  private relay: ManagedIrohRelay | null
  private readonly sockets = new Set<PrinterSocket>()
  /** The address that answered. */
  readonly addr: string

  private constructor (relay: ManagedIrohRelay, addr: string) {
    this.relay = relay
    this.addr = addr
  }

  /**
   * The first address that sets up a session and answers a request. Rejects with the last error (or "wt: no address")
   * when none does, closing every session it opened on the way.
   */
  static async connect (o: WebTransportConnectOptions): Promise<WebTransportPrinterTransport> {
    let last: unknown = new Error('wt: no address')
    for (const addr of o.addrs) {
      const url = o.urlFor(addr, o.port)
      if (!url) continue
      let relay: ManagedIrohRelay | null = null
      try {
        relay = await withTimeout(o.dial(url, o.certHashes, o.printerId), o.timeoutMs ?? WT_DIAL_TIMEOUT_MS)
        // Answering is the test: a session that opens but cannot carry a request is no route.
        await withTimeout(relay.fetch('/server/info'), o.timeoutMs ?? WT_DIAL_TIMEOUT_MS)
        return new WebTransportPrinterTransport(relay, addr)
      } catch (error) {
        last = error
        try { relay?.close() } catch { /* already closed */ }
      }
    }
    throw last
  }

  get closed (): boolean {
    return this.relay === null
  }

  async fetch (path: string, init?: RequestInit, progress?: UploadProgress): Promise<Response> {
    const relay = this.assertOpen()
    try {
      return await relay.fetch(path, init, progress)
    } catch (error) {
      this.noteFailure(error, init?.signal)
      throw error
    }
  }

  async openWebSocket (path: string): Promise<PrinterSocket> {
    const relay = this.assertOpen()
    try {
      const socket = await relay.openWebSocket(path)
      if (!this.relay) {
        socket.close()
        throw new Error('WebTransport printer connection is closed')
      }
      this.sockets.add(socket)
      socket.addEventListener('close', () => this.sockets.delete(socket))
      return socket
    } catch (error) {
      this.noteFailure(error)
      throw error
    }
  }

  close () {
    const relay = this.relay
    this.relay = null
    for (const socket of this.sockets) socket.close()
    this.sockets.clear()
    try { relay?.close() } catch { /* already closed */ }
  }

  private assertOpen (): ManagedIrohRelay {
    if (!this.relay || this.relay.closed) throw new Error('WebTransport printer connection is closed')
    return this.relay
  }

  /** A failure that is the session's, not one request's, ends the session. */
  private noteFailure (error: unknown, signal?: AbortSignal | null) {
    if (signal?.aborted || isStreamLevelError(error)) return
    // A permission refusal is an answer, not a dead session.
    if (requestRefused(error)) return
    this.close()
  }
}

function withTimeout<T> (work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    work,
    new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('wt: timed out')), ms) })
  ]).finally(() => clearTimeout(timer))
}
