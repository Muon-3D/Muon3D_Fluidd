import Vue from 'vue'
import type { UpdateSession } from './watch'
import { startInstall, type StartResult } from './start'
import type { QueuedInstall } from './after-print'
import { ACTIVE_PHASES, sessionOf, type AuxUpdateStatus } from './model'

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
 *
 * KAN-9412: before the user is told an install failed or was cancelled, /update/status is read: a request whose reply
 * was lost, or a stop() while one was in flight, may have started it. The socket fallback is checked the same way
 * (it answers nothing). While waiting for the knob a notice stays up (afterPrintWait), not a flash that times out.
 */
export const POLL_MS = 10 * 1000
export const MAX_WAIT_MS = 10 * 60 * 1000
export const DEFAULT_WAIT_MS = 120 * 1000

export const KNOB_NOTICE = 'The printer finished its print and has an update ready. Someone needs to press the knob on the printer so it can install.'

/** The knob notice, shown for as long as a wait lasts; empty otherwise. */
export const afterPrintWait = Vue.observable({ text: '' })

export const FALLBACK_CHECK_MS = 5 * 1000
export const FALLBACK_CHECKS = 4

/** True when the printer is installing, or already runs the version this install was for. */
export function installRunning (status: AuxUpdateStatus | null, queued: QueuedInstall): boolean {
  if (!status) return false
  const phase = sessionOf(status)?.phase
  if (phase && ACTIVE_PHASES.includes(phase)) return true
  return !!queued.to && status.current_version === queued.to
}

export interface RunnerDeps {
  session: () => UpdateSession;
  post: (url: string, body: unknown, config: { validateStatus: () => boolean }) => Promise<{ status: number, data?: unknown }>;
  /** The printer's /server/aux/update/status now, or null when it does not answer. */
  status: () => Promise<AuxUpdateStatus | null>;
  /** The socket call, for a printer without the aux install route. */
  fallback: () => void;
  /** Only after a real start. */
  started: (from: string | null, to: string | null, owner: UpdateSession) => void;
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
  type Run = { queued: QueuedInstall, owner: UpdateSession }
  let currentId = ''
  let current: Run | null = null

  // A stop invalidates the POST and timer, but its final read still belongs to the original session.
  const valid = (mine: Run) => mine === current && mine.owner.current()
  const readStatus = () => deps.status().catch(() => null)

  function finish () {
    busy = false
    afterPrintWait.text = ''
  }

  /** Records the install when the printer is in fact running it; otherwise says `text`. */
  async function failOrStarted (mine: Run, text: string, type: 'error' | 'warning') {
    const { queued } = mine
    if (!valid(mine)) return
    const status = await readStatus()
    if (!valid(mine)) return
    if (installRunning(status, queued)) deps.started(queued.from, queued.to, mine.owner)
    else deps.notify(text, type)
  }

  /** Ends a wait. If an install was still waiting for the knob, it will not happen: unless the printer is running it after all. */
  function stop () {
    const was = busy
    const stopped = current
    current = null
    if (timer) clearTimeout(timer)
    timer = null
    finish()
    if (was && stopped && stopped.owner.current()) {
      current = { ...stopped }
      failOrStarted(current, 'The update after the print was cancelled and will not install. Start it again from Software.', 'warning').catch(() => undefined)
    }
  }

  /** The socket call answers nothing: read the status until the printer is installing, and only then record it. */
  async function confirmFallback (mine: Run) {
    const { queued } = mine
    deps.fallback()
    for (let i = 0; i < FALLBACK_CHECKS; i++) {
      await new Promise<void>(resolve => { timer = setTimeout(resolve, FALLBACK_CHECK_MS) })
      timer = null
      if (!valid(mine)) return
      const status = await readStatus()
      if (!valid(mine)) return
      if (installRunning(status, queued)) {
        finish()
        deps.started(queued.from, queued.to, mine.owner)
        return
      }
    }
    if (!valid(mine)) return
    finish()
    deps.notify('The update after the print was not started: the printer did not begin installing. Start it from Software.', 'error')
  }

  function begin (mine: Run, result: StartResult, deadline: number | null) {
    const { queued } = mine
    if (!valid(mine)) return
    // The socket fallback is only for the first ask. A 404/405 once the printer has asked for a knob press is a failure, not "no route".
    if (result.kind === 'fallback' && deadline !== null) {
      finish()
      failOrStarted(mine, 'The update after the print was not started: the printer stopped answering the install. Start it from Software.', 'error').catch(() => undefined)
      return
    }
    if (result.kind === 'started') {
      finish()
      deps.started(queued.from, queued.to, mine.owner)
      return
    }
    if (result.kind === 'fallback') {
      confirmFallback(mine).catch(() => undefined)
      return
    }
    if (result.kind === 'refused') {
      // "Not been accepted at the printer yet" (409) or a dropped connection: the same challenge may still work.
      const notYet = (result.status === 409 && /not been accepted/i.test(result.message)) || result.status === 0
      if (!notYet || deadline === null) {
        finish()
        failOrStarted(mine, `The update after the print was not started. ${result.message} Start it from Software.`, 'error').catch(() => undefined)
        return
      }
      schedule(mine, deadline, currentId)
      return
    }
    // knob
    if (!result.challengeId) {
      finish()
      deps.notify(`${KNOB_NOTICE} The printer gave nothing to send back, so start it again from Software afterwards.`, 'warning')
      return
    }
    const left = result.expiresAt ? result.expiresAt - now() : 0
    const wait = left > 0 && left <= MAX_WAIT_MS ? left : DEFAULT_WAIT_MS
    afterPrintWait.text = `${KNOB_NOTICE} It will install as soon as it is pressed.`
    currentId = result.challengeId
    schedule(mine, deadline ?? now() + wait, result.challengeId)
  }

  function schedule (mine: Run, deadline: number, id: string) {
    if (timer) clearTimeout(timer)
    timer = setTimeout(async () => {
      timer = null
      if (!valid(mine)) return
      if (now() >= deadline) {
        finish()
        failOrStarted(mine, 'The update after the print was not started: nobody pressed the knob in time. Start it from Software.', 'warning').catch(() => undefined)
        return
      }
      begin(mine, await startInstall(deps.post, id), deadline)
    }, POLL_MS)
  }

  return {
    get active () { return busy },
    stop,
    async run (queued) {
      if (busy) {
        deps.notify('An update is already waiting for the knob on the printer. The install you queued was not sent. Start it from Software after.', 'warning')
        return
      }
      const owner = deps.session()
      if (!owner.current()) return
      busy = true
      const mine = { queued, owner }
      current = mine
      begin(mine, await startInstall(deps.post), null)
    }
  }
}
