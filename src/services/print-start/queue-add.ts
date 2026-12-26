/**
 * The one way Control adds to a printer's queue (KAN-13309).
 *
 * An idle printer may warm its bed as soon as a job is added (Moonraker's
 * preheat_on_queue), so whoever adds is asked about the plate first. Not asked
 * while a print is on the printer, or where its settings say preheating is off.
 * Anything that can't be read is asked about.
 */
import Vue from 'vue'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import { notOpenYet, pageWaitsFor } from '@/router/printerSlugSource'
import { shownPrinterName } from '@/util/printer-name'
import { interruptMark } from './interrupt'

export const QUEUE_CONFIG_QUERY = '/server/config'
export const QUEUE_PRINT_QUERY = '/printer/objects/query?print_stats=state'
export const QUEUE_READ_MS = 3000

export const queuePlateQuestion = (name: string) => `${name} warms its bed as soon as a job is added. Is its plate clear?`
export const QUEUE_MOVED_MESSAGE = 'Nothing was added: the printer changed.'
export const QUEUE_INTERRUPTED_MESSAGE = 'Stopped, paused or cancelled. Nothing was added.'

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null

/** The answer's `result`, or the answer itself where the transport has taken it off. */
function result (body: unknown): Record<string, unknown> | null {
  const value = record(typeof body === 'string' ? JSON.parse(body) : body)
  return record(value?.result) ?? value
}

function within (promise: Promise<unknown>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No answer')), QUEUE_READ_MS)
    promise.then(
      value => { clearTimeout(timer); resolve(value) },
      error => { clearTimeout(timer); reject(error) }
    )
  })
}

/** Whether adding a job may warm the bed now. `read` answers a GET with its body, and throws on a refusal. */
export async function queueMayHeat (read: (path: string) => Promise<unknown>): Promise<boolean> {
  const ask = async (path: string) => {
    try {
      return result(await within(Promise.resolve(read(path))))
    } catch {
      return null
    }
  }
  const [printer, settings] = await Promise.all([ask(QUEUE_PRINT_QUERY), ask(QUEUE_CONFIG_QUERY)])
  const state = record(record(printer?.status)?.print_stats)?.state
  // A print on the printer holds the bed: nothing is warmed for the queue then.
  if (state === 'printing' || state === 'paused') return false
  const config = record(settings?.config)
  if (!config) return true
  // No section: the printer has no such preheating.
  if (config.preheat_on_queue === undefined) return false
  const enable = record(config.preheat_on_queue)?.enable
  return !(enable === false || String(enable).toLowerCase() === 'false')
}

async function readSelected (path: string): Promise<unknown> {
  const answer = await httpClientActions.get(path, { timeout: QUEUE_READ_MS, validateStatus: () => true })
  if (answer.status >= 300) throw new Error(`HTTP ${answer.status}`)
  return answer.data
}

export interface QueueAddOptions {
  /** The printer selected now (its address): read again after the question. */
  printer: () => string;
  name: string;
  /** Asks the person; only a yes adds. */
  confirm: (question: string) => Promise<unknown>;
  still?: () => boolean;
  /** interruptMark() at the press, when work came between the press and this add. */
  since?: number;
}

/** The printers an add is under way on, from the press until its answer: their buttons show it. */
const asking = Vue.observable({ on: {} as Record<string, boolean> })

export const isAddingToQueue = (printer: string): boolean => !!asking.on[printer]

/**
 * Whether the printer Control is on may be added to now: asks where adding may warm its bed. For a caller that sends
 * the job itself (the printer's own screen); everything else uses addToSelectedQueue.
 */
export async function mayAddToSelectedQueue (options: QueueAddOptions): Promise<boolean> {
  const key = options.printer()
  // One question at a time: a second press while it is open adds nothing, and says so.
  if (asking.on[key]) {
    EventBus.$emit(`Still adding to ${options.name}'s queue.`, { timeout: 3000 })
    return false
  }
  Vue.set(asking.on, key, true)
  // A stop, cancel or pause from here on, also while the question is open, means nothing is added.
  const since = options.since ?? interruptMark()
  try {
    if (await queueMayHeat(readSelected) && !(await options.confirm(queuePlateQuestion(options.name)))) return false
    if (options.printer() !== key || options.still?.() === false) {
      EventBus.$emit(QUEUE_MOVED_MESSAGE, { type: 'error', timeout: 5000 })
      return false
    }
    if (interruptMark() !== since) {
      EventBus.$emit(QUEUE_INTERRUPTED_MESSAGE, { type: 'error', timeout: 5000 })
      return false
    }
    // A page whose printer is still opening: the job would go to the printer that is open instead (KAN-13413).
    const waiting = pageWaitsFor()
    if (waiting) {
      EventBus.$emit(`Not sent. ${notOpenYet(waiting)}`, { type: 'warning', timeout: 5000 })
      return false
    }
    return true
  } finally {
    Vue.delete(asking.on, key)
  }
}

/** Adds to the selected printer's queue. True when the call was made. */
export async function addToSelectedQueue (filenames: string[], options: QueueAddOptions): Promise<boolean> {
  if (!filenames.length || !(await mayAddToSelectedQueue(options))) return false
  await SocketActions.serverJobQueuePostJob(filenames)
  return true
}

interface Queued { job_id: string; filename: string }

/**
 * Puts the queue in `wanted`'s order by moving jobs to the front, which adds nothing and so warms nothing. A printer too
 * old for that has its queue sent again, and is asked about like any other add.
 */
export async function reorderSelectedQueue (current: Queued[], wanted: Queued[], options: QueueAddOptions, canJump = true): Promise<void> {
  let last = -1
  wanted.forEach((job, i) => { if (current[i]?.job_id !== job.job_id) last = i })
  if (last < 0) return
  if (canJump) {
    for (let i = last; i >= 0; i--) await SocketActions.serverJobQueueJump(wanted[i].job_id)
    return
  }
  if (!(await mayAddToSelectedQueue(options))) return
  await SocketActions.serverJobQueueDeleteJobs(['all'])
  await SocketActions.serverJobQueuePostJob(wanted.map(job => job.filename))
}

/** The question, in Control's own dialog: the answer that adds nothing comes first. */
export const queueConfirm = (vm: any) => (question: string): Promise<unknown> =>
  vm.$confirm(question, { title: 'Add to the queue?', buttonTrueText: 'It\'s clear, add', buttonFalseText: 'Not now', safeFirst: true })

/** The options for a component of the selected printer's pages. */
export function queueOptions (vm: any, still?: () => boolean): QueueAddOptions {
  return {
    printer: () => vm.$store.state.config.apiUrl ?? '',
    name: shownPrinterName(vm.$store.getters['config/getDisplayName'] ?? '') || 'The printer',
    confirm: queueConfirm(vm),
    still
  }
}
