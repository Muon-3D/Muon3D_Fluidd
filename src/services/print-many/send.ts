/**
 * Parallel print-to-many state machine (upload + start / queue / upload-only)
 * without switching Fluidd's selected printer.
 *
 * - Runs at most `MAX_CONCURRENT_SENDS` (3) printers at once; each printer is
 *   independent so one failure never stops the others.
 * - Bluetooth targets run one at a time on the radio.
 * - Reuses the vendored printer-client multipart builder (`buildUploadBody`:
 *   root=gcodes, checksum, never `print=true`) and answer parsers
 *   (`parseUploadAnswer`, `parsePrinterAnswer`).
 * - Exports both `sendMany` and `sendOne` so a UI retry re-runs a single printer.
 */
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { buildUploadBody, type UploadBody } from '@/services/slicer-bridge/vendor/printer-client/multipart/build'
import { isPrinterError, type PrinterError } from '@/services/slicer-bridge/vendor/printer-client/errors/kinds'
import { answerText, parsePrinterAnswer, parseUploadAnswer } from '@/services/slicer-bridge/vendor/printer-client/errors/parse'
import { guardedStart, PAUSED_MESSAGE, RUNNING_MESSAGE, START_CHECK_MS, START_CHECK_QUERY } from '@/services/print-start/guard'
import { printAccess } from './access'
import { interruptMark } from '@/services/print-start/interrupt'
import { QUEUE_READ_MS, queueMayHeat } from '@/services/print-start/queue-add'
import { countedSend } from './sends-running'
import { resolveRoute, RouteError, type PrintRoute, type PrintRouteKind, type ResolveRouteDeps } from './route'

/** Maximum printers uploading/starting concurrently in `sendMany`. */
export const MAX_CONCURRENT_SENDS = 3

/** How long `POST /printer/print/start` (and queue) may take to answer (150 s). */
export const START_ANSWER_MS = 150_000

/** How long a print_stats read may take: reads never wait forever (the selected route's client has no default here). */
export const READ_ANSWER_MS = 20_000

const PRINT_STATS_QUERY = '/printer/objects/query?print_stats=state,filename'
const UPLOAD_PATH = '/server/files/upload'
const START_PATH = '/printer/print/start'
const QUEUE_PATH = '/server/job_queue/job'
const QUEUE_STATUS_PATH = '/server/job_queue/status'
/** How long the read of a printer's own queue may take. */
export const QUEUE_STATUS_MS = 5000

const FORBIDDEN_MESSAGE = "You don't have access to print on it any more"
const BLUETOOTH_LOST_MESSAGE = 'Bluetooth link lost'
const UNCONFIRMED_START_MESSAGE = "Uploaded; the printer didn't confirm the start: check it"

export type SendIntent = 'print' | 'queue' | 'upload'

export interface SendJob {
  name: string;
  bytes: Uint8Array | ArrayBuffer;
  checksum: string;
  intent: SendIntent;
}

export interface SendTarget {
  key: string;
  name: string;
  entry: DirectoryEntry;
  /** The person ticked that this printer's plate is clear (KAN-13309). Without it nothing starts or warms. */
  plateClear?: boolean;
}

export type SendErrorKind =
  | 'offline'
  | 'lost'
  | 'refused'
  | 'forbidden'
  | 'bluetooth-lost'
  | 'unconfirmed'
  | 'cancelled'

export interface SendError {
  kind: SendErrorKind;
  message: string;
  status?: number;
  detail?: string;
}

export type SendOutcome = 'started' | 'queued' | 'uploaded' | 'skipped' | 'failed'

export interface SendResult {
  key: string;
  name: string;
  outcome: SendOutcome;
  /** Uploaded path in the gcodes root, once upload succeeded. */
  path?: string;
  /** Route kind used for this printer, when resolved. */
  route?: PrintRouteKind;
  /** Human-readable reason (set on `skipped`, busy-before-start `uploaded`, and `failed`). */
  reason?: string;
  /** Human-readable message (matches `reason` / `error.message`). */
  message?: string;
  /** Structured error on `failed` outcomes. */
  error?: SendError;
}

export type Result = SendResult

export type SendStep =
  | { phase: 'checking' }
  | { phase: 'uploading', sent: number, total: number | null }
  | { phase: 'starting' }
  | { phase: 'queuing' }
  | { phase: 'done', result: SendResult }

export interface SendDeps {
  /** Resolves a `PrintRoute` for `entry`. Takes precedence over `routeDeps`. */
  resolveRoute?: (entry: DirectoryEntry) => PrintRoute | Promise<PrintRoute>;
  /** Passed to `resolveRoute(entry, routeDeps)` when `deps.resolveRoute` is omitted. */
  routeDeps?: ResolveRouteDeps;
  /** Whether `entry` is the printer Fluidd is on: the one a stop pressed during a send is for. */
  isOpenPrinter?: (entry: DirectoryEntry) => boolean;
  /** Maximum concurrent printers in `sendMany` (defaults to `MAX_CONCURRENT_SENDS` = 3). */
  concurrency?: number;
  /** Timeout for start / queue answer in ms (defaults to `START_ANSWER_MS` = 150 000). */
  startAnswerMs?: number;
}

interface InternalOptions {
  /** interruptMark() when Send was pressed. */
  since?: number;
  getUploadBody?: () => UploadBody;
  /** Enqueues a resolved Bluetooth target onto the dedicated serial BLE lane without holding a pool slot. */
  enqueueBluetooth?: (routeKind: PrintRouteKind, run: () => Promise<SendResult>) => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function isBusyState (state: string): boolean {
  return state === 'printing' || state === 'paused'
}

/** Why the printer's own queue keeps a print from being started; null when it does not (none at all counts). */
async function queueStartsByItself (route: PrintRoute, name: string, signal?: AbortSignal): Promise<string | null> {
  const unread = `${name}'s queue could not be read.`
  try {
    const res = await raceWithTimeout(
      raceWithAbort(route.request('GET', QUEUE_STATUS_PATH, undefined, undefined, QUEUE_STATUS_MS, signal), signal),
      QUEUE_STATUS_MS
    )
    if (res.status === 404) return null
    const body = isRecord(res.json) && isRecord(res.json.result) ? res.json.result : res.json
    if (res.status >= 300 || !isRecord(body) || !Array.isArray(body.queued_jobs) || typeof body.queue_state !== 'string') return unread
    if (!body.queued_jobs.length || body.queue_state === 'paused') return null
    return `${name}'s queue starts prints by itself. Pause the queue first, or add this to it.`
  } catch {
    return unread
  }
}

function extractPrintStats (json: unknown): { state: string, filename: string } | null {
  if (!isRecord(json)) return null
  const root = isRecord(json.result) ? json.result : json
  const status = isRecord(root.status) ? root.status : null
  const stats = status && isRecord(status.print_stats) ? status.print_stats : null
  if (!stats || typeof stats.state !== 'string') return null
  return {
    state: stats.state,
    filename: typeof stats.filename === 'string' ? stats.filename : ''
  }
}

function isAbortError (err: unknown): boolean {
  if (!isRecord(err)) return false
  return err.name === 'AbortError' || err.name === 'CanceledError' || err.code === 'ERR_CANCELED'
}

function isTimeoutError (err: unknown): boolean {
  if (!isRecord(err)) return false
  return err.name === 'TimeoutError' || err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT' || err.kind === 'timeout'
}

function isBluetoothError (err: unknown): boolean {
  if (err instanceof RouteError && err.kind === 'bluetooth-lost') return true
  if (isRecord(err)) {
    if (err.kind === 'bluetooth-lost') return true
    if (typeof err.message === 'string' && /bluetooth/i.test(err.message)) return true
  }
  return false
}

function makeSendError (kind: SendErrorKind, message: string, extra: { status?: number, detail?: string } = {}): SendError {
  const error: SendError = { kind, message }
  if (extra.status !== undefined) error.status = extra.status
  if (extra.detail !== undefined && extra.detail !== '') error.detail = extra.detail
  return error
}

/** Maps a `PrinterError` from `parsePrinterAnswer` / `parseUploadAnswer` to a `SendError`. */
function mapPrinterError (parsed: PrinterError, rawBody?: unknown): SendError {
  const status = parsed.status
  // 401/403 access refusal (excluding 403 "File is loaded" busy and gateway upload-refused).
  if ((status === 401 || status === 403) && parsed.kind !== 'busy' && parsed.kind !== 'upload-refused') {
    return makeSendError('forbidden', FORBIDDEN_MESSAGE, { status, detail: parsed.detail })
  }
  if (parsed.kind === 'denied' || parsed.kind === 'signed-out') {
    return makeSendError('forbidden', FORBIDDEN_MESSAGE, { status, detail: parsed.detail })
  }
  if (parsed.kind === 'cancelled') {
    return makeSendError('cancelled', 'Cancelled')
  }
  if (parsed.kind === 'offline' || parsed.kind === 'unreachable') {
    return makeSendError('offline', "Couldn't reach the printer", { detail: parsed.detail })
  }
  if (parsed.kind === 'lost' || parsed.kind === 'timeout') {
    return makeSendError('lost', "Connection lost: the printer didn't answer", { detail: parsed.detail })
  }
  const detail = parsed.detail || answerText(rawBody) || ''
  // HTTP 422 checksum mismatch: Moonraker often returns generic "Unprocessable Entity"; prefer the parsed message.
  if (parsed.kind === 'checksum') {
    return makeSendError('refused', parsed.message, { status, detail })
  }
  // Moonraker or gateway refusal: prefer the printer's own cleaned error text.
  const message = detail || parsed.message
  return makeSendError('refused', message, { status, detail })
}

/** Maps a thrown transport/network exception to a `SendError`. */
function mapThrownError (
  err: unknown,
  context: {
    routeKind?: PrintRouteKind;
    signal?: AbortSignal;
    sentBytes?: number;
    committed?: boolean;
    starting?: boolean;
  }
): SendError {
  if (context.starting && isTimeoutError(err)) {
    return makeSendError('unconfirmed', UNCONFIRMED_START_MESSAGE)
  }
  if (!context.starting && (context.signal?.aborted || isAbortError(err))) {
    return makeSendError('cancelled', 'Cancelled')
  }
  if (err instanceof RangeError) {
    return makeSendError('refused', err.message)
  }
  if (isPrinterError(err)) {
    return mapPrinterError(err)
  }
  if (context.routeKind === 'bluetooth' || isBluetoothError(err)) {
    return makeSendError('bluetooth-lost', BLUETOOTH_LOST_MESSAGE)
  }
  if (err instanceof RouteError) {
    if (err.kind === 'timeout') return makeSendError('lost', "Connection lost: the printer didn't answer")
    if (err.kind === 'cancelled') return makeSendError('cancelled', 'Cancelled')
    return makeSendError('offline', err.message)
  }
  if (isRecord(err) && err.kind === 'lost') {
    const detail = typeof err.message === 'string' ? err.message : undefined
    return makeSendError('lost', "Connection lost: the printer didn't answer", { detail })
  }
  if (isTimeoutError(err) || (context.sentBytes && context.sentBytes > 0) || context.committed) {
    const detail = err instanceof Error ? err.message : undefined
    return makeSendError('lost', "Connection lost: the printer didn't answer", { detail })
  }
  const detail = err instanceof Error ? err.message : undefined
  return makeSendError('offline', "Couldn't reach the printer", { detail })
}

function makeTimeoutError (timeoutMs: number): Error {
  const err = new Error(`Timed out after ${timeoutMs} ms`)
  err.name = 'TimeoutError'
  return err
}

function raceWithTimeout<T> (promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) return promise
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(makeTimeoutError(timeoutMs))
    }, timeoutMs)
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function raceWithAbort<T> (promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      const err = new Error('The request was aborted')
      err.name = 'AbortError'
      reject(err)
    }
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

async function resolveForTarget (entry: DirectoryEntry, deps: SendDeps): Promise<PrintRoute> {
  if (deps.resolveRoute) return deps.resolveRoute(entry)
  if (deps.routeDeps) return resolveRoute(entry, deps.routeDeps)
  throw new RouteError('offline', "Printer isn't reachable")
}

async function sendOneInternal (
  job: SendJob,
  target: SendTarget,
  deps: SendDeps,
  onUpdate: (key: string, step: SendStep) => void,
  signal: AbortSignal | undefined,
  internal: InternalOptions
): Promise<SendResult | null> {
  const finish = (result: SendResult): SendResult => {
    onUpdate(target.key, { phase: 'done', result })
    return result
  }

  const fail = (
    error: SendError,
    extra: { route?: PrintRouteKind, path?: string } = {}
  ): SendResult => finish({
    key: target.key,
    name: target.name,
    outcome: 'failed',
    ...(extra.route ? { route: extra.route } : {}),
    ...(extra.path ? { path: extra.path } : {}),
    reason: error.message,
    message: error.message,
    error
  })

  if (signal?.aborted) {
    return fail(makeSendError('cancelled', 'Cancelled'))
  }

  // Gate view-only shares before opening a route or uploading.
  const access = printAccess(target.entry)
  if (!access.ok) {
    return fail(makeSendError('forbidden', access.reason ?? FORBIDDEN_MESSAGE))
  }

  const printerId = target.entry.endpointId ?? target.entry.cloud?.id ?? target.entry.nearby?.endpointId ?? null
  const chosen = deps.routeDeps?.chosenRoute?.(target.entry) ?? null
  const knownBluetooth = chosen !== null
    ? chosen === 'bluetooth'
    : (target.entry.route === 'bluetooth' ||
        (!!printerId && deps.routeDeps?.wantsBluetooth?.(printerId) === true))
  if (knownBluetooth && internal.enqueueBluetooth) {
    // Run route resolution (which may open GATT / BLE) + transfer on the dedicated serial BLE lane.
    internal.enqueueBluetooth('bluetooth', () => sendOneInternal(job, target, deps, onUpdate, signal, {
      getUploadBody: internal.getUploadBody,
      since: internal.since
    }) as Promise<SendResult>)
    return null
  }

  let route: PrintRoute
  try {
    route = await raceWithAbort(resolveForTarget(target.entry, deps), signal)
  } catch (err) {
    return fail(mapThrownError(err, { signal }))
  }

  if (signal?.aborted) {
    return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind })
  }

  const runOnRoute = async (): Promise<SendResult> => {
    if (signal?.aborted) {
      return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind })
    }

    const startAnswerMs = deps.startAnswerMs ?? START_ANSWER_MS

    // Step a: read print_stats fresh.
    onUpdate(target.key, { phase: 'checking' })
    let statsBefore: { state: string, filename: string }
    try {
      const statsRes = await raceWithAbort(
        route.request('GET', PRINT_STATS_QUERY, undefined, undefined, READ_ANSWER_MS, signal),
        signal
      )
      const parsedError = parsePrinterAnswer({ status: statsRes.status, body: statsRes.json })
      if (parsedError) {
        return fail(mapPrinterError(parsedError, statsRes.json), { route: route.kind })
      }
      const stats = extractPrintStats(statsRes.json)
      if (!stats) {
        return fail(makeSendError('refused', 'Unexpected printer status answer'), { route: route.kind })
      }
      statsBefore = stats
    } catch (err) {
      return fail(mapThrownError(err, { routeKind: route.kind, signal }), { route: route.kind })
    }

    if (signal?.aborted) {
      return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind })
    }

    if (job.intent === 'print' && isBusyState(statsBefore.state)) {
      const reason = statsBefore.state === 'paused' ? PAUSED_MESSAGE : RUNNING_MESSAGE
      return finish({
        key: target.key,
        name: target.name,
        outcome: 'skipped',
        route: route.kind,
        reason,
        message: reason
      })
    }

    // Step b: build multipart body (checksum, root=gcodes, never print=true) and upload.
    let uploadBody: UploadBody
    try {
      uploadBody = internal.getUploadBody
        ? internal.getUploadBody()
        : buildUploadBody({ name: job.name, bytes: job.bytes, checksum: job.checksum })
    } catch (err) {
      return fail(mapThrownError(err, { routeKind: route.kind, signal }), { route: route.kind })
    }

    if (signal?.aborted) {
      return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind })
    }

    let sentBytes = 0
    onUpdate(target.key, { phase: 'uploading', sent: 0, total: uploadBody.body.byteLength })
    let uploadedPath: string
    try {
      const uploadRes = await raceWithAbort(
        route.request(
          'POST',
          UPLOAD_PATH,
          { bytes: uploadBody.body, contentType: uploadBody.contentType },
          (sent, total) => {
            if (sent > sentBytes) sentBytes = sent
            onUpdate(target.key, { phase: 'uploading', sent, total })
          },
          undefined,
          signal
        ),
        signal
      )
      const parsed = parseUploadAnswer({ status: uploadRes.status, body: uploadRes.json })
      if ('kind' in parsed) {
        return fail(mapPrinterError(parsed, uploadRes.json), { route: route.kind })
      }
      uploadedPath = parsed.path
    } catch (err) {
      return fail(mapThrownError(err, { routeKind: route.kind, signal, sentBytes }), { route: route.kind })
    }

    const notStarted = (why: string): SendResult => {
      const message = `Uploaded, not started: ${why}`
      return finish({
        key: target.key,
        name: target.name,
        outcome: 'uploaded',
        path: uploadedPath,
        route: route.kind,
        reason: message,
        message
      })
    }
    const plateUnconfirmed = `the plate of ${target.name} isn't confirmed.`
    const read = async (path: string): Promise<unknown> => {
      const res = await raceWithAbort(route.request('GET', path, undefined, undefined, QUEUE_READ_MS, signal), signal)
      if (res.status >= 300) throw new Error(`HTTP ${res.status}`)
      return res.json
    }

    // Step c: upload-only / queue / print.
    if (job.intent === 'upload') {
      return finish({
        key: target.key,
        name: target.name,
        outcome: 'uploaded',
        path: uploadedPath,
        route: route.kind
      })
    }

    if (job.intent === 'queue') {
      if (signal?.aborted) {
        return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind, path: uploadedPath })
      }
      // Read right before adding: an idle printer may warm its bed for it.
      if (!target.plateClear && await queueMayHeat(read)) return notStarted(plateUnconfirmed)
      if (signal?.aborted) {
        return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind, path: uploadedPath })
      }
      onUpdate(target.key, { phase: 'queuing' })
      try {
        const queueRes = await raceWithTimeout(
          route.request(
            'POST',
            QUEUE_PATH,
            { bytes: JSON.stringify({ filenames: [uploadedPath] }), contentType: 'application/json' },
            undefined,
            startAnswerMs
          ),
          startAnswerMs
        )
        const parsedError = parsePrinterAnswer({ status: queueRes.status, body: queueRes.json })
        if (parsedError) {
          return fail(mapPrinterError(parsedError, queueRes.json), { route: route.kind, path: uploadedPath })
        }
      } catch (err) {
        return fail(mapThrownError(err, { routeKind: route.kind, committed: true }), { route: route.kind, path: uploadedPath })
      }
      return finish({
        key: target.key,
        name: target.name,
        outcome: 'queued',
        path: uploadedPath,
        route: route.kind
      })
    }

    // intent === 'print': re-read print_stats before starting.
    if (signal?.aborted) {
      return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind, path: uploadedPath })
    }
    onUpdate(target.key, { phase: 'starting' })
    if (!target.plateClear) return notStarted(plateUnconfirmed)
    const queueHolds = await queueStartsByItself(route, target.name, signal)
    if (signal?.aborted) {
      return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind, path: uploadedPath })
    }

    // Once start is sent, do NOT pass `signal`: an already-started print is never cancelled by aborting `signal`.
    // A stop for the open printer, pressed any time since Send, ends its start. Other printers are not its business.
    const outcome = await guardedStart({
      key: target.key,
      since: deps.isOpenPrinter && !deps.isOpenPrinter(target.entry) ? false : internal.since,
      read: async () => {
        const res = await raceWithAbort(
          route.request('GET', START_CHECK_QUERY, undefined, undefined, START_CHECK_MS, signal),
          signal
        )
        const parsedError = parsePrinterAnswer({ status: res.status, body: res.json })
        if (parsedError) throw parsedError
        return res.json
      },
      // A queue that runs by itself starts nothing of ours; a busy printer is still told as busy.
      still: () => !signal?.aborted && !queueHolds,
      start: () => raceWithTimeout(
        route.request(
          'POST',
          START_PATH,
          { bytes: JSON.stringify({ filename: uploadedPath }), contentType: 'application/json' },
          undefined,
          startAnswerMs
        ),
        startAnswerMs
      )
    })

    if (signal?.aborted && outcome.kind !== 'sent') {
      return fail(makeSendError('cancelled', 'Cancelled'), { route: route.kind, path: uploadedPath })
    }
    if (outcome.kind === 'pending') return notStarted('a start is already on its way')
    if (outcome.kind === 'held') {
      if (outcome.why === 'changed' && queueHolds) return notStarted(queueHolds)
      // Access taken away is its own answer, as before the upload.
      if (outcome.why === 'unchecked' && isPrinterError(outcome.cause)) {
        const error = mapPrinterError(outcome.cause)
        if (error.kind === 'forbidden') return fail(error, { route: route.kind, path: uploadedPath })
      }
      return notStarted(outcome.message)
    }

    try {
      const startRes = await outcome.done
      const parsedError = parsePrinterAnswer({ status: startRes.status, body: startRes.json })
      if (parsedError) {
        return fail(mapPrinterError(parsedError, startRes.json), { route: route.kind, path: uploadedPath })
      }
    } catch (err) {
      return fail(
        mapThrownError(err, { routeKind: route.kind, committed: true, starting: true }),
        { route: route.kind, path: uploadedPath }
      )
    }

    return finish({
      key: target.key,
      name: target.name,
      outcome: 'started',
      path: uploadedPath,
      route: route.kind
    })
  }

  // A route discovered to be Bluetooth via auto-fallback still moves to the serial BLE lane.
  const onBluetooth = route.kind === 'bluetooth' || knownBluetooth
  if (onBluetooth && internal.enqueueBluetooth) {
    internal.enqueueBluetooth(route.kind, runOnRoute)
    return null
  }

  return runOnRoute()
}

/**
 * Sends a single G-code job to one printer.
 * Used directly by `sendMany` and by UI retry actions for a single printer.
 */
export async function sendOne (
  job: SendJob,
  target: SendTarget,
  deps: SendDeps,
  onUpdate: (key: string, step: SendStep) => void,
  signal?: AbortSignal
): Promise<SendResult> {
  const since = interruptMark()
  return countedSend(async () => (await sendOneInternal(job, target, deps, onUpdate, signal, { since })) as SendResult)
}

/**
 * Sends one G-code job to `targets`, running at most `concurrency` (default 3)
 * printers at once. Every target is independent: one failure never stops the rest.
 * Bluetooth targets run on their own serial lane so waiting for the BLE radio
 * never holds one of the general concurrency slots.
 */
export async function sendMany (
  job: SendJob,
  targets: SendTarget[],
  deps: SendDeps,
  onUpdate: (key: string, step: SendStep) => void,
  signal?: AbortSignal
): Promise<SendResult[]> {
  return countedSend(() => sendToAll(job, targets, deps, onUpdate, signal))
}

async function sendToAll (
  job: SendJob,
  targets: SendTarget[],
  deps: SendDeps,
  onUpdate: (key: string, step: SendStep) => void,
  signal?: AbortSignal
): Promise<SendResult[]> {
  if (targets.length === 0) return []
  const since = interruptMark()

  // Build the multipart body lazily at most once and share its bytes across all targets.
  let cachedBody: UploadBody | null = null
  let cachedError: unknown = null
  let built = false
  const getUploadBody = (): UploadBody => {
    if (!built) {
      built = true
      try {
        cachedBody = buildUploadBody({ name: job.name, bytes: job.bytes, checksum: job.checksum })
      } catch (err) {
        cachedError = err
      }
    }
    if (cachedError) throw cachedError
    return cachedBody as UploadBody
  }

  // Dedicated serial lane for Bluetooth targets: runs one at a time without occupying the general pool.
  let bleTail: Promise<void> = Promise.resolve()
  const bleTasks: Promise<void>[] = []
  const enqueueBluetooth = (index: number, routeKind: PrintRouteKind, run: () => Promise<SendResult>) => {
    const target = targets[index]
    const previous = bleTail
    let release: () => void = () => {}
    const current = new Promise<void>((resolve) => { release = resolve })
    bleTail = previous.then(() => current, () => current)
    const task = (async () => {
      try {
        await raceWithAbort(previous, signal)
        if (signal?.aborted) {
          const err = new Error('The request was aborted')
          err.name = 'AbortError'
          throw err
        }
        results[index] = await run()
      } catch (err) {
        const sendError = mapThrownError(err, { routeKind, signal })
        const failed: SendResult = {
          key: target.key,
          name: target.name,
          outcome: 'failed',
          route: routeKind,
          reason: sendError.message,
          message: sendError.message,
          error: sendError
        }
        onUpdate(target.key, { phase: 'done', result: failed })
        results[index] = failed
      } finally {
        release()
      }
    })()
    bleTasks.push(task)
  }

  const limit = Math.max(1, Math.floor(deps.concurrency ?? MAX_CONCURRENT_SENDS))
  const results = new Array<SendResult>(targets.length)
  let nextIndex = 0
  const workerCount = Math.min(limit, targets.length)

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < targets.length) {
        const index = nextIndex++
        const result = await sendOneInternal(
          job,
          targets[index],
          deps,
          onUpdate,
          signal,
          {
            getUploadBody,
            since,
            enqueueBluetooth: (routeKind, run) => enqueueBluetooth(index, routeKind, run)
          }
        )
        if (result !== null) results[index] = result
      }
    })
  )

  await Promise.all(bleTasks)

  return results
}
