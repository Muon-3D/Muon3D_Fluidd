/**
 * MuonOS's Aux API runs at most four nmcli calls at once and refuses the next
 * with 409 (nmcli_gate.py). Control sends its nmcli-backed calls (scan, saved,
 * show, current, join, disconnect, forget, hotspot) one at a time: each waits
 * for the one before it, and a 409 from someone else's call (the panel, another
 * browser) is waited out and asked again, never shown.
 */
import { retryWhileBusy } from './scan-retry'

export const NMCLI_BUSY_DELAYS_MS = [1000, 2000, 4000, 8000]

/** A call that never settles must not hold the queue for ever: past this the next one goes. */
export const NMCLI_MAX_HOLD_MS = 90_000

let last: Promise<unknown> = Promise.resolve()

export function nmcli<T> (
  call: () => Promise<T>,
  { delays = NMCLI_BUSY_DELAYS_MS, wanted }: { delays?: number[], wanted?: () => boolean } = {}
): Promise<T> {
  const run = last.then(() => retryWhileBusy(call, { delays, wanted }))
  last = new Promise<void>(resolve => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const release = () => { if (timer !== undefined) clearTimeout(timer); resolve() }
    // The hold timer starts when the call does, not while it waits its turn.
    last.then(() => { timer = setTimeout(resolve, NMCLI_MAX_HOLD_MS) }, () => undefined)
    run.then(release, release)
  })
  return run
}

/** For tests: an empty queue. */
export function resetNmcliQueue (): void {
  last = Promise.resolve()
}
