/**
 * The one check before any print start in Control (KAN-13311).
 *
 * What is on screen can be old, so every start reads the printer again right
 * before the start call: only an idle or finished printer that is not paused
 * may start. A read that fails or is slow starts nothing, and a second press
 * while one start is on its way does nothing. A stop, cancel or pause pressed
 * during the read ends the start (interrupt.ts).
 *
 * The printer's job queue is read with it (KAN-13890): a queue that would
 * start jobs by itself would start a second print behind this one, so nothing
 * is started then, nor where the queue can't be read.
 *
 * Only starts go through here. Resume, pause, cancel and the emergency stop
 * never do, and never wait for it.
 */
import { httpClientActions } from '@/api/httpClientActions'
import { atWork, partsRefusal, PRESS_MS, pressExpired, setupPage } from '@/services/setup-anim/readiness'
import { interruptMark } from './interrupt'

export const START_CHECK_QUERY = '/printer/objects/query?print_stats=state,filename&pause_resume=is_paused&m1_machine=missing,ready,activity,gate&idle_timeout=state'

/**
 * From the press to the start call, at most (KAN-13311): the printer and its queue are read side by side within
 * it, and nothing that starts is sent later, so nothing leaves on an old answer.
 */
export const START_CHECK_MS = PRESS_MS

export const QUEUE_STATUS_PATH = '/server/job_queue/status'

/** A printer's answer about its queue, whatever its status: a 404 is a printer without one. */
export interface QueueAnswer { status: number, body: unknown }

/** The longest one start holds back the next: a printer may take up to 150 s to answer a start. */
export const START_HOLD_MS = 150_000

export const CHECK_FAILED_MESSAGE = "Couldn't check the printer. Nothing was started."
export const PAUSED_MESSAGE = 'A print is paused. Resume or cancel it first.'
export const RUNNING_MESSAGE = 'A print is running. Nothing was started.'
export const LATE_MESSAGE = 'The printer took too long to answer. Nothing was started.'
export const INTERRUPTED_MESSAGE = 'Stopped, paused or cancelled. Nothing was started.'
export const QUEUE_RUNNING_MESSAGE = "A print is running. You can resume the queue when it's finished."
/** A second press while the first is still being asked or answered. */
export const START_PENDING_MESSAGE = 'A start is already on its way.'

const STARTABLE = ['standby', 'complete', 'cancelled', 'error']

export type StartHeld =
  | { kind: 'held', why: 'paused' | 'printing' | 'changed' | 'interrupted', message: string, filename: string }
  /** `reason` is the message without its "Nothing was started", for a caller that has said so already. */
  | { kind: 'held', why: 'queue', message: string, reason: string, filename: string }
  | { kind: 'held', why: 'unchecked', message: string, filename: string, cause: unknown }

export type StartOutcome<T> =
  /** The start call was made; `done` settles with the printer's answer. */
  | { kind: 'sent', done: Promise<T> }
  /** A start for this printer is already on its way: this press does nothing. */
  | { kind: 'pending' }
  | StartHeld

/**
 * Where the two reads go: both to the selected printer (left out), or both to
 * the printer the start is for. One without the other would ask another printer.
 */
type StartReads =
  | { read?: undefined, readQueue?: undefined }
  | {
    /** Reads START_CHECK_QUERY from the printer the start is for. */
    read: () => Promise<unknown>;
    /** Reads QUEUE_STATUS_PATH from the same printer. */
    readQueue: () => Promise<QueueAnswer>;
  }

export type StartOptions<T> = StartRequest<T> & StartReads

interface StartRequest<T> {
  /** The printer, for the one-start-at-a-time rule. */
  key: string;
  /** The start call itself. */
  start: () => Promise<T> | T;
  /** Its name, for what a queue that starts by itself is told. */
  name?: string;
  /** The start is of the queue itself: what waits in it is the point, so it is not read. */
  startsQueue?: boolean;
  /**
   * interruptMark() at the press, when work came between the press and this check.
   * False for a printer the presses are not about: a send to another printer, while a stop is for the open one.
   */
  since?: number | false;
  /** What a running print is told, where the start is not of a print. */
  running?: string;
  /** Asked after the read: false when the printer or the page has moved on, so nothing is sent. */
  still?: () => boolean;
}

interface StartInFlight {
  checking?: Record<string, unknown> | null
}
const inFlight = new Map<string, StartInFlight>()

/** Starts being checked or on their way, to any printer: an automatic move to another connection waits for them. */
export const startsInFlight = (): number => inFlight.size

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

async function readSelected (): Promise<unknown> {
  // Every status is an answer here: the one message is ours, not a second toast.
  const answer = await httpClientActions.get(START_CHECK_QUERY, { timeout: START_CHECK_MS, validateStatus: () => true })
  if (answer.status >= 300) throw new Error(`HTTP ${answer.status}`)
  return answer.data
}

async function readSelectedQueue (): Promise<QueueAnswer> {
  const answer = await httpClientActions.get(QUEUE_STATUS_PATH, { timeout: START_CHECK_MS, validateStatus: () => true })
  return { status: answer.status, body: answer.data }
}

/** Why the printer's own queue keeps a print from being started; null when it does not (none at all counts). */
function queueRefusal (answer: Promise<QueueAnswer>, name: string): Promise<StartHeld | null> {
  const held = (reason: string, message = reason): StartHeld => ({ kind: 'held', why: 'queue', message, reason, filename: '' })
  const unread = held(`${name}'s queue could not be read.`, `${name}'s queue could not be read. Nothing was started.`)
  return within(answer, START_CHECK_MS).then(({ status, body }) => {
    if (status === 404) return null
    let value: unknown = typeof body === 'string' ? JSON.parse(body) : body
    if (isRecord(value) && isRecord(value.result)) value = value.result
    if (status >= 300 || !isRecord(value) || !Array.isArray(value.queued_jobs) || typeof value.queue_state !== 'string') return unread
    if (!value.queued_jobs.length || value.queue_state === 'paused') return null
    return held(`${name}'s queue starts prints by itself. Pause the queue first, or add this to it.`)
  }).catch(() => unread)
}

function within<T> (promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No answer after ${ms} ms`)), ms)
    promise.then(
      value => { clearTimeout(timer); resolve(value) },
      error => { clearTimeout(timer); reject(error) }
    )
  })
}

function statusOf (body: unknown) {
  let value: unknown = typeof body === 'string' ? JSON.parse(body) : body
  if (isRecord(value) && isRecord(value.result)) value = value.result
  return isRecord(value) && isRecord(value.status) ? value.status : null
}

/** Moves use the same selected printer and timeout, without asking about its job queue. */
export async function readMovementStatus () {
  return movementStatus(statusOf(await within(readSelected(), START_CHECK_MS)))
}

/** Only during this printer's final start checks. A resume is not a checked start. */
export function movementAtStart (key: string) {
  const status = inFlight.get(key)?.checking
  return status === undefined ? undefined : movementStatus(status)
}

function movementStatus (status: Record<string, unknown> | null) {
  const state = status && isRecord(status.print_stats) ? status.print_stats.state : null
  const pause = status?.pause_resume
  const idle = status?.idle_timeout
  const machine = status?.m1_machine
  if (typeof state !== 'string' || ![...STARTABLE, 'paused', 'printing'].includes(state) ||
      (pause != null && (!isRecord(pause) || (pause.is_paused != null && typeof pause.is_paused !== 'boolean'))) ||
      (idle != null && (!isRecord(idle) || (idle.state != null && typeof idle.state !== 'string'))) ||
      (machine != null && (!isRecord(machine) || (machine.activity != null && typeof machine.activity !== 'string')))) {
    return null
  }
  return status
}

/** Why this answer does not allow a start; null when it does. */
function refusal (status: Record<string, unknown> | null, required?: string[]): StartHeld | null {
  const stats = status && isRecord(status.print_stats) ? status.print_stats : null
  const filename = stats && typeof stats.filename === 'string' ? stats.filename : ''
  // A printer set up without [pause_resume] answers nothing (or null) for it: it has no such pause to lose.
  const paused = status && isRecord(status.pause_resume) ? status.pause_resume.is_paused ?? null : null
  const state = stats?.state
  if (state === 'paused' || paused === true) return { kind: 'held', why: 'paused', message: PAUSED_MESSAGE, filename }
  if (state === 'printing') return { kind: 'held', why: 'printing', message: RUNNING_MESSAGE, filename }
  if (typeof state !== 'string' || !STARTABLE.includes(state) || (paused !== null && paused !== false)) {
    return { kind: 'held', why: 'unchecked', message: CHECK_FAILED_MESSAGE, filename, cause: new Error('Unexpected printer status answer') }
  }
  const reason = atWork(status) ? 'The printer is busy.' : partsRefusal(status, 'print', required)
  if (reason) return { kind: 'held', why: 'changed', message: reason + ' Nothing was started.', filename }
  return null
}

/** The sentence a printer gave with a 409, so it is shown as it is; null for anything else. */
export function refusalSentence (error: unknown): string | null {
  const response = isRecord(error) && isRecord(error.response) ? error.response : null
  if (!response || response.status !== 409) return null
  let data: unknown = response.data
  if (typeof data === 'string') {
    try { data = JSON.parse(data) } catch { return null }
  }
  const message = isRecord(data) && isRecord(data.error) ? data.error.message : null
  return typeof message === 'string' && message ? message : null
}

export async function guardedStart<T> (options: StartOptions<T>): Promise<StartOutcome<T>> {
  const { key } = options
  if (inFlight.has(key)) return { kind: 'pending' }
  const mark = options.since ?? interruptMark()
  const page = options.read ? undefined : setupPage.beforeStart?.(!!options.startsQueue)
  // No read, timeout or in-flight lock spans the wait for a person.
  if (page?.wait && !await page.wait) return { kind: 'held', why: 'changed', message: 'Nothing was started.', filename: '' }
  if (inFlight.has(key)) return { kind: 'pending' }
  const mine: StartInFlight = {}
  inFlight.set(key, mine)
  let hold: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    if (hold) clearTimeout(hold)
    if (inFlight.get(key) === mine) inFlight.delete(key)
  }
  let sent = false
  const late = pressExpired()
  try {
    let held: StartHeld | null
    let status: Record<string, unknown> | null = null
    // Asked at the same time as the printer, and waited for only when the printer allows a start: a resume never waits for it.
    const queue = options.startsQueue
      ? null
      : queueRefusal((async () => (options.readQueue ?? readSelectedQueue)())(), options.name || 'The printer')
    try {
      const body = await within(Promise.resolve((options.read ?? readSelected)()), START_CHECK_MS)
      status = statusOf(body)
      held = refusal(status, page?.required)
    } catch (cause) {
      held = { kind: 'held', why: 'unchecked', message: CHECK_FAILED_MESSAGE, filename: '', cause }
    }
    if (!held) held = await queue
    // Pressed since the start was asked for: whatever the answer says, it is older than the press.
    if (mark !== false && interruptMark() !== mark) return { kind: 'held', why: 'interrupted', message: INTERRUPTED_MESSAGE, filename: '' }
    if (held) return held.why === 'printing' && options.running ? { ...held, message: options.running } : held
    // A typed script can also contain a move. Its synchronous final check
    // must use this answer, never a previous read or a different printer.
    mine.checking = status
    const current = (!page || page.current()) && (!options.still || options.still())
    delete mine.checking
    if (!current) {
      return { kind: 'held', why: 'changed', message: 'Nothing was started: the printer changed.', filename: '' }
    }
    // Looked at last, right before the send: timers can be late, and an answer in time may be acted on too late.
    if (late()) return { kind: 'held', why: 'unchecked', message: LATE_MESSAGE, filename: '', cause: new Error(`Not sent within ${START_CHECK_MS} ms`) }
    hold = setTimeout(release, START_HOLD_MS)
    const done = (async () => {
      try {
        return await options.start()
      } catch (error) {
        const sentence = refusalSentence(error)
        throw sentence ? new Error(sentence) : error
      } finally {
        release()
      }
    })()
    sent = true
    return { kind: 'sent', done }
  } finally {
    if (!sent) release()
  }
}
