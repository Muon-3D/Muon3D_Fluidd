import { startInstall, type StartResult } from './start'
import type { QueuedInstall } from './after-print'

/**
 * Sending a queued "install after this print" (KAN-9342). It used to send Moonraker's
 * machine.update.client over the socket and record the install as started whatever came back, so a printer whose
 * Moonraker does not manage MuonOS looked like it was updating while nothing ran. Now it goes through startInstall
 * (the printer's own route, answer checked, socket only as the 404/405 fallback) and the install is recorded
 * only after a real start.
 *
 * The printer is often unattended after a print, so a knob request is not a failure: a notice asks someone to
 * press the knob, and the same challenge is sent back every POLL_MS until it is accepted, refused for good, or
 * runs out. Never a tight loop and never forever (MAX_WAIT_MS at the most, even if the printer's expiry is odd).
 */
export const POLL_MS = 10 * 1000
export const MAX_WAIT_MS = 10 * 60 * 1000
export const DEFAULT_WAIT_MS = 120 * 1000

export const KNOB_NOTICE = 'The printer finished its print and has an update ready. Someone needs to press the knob on the printer so it can install.'

export interface RunnerDeps {
  post: (url: string, body: unknown, config: { validateStatus: () => boolean }) => Promise<{ status: number, data?: unknown }>;
  /** The socket call, for a printer without the aux install route. */
  fallback: () => void;
  /** Only after a real start. */
  started: (from: string | null, to: string | null) => void;
  notify: (text: string, type: 'success' | 'error' | 'warning' | 'primary') => void;
  now?: () => number;
}

export interface AfterPrintRunner {
  run: (queued: QueuedInstall) => Promise<void>;
  stop: () => void;
  readonly active: boolean;
}

export function createAfterPrintRunner (deps: RunnerDeps): AfterPrintRunner {
  const now = deps.now ?? Date.now
  let busy = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let token = 0
  let currentId = ''

  function stop () {
    token++
    if (timer) clearTimeout(timer)
    timer = null
    busy = false
  }

  function begin (queued: QueuedInstall, result: StartResult, mine: number, deadline: number | null) {
    if (mine !== token) return
    if (result.kind === 'started' || result.kind === 'fallback') {
      if (result.kind === 'fallback') deps.fallback()
      busy = false
      deps.started(queued.from, queued.to)
      return
    }
    if (result.kind === 'refused') {
      // "Not been accepted at the printer yet" (409) or a dropped connection: the same challenge may still work.
      const notYet = (result.status === 409 && /not been accepted/i.test(result.message)) || result.status === 0
      if (!notYet || deadline === null) {
        busy = false
        deps.notify(`The update after the print was not started. ${result.message} Start it from Updates.`, 'error')
        return
      }
      schedule(queued, mine, deadline, currentId)
      return
    }
    // knob
    if (!result.challengeId) {
      busy = false
      deps.notify(`${KNOB_NOTICE} The printer gave nothing to send back, so start it again from Updates afterwards.`, 'warning')
      return
    }
    const left = result.expiresAt ? result.expiresAt - now() : 0
    const wait = left > 0 && left <= MAX_WAIT_MS ? left : DEFAULT_WAIT_MS
    if (deadline === null) deps.notify(`${KNOB_NOTICE} It will install as soon as it is pressed.`, 'warning')
    currentId = result.challengeId
    schedule(queued, mine, deadline ?? now() + wait, result.challengeId)
  }

  function schedule (queued: QueuedInstall, mine: number, deadline: number, id: string) {
    if (timer) clearTimeout(timer)
    timer = setTimeout(async () => {
      timer = null
      if (mine !== token) return
      if (now() >= deadline) {
        busy = false
        deps.notify('The update after the print was not started: nobody pressed the knob in time. Start it from Updates.', 'warning')
        return
      }
      let next: StartResult
      try {
        next = await startInstall(deps.post, id)
      } catch {
        next = { kind: 'refused', message: '', status: 0 }
      }
      begin(queued, next, mine, deadline)
    }, POLL_MS)
  }

  return {
    get active () { return busy },
    stop,
    async run (queued) {
      if (busy) return
      busy = true
      const mine = ++token
      let first: StartResult
      try {
        first = await startInstall(deps.post)
      } catch {
        first = { kind: 'refused', message: '', status: 0 }
      }
      begin(queued, first, mine, null)
    }
  }
}
