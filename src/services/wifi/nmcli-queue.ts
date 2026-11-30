/**
 * MuonOS's Aux API runs at most four nmcli calls at once and refuses the next
 * with 409 (nmcli_gate.py). Control sends a printer's nmcli-backed calls
 * (scan, saved, show, current, join, disconnect, forget, hotspot) one at a
 * time: each waits for the one before it on the same printer, and a 409 from
 * someone else's call (the panel, another browser) is waited out and asked
 * again, never shown. Each printer has its own queue, so one printer's slow
 * call never holds another's.
 */
import { retryWhileBusy } from './scan-retry'

export const NMCLI_BUSY_DELAYS_MS = [1000, 2000, 4000, 8000]

/** A call that never settles must not hold its printer's queue for ever: past this the next one goes. */
export const NMCLI_MAX_HOLD_MS = 90_000

/** A queued call whose owner went away (the card was destroyed, or moved to another printer) before its turn. */
export class NmcliDropped extends Error {
  constructor () {
    super('Dropped from the Wi-Fi queue')
    this.name = 'NmcliDropped'
  }
}

export function isDropped (error: unknown): boolean {
  return error instanceof NmcliDropped
}

/**
 * Whose calls these are: one per card per printer. `drop()` takes its calls
 * that are still waiting out of the line, and stops the retries of the one
 * in flight; a dropped owner's later calls are refused at once.
 */
export class NmcliOwner {
  dropped = false
  private readonly waiting = new Set<() => void>()

  drop (): void {
    this.dropped = true
    this.waiting.forEach(leave => leave())
    this.waiting.clear()
  }

  /** @internal */
  wait (leave: () => void): () => void {
    this.waiting.add(leave)
    return () => this.waiting.delete(leave)
  }
}

/** The printer an Aux call goes to: its Aux base URL, or the cloud printer over a remote route. */
export function nmcliPrinterKey (remote: boolean, basePath: string | undefined, cloudPrinterId: string | null | undefined): string {
  return remote ? `remote:${cloudPrinterId ?? ''}` : `aux:${basePath ?? ''}`
}

const queues = new Map<string, Promise<void>>()

export function nmcli<T> (
  call: () => Promise<T>,
  { printer = '', owner, delays = NMCLI_BUSY_DELAYS_MS }: { printer?: string, owner?: NmcliOwner, delays?: number[] } = {}
): Promise<T> {
  if (owner?.dropped) return Promise.reject(new NmcliDropped())
  const ahead = queues.get(printer)
  const attempt = () => retryWhileBusy(call, { delays, wanted: () => !owner?.dropped })
  if (!ahead) {
    // Nothing ahead on this printer: start now, and hold the line until it settles.
    const run = attempt()
    hold(printer, run)
    return run
  }
  let leave: () => void = () => {}
  const turn = new Promise<boolean>(resolve => {
    ahead.then(() => resolve(true))
    leave = () => resolve(false)
  })
  const forget = owner?.wait(leave)

  const run = turn.then(go => {
    forget?.()
    if (!go) throw new NmcliDropped()
    return attempt()
  })

  // The next call waits for this one to settle (or for the hold limit). A call
  // dropped before its turn still keeps the line's order: the next one waits
  // for whatever was ahead of it.
  const slot = new Promise<void>(resolve => {
    turn.then(go => {
      if (!go) {
        ahead.then(() => resolve())
        return
      }
      holdUntil(run, resolve)
    })
  })
  enqueue(printer, slot)
  return run
}

function holdUntil (run: Promise<unknown>, release: () => void): void {
  const timer = setTimeout(release, NMCLI_MAX_HOLD_MS)
  const done = () => { clearTimeout(timer); release() }
  run.then(done, done)
}

function hold (printer: string, run: Promise<unknown>): void {
  enqueue(printer, new Promise<void>(resolve => holdUntil(run, resolve)))
}

function enqueue (printer: string, slot: Promise<void>): void {
  queues.set(printer, slot)
  slot.then(() => { if (queues.get(printer) === slot) queues.delete(printer) })
}

/** For tests: empty queues. */
export function resetNmcliQueue (): void {
  queues.clear()
}
