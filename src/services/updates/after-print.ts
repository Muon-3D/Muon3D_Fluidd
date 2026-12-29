import Vue from 'vue'
import { updateRecovery, type AuxUpdateStatus } from './model'
import { currentAccount } from '@/services/muon-cloud/account-events'
import { needsCooling } from '@/services/system/restart'

/**
 * "Install after this print" (storyboard settings/updates.md, frame 2;
 * Jack's recommended answer: yes). Install is refused while a print runs, so
 * the choice is kept here, per printer, and the install is sent once that
 * print is over: by whichever Control page is open then, or the next one to
 * open. That yes is for one print and one version (afterPrintDue).
 */
export interface QueuedInstall {
  triedAnyway?: boolean;
  from: string | null;
  to: string | null;
  /** The print it waits for, as the person saw it. */
  file: string | null;
  /** When it was asked for, ms. */
  at: number;
  /** Who asked: the account's id, or "signed-out". A queue is only for the person who made it. */
  account?: string;
  /** Something other than that print finishing has happened: it asks before it sends. */
  ask?: boolean;
  /** When that print was seen to have finished, ms. */
  endedAt?: number;
  /** Since then the printer has been seen at rest: anything it does from now on is something else. */
  settled?: boolean;
}

/** Longer than this after that print ended, it asks before it sends. */
export const AFTER_PRINT_SOON_MS = 2 * 60 * 60 * 1000
export const afterPrint = Vue.observable({
  printer: '',
  queued: null as QueuedInstall | null,
  /** It was read back from this browser's storage (a page was opened or reloaded), not made in this page. */
  restored: false,
  /** Counts the times another tab has sent or removed the queued install this one held. */
  takenElsewhere: 0
})

/** Who is signed in now, as a queue records it. */
export const accountKey = (): string => currentAccount().id ?? 'signed-out'

const storageKey = (printer: string) => `muon3d.update.after.${printer}`

// Another tab sent this install, or took it out of the queue: it is no longer this tab's to send.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (!afterPrint.printer || !afterPrint.queued || event.key !== storageKey(afterPrint.printer) || event.newValue !== null) return
    afterPrint.queued = null
    afterPrint.takenElsewhere++
  })
}

/**
 * What the printer's own state says of its heaters. Not known is never cold (KAN-13070): no list of heaters, a heater in
 * it without a state, or a temperature or target that is no number.
 */
export function heatOf (printer: any): 'cold' | 'hot' | 'unknown' {
  // From before the connection dropped: what it was, not what it is (setReadingsStale).
  if (printer?.readingsStale) return 'unknown'
  const names: unknown = printer?.heaters?.available_heaters
  if (!Array.isArray(names) || !names.length) return 'unknown'
  let hot = false
  for (const name of names) {
    const heater = printer[name]
    if (!heater || !Number.isFinite(heater.temperature) || !Number.isFinite(heater.target)) return 'unknown'
    if (heater.target > 0 || needsCooling(heater.temperature)) hot = true
  }
  return hot ? 'hot' : 'cold'
}

function save () {
  try {
    const key = storageKey(afterPrint.printer)
    if (afterPrint.queued) localStorage.setItem(key, JSON.stringify(afterPrint.queued))
    else localStorage.removeItem(key)
  } catch { /* private window: it lasts until the tab closes */ }
}

/** The queued install for `printer`, read once when the page switches to it. */
export function loadAfterPrint (printer: string): QueuedInstall | null {
  if (printer === afterPrint.printer) return afterPrint.queued
  afterPrint.printer = printer
  afterPrint.restored = false
  try {
    const raw = localStorage.getItem(storageKey(printer))
    const found = raw ? JSON.parse(raw) as QueuedInstall : null
    // Another person's queue, or one from before queues named their owner: gone.
    afterPrint.queued = found && found.account === accountKey() ? found : null
    afterPrint.restored = !!afterPrint.queued
    if (found && !afterPrint.queued) localStorage.removeItem(storageKey(printer))
  } catch {
    afterPrint.queued = null
  }
  return afterPrint.queued
}

export function queueAfterPrint (printer: string, queued: QueuedInstall) {
  afterPrint.printer = printer
  afterPrint.queued = { ...queued, account: accountKey() }
  afterPrint.restored = false
  save()
}

export function cancelAfterPrint () {
  afterPrint.queued = null
  save()
}

/** The queued install asks from now on, also after a reload. */
export function markAfterPrintAsk (queued: QueuedInstall) {
  if (queued.ask || afterPrint.queued !== queued) return
  Vue.set(queued, 'ask', true)
  save()
}

/**
 * Keeps what decides whether that yes still holds: when the print finished, and
 * whether it failed, was cancelled, or the printer did anything else since.
 */
export function noteAfterPrint (queued: QueuedInstall, seen: { job: string, idle: string, heating: boolean }, now: number) {
  if (afterPrint.queued !== queued) return
  const job = seen.job.toLowerCase()
  const moving = seen.idle.toLowerCase() === 'printing' || seen.heating
  if (job === 'cancelled' || job === 'error') return markAfterPrintAsk(queued)
  if (!queued.endedAt) {
    if (job !== 'complete') return
    Vue.set(queued, 'endedAt', now)
    Vue.set(queued, 'settled', !moving)
    save()
  } else if (job && job !== 'complete') {
    markAfterPrintAsk(queued)
  } else if (queued.settled) {
    if (moving) markAfterPrintAsk(queued)
  } else if (!moving) {
    Vue.set(queued, 'settled', true)
    save()
  }
}

const PRINT_OVER = ['complete', 'cancelled', 'error', 'standby', 'ready', 'idle']

/** The printer is doing something: nothing is asked or sent. */
export const printerAtWork = (printerState: string, job = '', idle = ''): boolean =>
  ['printing', 'paused', 'busy'].includes(printerState.toLowerCase()) || ['printing', 'paused'].includes(job.toLowerCase()) ||
  // Klipper's own word for "running something": after a cancelled print nothing above says so.
  idle.toLowerCase() === 'printing'

/** A heater is on, or still too hot to leave to a restart. */
export const heatersHot = (heaters: Array<{ temperature?: number, target?: number }>): boolean =>
  heaters.some(h => (h.target ?? 0) > 0 || needsCooling(typeof h.temperature === 'number' ? h.temperature : null))

/**
 * What to do with a queued install now. It waits until the printer itself
 * reports idle with cold heaters. It then installs only for the print and the
 * version that were agreed to, soon after that print finished with nothing in
 * between; otherwise (too long ago, something else happened, another version,
 * failed or cancelled, found again on opening a page) it asks. It is dropped
 * when there is nothing left to install, or for another account. `job` and
 * `file` are print_stats' state and file, `idle` is idle_timeout's state.
 */
export function afterPrintDue (queued: QueuedInstall | null, printerState: string, status: AuxUpdateStatus | null, now: number, ctx: { hot?: boolean, job?: string, file?: string | null, idle?: string } = {}): 'wait' | 'install' | 'ask' | 'drop' {
  if (!queued) return 'wait'
  if (queued.account !== accountKey()) return 'drop'
  if (!status) return 'wait'
  // A queued exception is only for the exact build pair the person saw.
  if (updateRecovery(status) && !(queued.triedAnyway && queued.from === status.current_version && queued.to === status.target_version)) return 'drop'
  if (!status.update_available || !status.target_version || status.current_version === queued.to) return 'drop'
  const state = printerState.toLowerCase()
  const job = (ctx.job || state).toLowerCase()
  if (printerAtWork(state, job, ctx.idle) || !PRINT_OVER.includes(state)) return 'wait'
  // A heater is on or still hot: nothing is asked or sent until it has cooled.
  if (ctx.hot) return 'wait'
  const finished = job === 'complete' && !(queued.file && ctx.file && ctx.file !== queued.file)
  const asks = !finished || queued.ask || status.target_version !== queued.to ||
    (!!queued.endedAt && now - queued.endedAt > AFTER_PRINT_SOON_MS) || (afterPrint.queued === queued && afterPrint.restored)
  return asks ? 'ask' : 'install'
}

/** The updater's name for MuonOS: the component of type ota. */
export function otaComponent (versionInfo: Record<string, { configured_type?: string }> | null | undefined): string {
  const info = versionInfo ?? {}
  return Object.keys(info).find(k => info[k]?.configured_type === 'ota') ?? 'MuonOS'
}
