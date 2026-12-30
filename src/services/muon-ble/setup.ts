/**
 * Setting a new printer up over Bluetooth from the hosted page (ADR 0032 D7,
 * KAN-436).
 *
 * A new M1 is on no Wi-Fi, and before setup completes muon-link admits an
 * unknown key to `muon/gateway/1` when, and only when, the connection came in
 * over Bluetooth. So this page links the printer's radio to its own Iroh
 * endpoint, dials the gateway over it, and reads the session's SEC-7
 * comparison value: the six characters the printer's screen shows for the
 * same connection. The person checks the two match before anything but a
 * read of the setup state is sent; a lookalike device in the middle holds two
 * connections with two different values, so it cannot make them agree.
 *
 * What a setup session reaches is only `/server/muon/setup[/…]` and
 * `/server/muon/link[/…]`, with no websocket, and muon-link hangs it up when
 * setup completes.
 */
import { relayUrlForBluetooth } from '@/services/muon-cloud/relay'
import { browserEndpoint, IrohPrinter } from '@/services/muon-cloud/iroh'
import { cloudState } from '@/services/muon-cloud/state'
import { registerEndpointBusy } from '@/services/muon-cloud/endpoint-hooks'
import { SETUP_PATH, type SetupTransport } from '@/services/muon-setup/client'
import { COMPLETE_GRACE_MS, PENDING_TIMEOUT_MS, SETTLE_TIMEOUT_MS, isPendingState, isUndecidedAt, saysCompleteTooEarly, settleIntervalFor } from '@/services/muon-setup/types'
import type { SetupState } from '@/services/muon-setup/types'
import { bluetoothHungUp, openBleLink, printerNotReady, takesBleLinks, type BleCapableEndpoint, type BleLinkHandle } from './link'
import { setupLinks } from './setup-running'
import { ConnectTiming } from './timing'
import type { NearbyPrinter } from './nearby'

/** A live setup session over Bluetooth. */
export interface BleSetupSession {
  printerId: string;
  /** This page's own id on the connection: the characters to compare are bound to both ends (muon-setup/compare.ts). */
  pageId: string;
  /** The comparison value, six symbols with no space: `F6QTDH`. */
  code: string;
  transport: SetupTransport;
  /** The state as the first read found it. */
  state: SetupState;
  /** Hangs up the session and the radio. */
  close (): Promise<void>;
  /** Resolves when the radio connection ends, whoever ended it. */
  closed: Promise<void>;
}

/**
 * Why a session did not start:
 * - `unsupported`: the console's muon-link-web takes no Bluetooth links, or has no comparison value (before muon-link#31 and #33).
 * - `busy`: another device holds the printer's one Bluetooth slot.
 * - `dropped`: it hung up before the connection was made, twice; another device may hold its place (KAN-12957).
 * - `not-ready`: it is near and answers the radio, but its program doesn't yet (KAN-12957).
 * - `unreachable`: out of range, off, or the radio dropped.
 * - `set-up`: the printer is set up already, so it refuses a stranger.
 */
export type BleSetupFailure = 'unsupported' | 'busy' | 'dropped' | 'not-ready' | 'unreachable' | 'set-up'

export type BleSetupResult =
  | { ok: true, session: BleSetupSession }
  | { ok: false, reason: BleSetupFailure, message: string }

interface SessionPrinter {
  printerId (): string;
  comparison? (): string;
  fetch (method: string, path: string, headers: string[], body: Uint8Array): Promise<{ status: number, headers: string[], body: Uint8Array }>;
  openWebSocket (path: string): Promise<never>;
  close (): void;
}

interface SetupEndpoint {
  endpointId? (): string;
  connect (printerId: string, route?: 'bluetooth'): Promise<SessionPrinter>;
}

export interface ConnectForSetupOptions {
  /** The tab's endpoint; the console's by default. */
  endpoint?: () => Promise<unknown>;
  log?: (line: string) => void;
  /** For tests: waits between reads while the state is undecided. */
  sleep?: (ms: number) => Promise<void>;
  /** Aborted by the dialog on close or unmount: ends the wait and releases the link at once. */
  signal?: AbortSignal;
  /** For tests: the clock, in ms. */
  now?: () => number;
  /**
   * The undecided stretch's clock, kept by the caller across redials: when
   * the printer first answered undecided, whether it ever said `pending`, and
   * when it first said `complete` with a pending language.
   * Filled in here; reset by the caller once a settled state is seen.
   */
  settle?: { from: number | null, pending: boolean, completeFrom?: number };
  /** Told as soon as the session carries requests, before the printer has been read. */
  onTransport?: (transport: SetupTransport, printerId: string, hangUp: () => void) => void;
}

const ENDPOINT_START_MS = 15_000

async function consoleEndpoint (): Promise<unknown> {
  // A stranger's endpoint needs no account: only the relay the console names.
  // Bluetooth setup never needs the cloud: cloud value, else cached, else built in.
  return browserEndpoint(relayUrlForBluetooth(cloudState.config?.relay_url))
}

const notReady = (name: string): BleSetupResult => ({ ok: false, reason: 'not-ready', message: `${name} is near, but isn't ready yet.` })

const errorKind = (error: unknown) => (error as { kind?: string } | null)?.kind
const message = (error: unknown) => (error as Error)?.message ?? String(error)

/** The comparison value as the printer's screen and the state carry it: no space, upper case. */
export function plainCode (code: string): string {
  return code.replace(/\s+/g, '').toUpperCase()
}

/** "F6QTDH" as "F6Q TDH". */
export function groupedCode (code: string): string {
  const plain = plainCode(code)
  return plain.length === 6 ? `${plain.slice(0, 3)} ${plain.slice(3)}` : plain
}

/** Bluetooth setups open on the tab's endpoint: replacing it would end them (KAN-2531). */
export function bluetoothSetupOpen (): boolean {
  return setupLinks.open > 0
}
registerEndpointBusy(bluetoothSetupOpen)

/**
 * Waits `ms`, or until `signal` aborts. The abort listener is removed again
 * when the wait ends, so a long loop of waits leaves none behind.
 */
export function abortableSleep (ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>(resolve => {
    if (signal?.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })
}

export async function connectForSetup (printer: NearbyPrinter, options: ConnectForSetupOptions = {}): Promise<BleSetupResult> {
  setupLinks.connecting++
  try {
    return await openForSetup(printer, options)
  } finally {
    setupLinks.connecting--
  }
}

async function openForSetup (printer: NearbyPrinter, options: ConnectForSetupOptions): Promise<BleSetupResult> {
  const log = options.log ?? (() => {})
  const name = printer.display || printer.localName || 'The printer'
  let endpoint: unknown
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      endpoint = await Promise.race([
        (options.endpoint ?? consoleEndpoint)(),
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('starting took too long')), ENDPOINT_START_MS) })
      ])
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    return { ok: false, reason: 'unreachable', message: `Couldn't start this page's connection: ${message(error)}` }
  }
  if (!takesBleLinks(endpoint)) {
    return { ok: false, reason: 'unsupported', message: "This page's connection can't use Bluetooth yet." }
  }

  let link: BleLinkHandle
  try {
    link = await openBleLink(endpoint as BleCapableEndpoint, printer.device, { log })
  } catch (error) {
    log(`bluetooth setup: ${printerNotReady(error) ? error.detail : message(error)}`)
    // Only the printer's own word makes it "another device is connected".
    if (printer.advert?.busy || (bluetoothHungUp(error) && error.said)) return { ok: false, reason: 'busy', message: `Another device is connected to ${name}.` }
    if (bluetoothHungUp(error)) return { ok: false, reason: 'dropped', message: `The Bluetooth connection to ${name} dropped.` }
    if (printerNotReady(error)) return notReady(name)
    return { ok: false, reason: 'unreachable', message: `${name} stopped answering over Bluetooth.` }
  }

  let session: SessionPrinter | null = null
  setupLinks.open++
  let counted = true
  // The radio going ends the setup whoever hung up.
  link.closed.then(() => { if (counted) { counted = false; setupLinks.open-- } })
  const hangUp = async () => {
    if (counted) { counted = false; setupLinks.open-- }
    try {
      session?.close()
    } catch { /* already closed */ }
    await link.disconnect()
  }
  const alreadySetUp = () => {
    ConnectTiming.continueAfterProbe(link, printer.device)
    return { ok: false, reason: 'set-up', message: `${name} is set up already.` } as const
  }
  try {
    session = await (endpoint as unknown as SetupEndpoint).connect(link.printerId, 'bluetooth')
    if (typeof session.comparison !== 'function') {
      await hangUp()
      return { ok: false, reason: 'unsupported', message: "This page's connection has no code to check yet." }
    }
    const code = plainCode(session.comparison())
    const transport = new IrohPrinter(session)
    options.onTransport?.(transport, link.printerId, () => { hangUp().catch(() => {}) })
    // A read only: it carries the code to the printer's screen, and gives a
    // lookalike nothing it could use.
    let answer = await transport.fetch(SETUP_PATH)
    if (answer.status === 401 || answer.status === 403) {
      await hangUp()
      return alreadySetUp()
    }
    const parse = async (response: Response) => {
      const json = await response.json().catch(() => null) as { result?: SetupState } | SetupState | null
      return (json && 'result' in json ? json.result : json) as SetupState | null
    }
    let state = await parse(answer)
    // `pending` (a migration is being decided), `unknown` (Aux is down) or a
    // value from the future: ask again, for a bounded time (KAN-1504).
    // `pending` may last 12 minutes, anything else 30 s; `pending` arriving
    // during an `unknown` stretch switches to the longer cap. The clock is the
    // wall clock, so the reads count too, and `options.settle` (kept by the
    // dialog) carries it across redials: a redial never restarts the cap.
    const signal = options.signal
    const sleep = options.sleep ?? ((ms: number) => abortableSleep(ms, signal))
    const now = options.now ?? Date.now
    const settle: NonNullable<ConnectForSetupOptions['settle']> = options.settle ?? { from: null, pending: false }
    const completeWaited = () => settle.completeFrom === undefined ? 0 : now() - settle.completeFrom
    for (;;) {
      // `complete` with a pending language has its own, shorter time: then it is complete.
      const early = !!state && saysCompleteTooEarly(state)
      if (early) settle.completeFrom ??= now()
      if (!answer.ok || !isUndecidedAt(state, completeWaited())) break
      settle.from ??= now()
      if (isPendingState(state)) settle.pending = true
      const elapsed = now() - settle.from
      if (!early && elapsed >= (settle.pending ? PENDING_TIMEOUT_MS : SETTLE_TIMEOUT_MS)) break
      await sleep(early ? Math.min(settleIntervalFor(elapsed), COMPLETE_GRACE_MS - completeWaited()) : settleIntervalFor(elapsed))
      // The dialog closed or hung up meanwhile: release the link now.
      if (signal?.aborted) {
        await hangUp()
        return { ok: false, reason: 'unreachable', message: `Setting up ${name} was cancelled.` }
      }
      answer = await transport.fetch(SETUP_PATH)
      if (answer.status === 401 || answer.status === 403) {
        await hangUp()
        return { ok: false, reason: 'set-up', message: `${name} is set up already.` }
      }
      state = await parse(answer)
    }
    if (!answer.ok || !state || isUndecidedAt(state, completeWaited()) || typeof state.rev !== 'number') {
      await hangUp()
      return { ok: false, reason: 'not-ready', message: `${name} answered, but not with its setup.` }
    }
    if (state.state === 'complete') {
      await hangUp()
      return alreadySetUp()
    }
    return {
      ok: true,
      session: {
        printerId: link.printerId,
        pageId: (endpoint as unknown as SetupEndpoint).endpointId?.() ?? '',
        code,
        transport,
        state,
        close: hangUp,
        closed: link.closed
      }
    }
  } catch (error) {
    log(`bluetooth setup: ${message(error)}`)
    // Before hanging up: a link that is still open says the printer is near, whatever its program did.
    const near = link.isOpen()
    await hangUp()
    // muon-link refuses a stranger once setup is complete (ADR 0032 D4).
    if (errorKind(error) === 'refused') return alreadySetUp()
    if (near) return notReady(name)
    return { ok: false, reason: 'unreachable', message: `${name} stopped answering over Bluetooth.` }
  }
}
