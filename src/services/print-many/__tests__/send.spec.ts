/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { checkPrintUpload } from '@/services/slicer-bridge/vendor/printer-client/multipart/check'
import type { PrintRoute, PrintRouteBody, PrintRouteKind, PrintRouteResponse } from '../route'
import {
  sendMany,
  sendOne,
  START_ANSWER_MS,
  type SendJob,
  type SendStep,
  type SendTarget
} from '../send'
import { INTERRUPTED_MESSAGE } from '@/services/print-start/guard'
import { interruptMark, notePrintInterrupted, noteSocketRequest } from '@/services/print-start/interrupt'

const CHECKSUM = 'a'.repeat(64)
const GCODE_BYTES = new TextEncoder().encode('G28\nG1 X10 Y10 F3000\n')

function makeJob (overrides: Partial<SendJob> = {}): SendJob {
  return {
    name: 'benchy.gcode',
    bytes: GCODE_BYTES,
    checksum: CHECKSUM,
    intent: 'print',
    ...overrides
  }
}

function makeTarget (id: string, name: string, entryOverrides: Partial<DirectoryEntry> = {}): SendTarget {
  const endpointId = id.padEnd(64, '0').slice(0, 64)
  return {
    key: `cloud:${endpointId}`,
    name,
    entry: {
      key: `cloud:${endpointId}`,
      section: 'cloud',
      name,
      endpointId,
      health: 'online',
      detail: 'Ready',
      host: null,
      active: null,
      linkedTo: 'mine',
      saved: [],
      ...entryOverrides
    },
    plateClear: true
  }
}

interface RecordedCall {
  method: 'GET' | 'POST';
  path: string;
  body?: PrintRouteBody;
  timeoutMs?: number;
}

interface FakePrinterOptions {
  kind?: PrintRouteKind;
  initialState?: string;
  initialFilename?: string;
  /** Optional state/filename returned on the SECOND print_stats read (between upload and start). */
  afterUploadState?: string;
  afterUploadFilename?: string;
  onStats?: (callIndex: number, signal?: AbortSignal) => Promise<PrintRouteResponse> | PrintRouteResponse;
  onUpload?: (
    body: PrintRouteBody | undefined,
    progress?: (sent: number, total: number | null) => void,
    signal?: AbortSignal
  ) => Promise<PrintRouteResponse> | PrintRouteResponse;
  onStart?: (
    body: PrintRouteBody | undefined,
    timeoutMs?: number
  ) => Promise<PrintRouteResponse> | PrintRouteResponse;
  onQueue?: (
    body: PrintRouteBody | undefined,
    timeoutMs?: number
  ) => Promise<PrintRouteResponse> | PrintRouteResponse;
  /** The printer's own queue; 404 (none) when left out. */
  queueStatus?: () => Promise<PrintRouteResponse> | PrintRouteResponse;
  /** What GET /server/config answers; refused when left out. */
  config?: Record<string, unknown>;
}

function makeFakeRoute (options: FakePrinterOptions = {}): { route: PrintRoute, calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  let statsCount = 0

  const route: PrintRoute = {
    kind: options.kind ?? 'cloud',
    async request (method, path, body, progress, timeoutMs, signal) {
      calls.push({ method, path, body, timeoutMs })

      if (method === 'GET' && path.startsWith('/printer/objects/query')) {
        const index = statsCount++
        if (options.onStats) return options.onStats(index, signal)
        const state = index >= 1 && options.afterUploadState !== undefined
          ? options.afterUploadState
          : (options.initialState ?? 'standby')
        const filename = index >= 1 && options.afterUploadFilename !== undefined
          ? options.afterUploadFilename
          : (options.initialFilename ?? '')
        return {
          status: 200,
          json: { result: { status: { print_stats: { state, filename } } } }
        }
      }

      if (method === 'GET' && path === '/server/job_queue/status' && options.queueStatus) return options.queueStatus()
      if (method === 'GET' && path === '/server/config' && options.config) return { status: 200, json: { result: { config: options.config } } }

      if (method === 'POST' && path === '/server/files/upload') {
        if (options.onUpload) return options.onUpload(body, progress, signal)
        const total = body && body.bytes instanceof Uint8Array ? body.bytes.byteLength : 0
        progress?.(Math.floor(total / 2), total)
        progress?.(total, total)
        return {
          status: 201,
          json: {
            item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength },
            print_started: false,
            print_queued: false
          }
        }
      }

      if (method === 'POST' && path === '/printer/print/start') {
        if (options.onStart) return options.onStart(body, timeoutMs)
        return { status: 200, json: { result: 'ok' } }
      }

      if (method === 'POST' && path === '/server/job_queue/job') {
        if (options.onQueue) return options.onQueue(body, timeoutMs)
        return { status: 200, json: { result: { queued_jobs: [] } } }
      }

      return { status: 404, json: { error: { message: `Unhandled ${method} ${path}` } } }
    }
  }

  return { route, calls }
}

afterEach(() => {
  vi.useRealTimers()
})

function routeFromMap (routes: Map<string, PrintRoute>) {
  return (entry: DirectoryEntry): PrintRoute => {
    const route = routes.get(entry.key)
    if (!route) throw new Error(`No fake route registered for ${entry.key}`)
    return route
  }
}

describe('sendMany & sendOne', () => {
  it('uploads and starts on 2 printers and emits progress steps', async () => {
    const t1 = makeTarget('1', 'Walnut')
    const t2 = makeTarget('2', 'Oak')
    const p1 = makeFakeRoute({ kind: 'lan' })
    const p2 = makeFakeRoute({ kind: 'cloud' })
    const routes = new Map([[t1.entry.key, p1.route], [t2.entry.key, p2.route]])

    const updates: Array<{ key: string, step: SendStep }> = []
    const results = await sendMany(
      makeJob(),
      [t1, t2],
      { resolveRoute: routeFromMap(routes) },
      (key, step) => updates.push({ key, step })
    )

    expect(results).toEqual([
      { key: t1.key, name: 'Walnut', outcome: 'started', path: 'benchy.gcode', route: 'lan' },
      { key: t2.key, name: 'Oak', outcome: 'started', path: 'benchy.gcode', route: 'cloud' }
    ])
    expect(p1.calls.map(c => `${c.method} ${c.path}`)).toEqual([
      'GET /printer/objects/query?print_stats=state,filename',
      'POST /server/files/upload',
      'GET /server/job_queue/status',
      'GET /printer/objects/query?print_stats=state,filename&pause_resume=is_paused&m1_machine=missing,ready,activity,gate&idle_timeout=state',
      'POST /printer/print/start'
    ])
    expect(p1.calls[4].body).toEqual({
      bytes: JSON.stringify({ filename: 'benchy.gcode' }),
      contentType: 'application/json'
    })
    expect(updates.some(u => u.key === t1.key && u.step.phase === 'uploading' && u.step.sent > 0)).toBe(true)
    expect(updates.some(u => u.key === t2.key && u.step.phase === 'starting')).toBe(true)
  })

  it('sends checksum and file name in the multipart body and never print=true', async () => {
    const target = makeTarget('1', 'Walnut')
    const printer = makeFakeRoute()

    await sendOne(
      makeJob({ name: 'part_42.gcode', checksum: CHECKSUM }),
      target,
      { resolveRoute: () => printer.route },
      () => {}
    )

    const uploadCall = printer.calls.find(c => c.path === '/server/files/upload')
    expect(uploadCall?.body).toBeDefined()
    if (!uploadCall?.body) throw new Error('Expected upload body')
    const bodyBytes = uploadCall.body.bytes as Uint8Array
    const bodyText = new TextDecoder().decode(bodyBytes)

    expect(bodyText).toContain(`name="checksum"\r\n\r\n${CHECKSUM}`)
    expect(bodyText).toContain('name="root"\r\n\r\ngcodes')
    expect(bodyText).toContain('filename="part_42.gcode"')
    expect(bodyText).not.toContain('name="print"')
    expect(bodyText).not.toContain('print=true')

    const verdict = checkPrintUpload({
      headers: {
        'Content-Type': uploadCall.body.contentType,
        'Content-Length': String(bodyBytes.byteLength)
      },
      body: bodyBytes
    })
    expect(verdict.ok).toBe(true)
    if (verdict.ok) {
      expect(verdict.fields.root).toBe('gcodes')
      expect(verdict.fields.checksum).toBe(CHECKSUM)
      expect(verdict.fields.print).toBeUndefined()
      expect(verdict.file.name).toBe('part_42.gcode')
      expect(verdict.file.bytes).toEqual(GCODE_BYTES)
    }
  })

  it('runs a pool of 5 printers with at most 3 in flight at once', async () => {
    const targets = [1, 2, 3, 4, 5].map(n => makeTarget(String(n), `M1-${n}`))
    let active = 0
    let peak = 0
    const releaseQueue: Array<() => void> = []

    const routes = new Map<string, PrintRoute>()
    for (const t of targets) {
      const fake = makeFakeRoute({
        onUpload: () => new Promise<PrintRouteResponse>((resolve) => {
          active++
          if (active > peak) peak = active
          releaseQueue.push(() => {
            active--
            resolve({
              status: 201,
              json: {
                item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength },
                print_started: false,
                print_queued: false
              }
            })
          })
        })
      })
      routes.set(t.entry.key, fake.route)
    }

    const done = sendMany(
      makeJob(),
      targets,
      { resolveRoute: routeFromMap(routes) },
      () => {}
    )

    // Let the first batch reach upload.
    await vi.waitFor(() => expect(releaseQueue.length).toBe(3))
    expect(peak).toBe(3)
    expect(active).toBe(3)

    // Release one at a time and ensure active never exceeds 3.
    // eslint-disable-next-line no-unmodified-loop-condition -- `active` changes in the fake route's callbacks
    while (releaseQueue.length > 0 || active > 0) {
      const next = releaseQueue.shift()
      if (next) next()
      await Promise.resolve()
      await Promise.resolve()
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(peak).toBeLessThanOrEqual(3)
    }

    const results = await done
    expect(peak).toBe(3)
    expect(results.every(r => r.outcome === 'started')).toBe(true)
    expect(results.map(r => r.name)).toEqual(['M1-1', 'M1-2', 'M1-3', 'M1-4', 'M1-5'])
  })

  it('skips a busy printer without uploading in print mode, but queues it in queue mode', async () => {
    const busy = makeTarget('1', 'Boxwood')
    const printRoute = makeFakeRoute({ initialState: 'printing', initialFilename: 'bracket.gcode' })

    const printResults = await sendMany(
      makeJob({ intent: 'print' }),
      [busy],
      { resolveRoute: () => printRoute.route },
      () => {}
    )
    expect(printResults[0]).toMatchObject({
      key: busy.key,
      outcome: 'skipped',
      reason: 'A print is running. Nothing was started.'
    })
    expect(printRoute.calls.some(c => c.path === '/server/files/upload')).toBe(false)

    // Same busy printer in queue mode uploads and posts to job_queue.
    const queueRoute = makeFakeRoute({ initialState: 'paused', initialFilename: 'bracket.gcode' })
    const queueResults = await sendMany(
      makeJob({ intent: 'queue' }),
      [busy],
      { resolveRoute: () => queueRoute.route },
      () => {}
    )
    expect(queueResults[0]).toMatchObject({
      key: busy.key,
      outcome: 'queued',
      path: 'benchy.gcode'
    })
    expect(queueRoute.calls.map(c => c.path)).toEqual([
      '/printer/objects/query?print_stats=state,filename',
      '/server/files/upload',
      '/server/job_queue/job'
    ])
    expect(queueRoute.calls[2].body).toEqual({
      bytes: JSON.stringify({ filenames: ['benchy.gcode'] }),
      contentType: 'application/json'
    })
  })

  it('supports upload-only intent without starting or queuing', async () => {
    const target = makeTarget('1', 'Walnut')
    const fake = makeFakeRoute()

    const result = await sendOne(
      makeJob({ intent: 'upload' }),
      target,
      { resolveRoute: () => fake.route },
      () => {}
    )
    expect(result).toEqual({
      key: target.key,
      name: 'Walnut',
      outcome: 'uploaded',
      path: 'benchy.gcode',
      route: 'cloud'
    })
    expect(fake.calls.map(c => c.path)).toEqual([
      '/printer/objects/query?print_stats=state,filename',
      '/server/files/upload'
    ])
  })

  it('keeps other printers starting when one upload is refused (e.g. disk full)', async () => {
    const t1 = makeTarget('1', 'FullDisk')
    const t2 = makeTarget('2', 'Healthy')
    const refused = makeFakeRoute({
      onUpload: () => ({ status: 500, json: { error: { message: 'Disk full' } } })
    })
    const healthy = makeFakeRoute()
    const routes = new Map([[t1.entry.key, refused.route], [t2.entry.key, healthy.route]])

    const results = await sendMany(
      makeJob(),
      [t1, t2],
      { resolveRoute: routeFromMap(routes) },
      () => {}
    )

    expect(results[0]).toMatchObject({
      key: t1.key,
      outcome: 'failed',
      error: { kind: 'refused', message: 'Disk full', status: 500 }
    })
    expect(results[1]).toMatchObject({
      key: t2.key,
      outcome: 'started',
      path: 'benchy.gcode'
    })
  })

  it('marks start unanswered after 150 s as failed/unconfirmed (fake timers)', async () => {
    vi.useFakeTimers()
    const target = makeTarget('1', 'SlowStart')
    const fake = makeFakeRoute({
      onStart: () => new Promise<PrintRouteResponse>(() => {
        // Intentionally never answers.
      })
    })

    const promise = sendOne(
      makeJob(),
      target,
      { resolveRoute: () => fake.route },
      () => {}
    )

    await vi.advanceTimersByTimeAsync(START_ANSWER_MS)
    const result = await promise

    expect(result).toMatchObject({
      key: target.key,
      outcome: 'failed',
      path: 'benchy.gcode',
      error: {
        kind: 'unconfirmed',
        message: "Uploaded; the printer didn't confirm the start: check it"
      }
    })
  })

  it('returns uploaded (not started) when printer becomes busy between upload and start', async () => {
    const target = makeTarget('1', 'Race')
    const fake = makeFakeRoute({
      initialState: 'standby',
      afterUploadState: 'printing',
      afterUploadFilename: 'other_job.gcode'
    })

    const result = await sendOne(
      makeJob(),
      target,
      { resolveRoute: () => fake.route },
      () => {}
    )

    expect(result).toMatchObject({
      key: target.key,
      outcome: 'uploaded',
      path: 'benchy.gcode',
      message: 'Uploaded, not started: A print is running. Nothing was started.'
    })
    expect(fake.calls.some(c => c.path === '/printer/print/start')).toBe(false)
  })

  it.each([
    ['the printer says paused', () => ({ status: 200, json: { result: { status: { print_stats: { state: 'standby', filename: '' }, pause_resume: { is_paused: true } } } } }), 'Uploaded, not started: A print is paused. Resume or cancel it first.'],
    ['the read fails', () => { throw new TypeError('Failed to fetch') }, "Uploaded, not started: Couldn't check the printer. Nothing was started."]
  ])('uploads and starts nothing when, right before the start, %s', async (_what, second, message) => {
    const fake = makeFakeRoute({
      onStats: index => index ? second() : { status: 200, json: { result: { status: { print_stats: { state: 'standby', filename: '' } } } } }
    })
    const result = await sendOne(makeJob(), makeTarget('1', 'Held'), { resolveRoute: () => fake.route }, () => {})
    expect(result).toMatchObject({ outcome: 'uploaded', path: 'benchy.gcode', message })
    expect(fake.calls.some(c => c.path === '/printer/print/start')).toBe(false)
  })

  it('a stop pressed while the files are still going up starts nothing on the open printer, and the other starts', async () => {
    const open = makeTarget('1', 'Open')
    const other = makeTarget('2', 'Other')
    let release: () => void = () => {}
    const held = new Promise<void>(resolve => { release = resolve })
    const answer = { status: 201, json: { item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength }, print_started: false, print_queued: false } }
    const upload = async () => { await held; return answer }
    const p1 = makeFakeRoute({ onUpload: upload })
    const p2 = makeFakeRoute({ onUpload: upload })
    const routes = new Map([[open.entry.key, p1.route], [other.entry.key, p2.route]])

    const sending = sendMany(makeJob(), [open, other], { resolveRoute: routeFromMap(routes), isOpenPrinter: entry => entry.key === open.entry.key }, () => {})
    await vi.waitFor(() => expect(p1.calls.some(c => c.path === '/server/files/upload')).toBe(true))
    noteSocketRequest('printer.emergency_stop')
    release()

    const [first, second] = await sending
    expect(first).toMatchObject({ outcome: 'uploaded', message: `Uploaded, not started: ${INTERRUPTED_MESSAGE}` })
    expect(p1.calls.some(c => c.path === '/printer/print/start')).toBe(false)
    expect(second).toMatchObject({ outcome: 'started' })
  })

  it('maps HTTP 403 and 401 to forbidden with the access-revoked message', async () => {
    const t403 = makeTarget('1', 'Revoked403')
    const t401 = makeTarget('2', 'Revoked401')
    const r403 = makeFakeRoute({
      onUpload: () => ({ status: 403, json: { error: 'access-denied:files: revoked' } })
    })
    const r401 = makeFakeRoute({
      onStats: () => ({ status: 401, json: { error: { message: 'Unauthorized' } } })
    })
    const routes = new Map([[t403.entry.key, r403.route], [t401.entry.key, r401.route]])

    const results = await sendMany(
      makeJob(),
      [t403, t401],
      { resolveRoute: routeFromMap(routes) },
      () => {}
    )

    expect(results[0]).toMatchObject({
      outcome: 'failed',
      error: { kind: 'forbidden', status: 403, message: "You don't have access to print on it any more" }
    })
    expect(results[1]).toMatchObject({
      outcome: 'failed',
      error: { kind: 'forbidden', status: 401, message: "You don't have access to print on it any more" }
    })
  })

  it('abort before upload produces cancelled, while abort after start leaves started untouched', async () => {
    // 1. Abort before upload finishes -> cancelled.
    const abortBefore = new AbortController()
    const tBefore = makeTarget('1', 'BeforeUpload')
    const rBefore = makeFakeRoute({
      onStats: () => {
        abortBefore.abort()
        return { status: 200, json: { result: { status: { print_stats: { state: 'standby', filename: '' } } } } }
      }
    })
    const resBefore = await sendOne(
      makeJob(),
      tBefore,
      { resolveRoute: () => rBefore.route },
      () => {},
      abortBefore.signal
    )
    expect(resBefore).toMatchObject({
      outcome: 'failed',
      error: { kind: 'cancelled' }
    })
    expect(rBefore.calls.some(c => c.path === '/server/files/upload')).toBe(false)

    // 2. Abort after start is in flight / completed -> stays started, never sends cancel.
    const abortAfter = new AbortController()
    const tAfter = makeTarget('2', 'AfterStart')
    const startDeferred: { resolve: ((res: PrintRouteResponse) => void) | null } = { resolve: null }
    const rAfter = makeFakeRoute({
      onStart: () => new Promise<PrintRouteResponse>((resolve) => {
        startDeferred.resolve = resolve
        abortAfter.abort()
      })
    })
    const afterPromise = sendOne(
      makeJob(),
      tAfter,
      { resolveRoute: () => rAfter.route },
      () => {},
      abortAfter.signal
    )
    await vi.waitFor(() => expect(startDeferred.resolve).not.toBeNull())
    startDeferred.resolve?.({ status: 200, json: { result: 'ok' } })
    const resAfter = await afterPromise

    expect(resAfter).toMatchObject({
      outcome: 'started',
      path: 'benchy.gcode'
    })
    expect(rAfter.calls.some(c => c.path === '/printer/print/cancel')).toBe(false)
  })

  it('maps offline, mid-upload lost, unsafe filename refused, and bluetooth-lost errors', async () => {
    const tOffline = makeTarget('1', 'Offline')
    const tLost = makeTarget('2', 'Lost')
    const tBle = makeTarget('3', 'BleDrop')

    const rOffline = makeFakeRoute({
      onStats: () => { throw new TypeError('Failed to fetch') }
    })
    const rLost = makeFakeRoute({
      onUpload: (_body, progress) => {
        progress?.(512, 1024)
        throw new Error('stream reset')
      }
    })
    const rBle = makeFakeRoute({
      kind: 'bluetooth',
      onUpload: () => { throw new Error('GATT disconnected') }
    })
    const routes = new Map([
      [tOffline.entry.key, rOffline.route],
      [tLost.entry.key, rLost.route],
      [tBle.entry.key, rBle.route]
    ])

    const results = await sendMany(
      makeJob(),
      [tOffline, tLost, tBle],
      { resolveRoute: routeFromMap(routes) },
      () => {}
    )
    expect(results[0]).toMatchObject({ outcome: 'failed', error: { kind: 'offline' } })
    expect(results[1]).toMatchObject({ outcome: 'failed', error: { kind: 'lost' } })
    expect(results[2]).toMatchObject({
      outcome: 'failed',
      error: { kind: 'bluetooth-lost', message: 'Bluetooth link lost' }
    })

    // Unsafe filename fails cleanly with refused and never uploads.
    const safePrinter = makeFakeRoute()
    const badName = await sendOne(
      makeJob({ name: '../escape.gcode' }),
      tOffline,
      { resolveRoute: () => safePrinter.route },
      () => {}
    )
    expect(badName).toMatchObject({ outcome: 'failed', error: { kind: 'refused' } })
    expect(safePrinter.calls.some(c => c.path === '/server/files/upload')).toBe(false)
  })

  it('supports retrying a single failed printer with sendOne', async () => {
    const target = makeTarget('1', 'Flaky')
    let attempt = 0
    const fake = makeFakeRoute({
      onUpload: () => {
        attempt++
        if (attempt === 1) throw new TypeError('network down')
        return {
          status: 201,
          json: {
            item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength },
            print_started: false,
            print_queued: false
          }
        }
      }
    })

    const [first] = await sendMany(
      makeJob(),
      [target],
      { resolveRoute: () => fake.route },
      () => {}
    )
    expect(first.outcome).toBe('failed')

    const retried = await sendOne(
      makeJob(),
      target,
      { resolveRoute: () => fake.route },
      () => {}
    )
    expect(retried).toMatchObject({ outcome: 'started', path: 'benchy.gcode' })
  })

  it('blocks a cloud viewer entry before contacting the printer', async () => {
    const viewer = makeTarget('1', 'ViewerPrinter', {
      cloud: {
        id: '1'.padEnd(64, '0'),
        name: 'ViewerPrinter',
        model: 'Muon3D M1',
        version: '1.0.0',
        linked_at: 1,
        last_seen: 2,
        online: true,
        online_since: 1,
        role: 'viewer',
        shared: true
      }
    })
    const resolveRoute = vi.fn()

    const result = await sendOne(makeJob(), viewer, { resolveRoute }, () => {})
    expect(result).toMatchObject({
      outcome: 'failed',
      error: { kind: 'forbidden', message: 'View only: ask the owner for print access' }
    })
    expect(resolveRoute).not.toHaveBeenCalled()
  })

  it('serializes Bluetooth targets one at a time while keeping the pool independent', async () => {
    const b1 = makeTarget('1', 'BLE-1', { route: 'bluetooth' })
    const b2 = makeTarget('2', 'BLE-2', { route: 'bluetooth' })
    let bleActive = 0
    let blePeak = 0

    const makeBle = () => makeFakeRoute({
      kind: 'bluetooth',
      onUpload: async () => {
        bleActive++
        if (bleActive > blePeak) blePeak = bleActive
        await new Promise(resolve => setTimeout(resolve, 10))
        bleActive--
        return {
          status: 201,
          json: {
            item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength },
            print_started: false,
            print_queued: false
          }
        }
      }
    })

    const r1 = makeBle()
    const r2 = makeBle()
    const routes = new Map([[b1.entry.key, r1.route], [b2.entry.key, r2.route]])

    const results = await sendMany(
      makeJob(),
      [b1, b2],
      { resolveRoute: routeFromMap(routes) },
      () => {}
    )

    expect(blePeak).toBe(1)
    expect(results.every(r => r.outcome === 'started')).toBe(true)
  })

  it('gives Bluetooth targets their own serial lane without holding general pool slots (NIT 2)', async () => {
    const b1 = makeTarget('1', 'BLE-1', { route: 'bluetooth' })
    const b2 = makeTarget('2', 'BLE-2', { route: 'bluetooth' })
    const b3 = makeTarget('3', 'BLE-3', { route: 'bluetooth' })
    const l1 = makeTarget('4', 'LAN-1')
    const l2 = makeTarget('5', 'LAN-2')
    const l3 = makeTarget('6', 'LAN-3')

    let bleActive = 0
    let blePeak = 0
    const bleHold: Array<() => void> = []
    let lanStarted = 0

    const makeBlockingBle = () => makeFakeRoute({
      kind: 'bluetooth',
      onUpload: () => new Promise<PrintRouteResponse>((resolve) => {
        bleActive++
        if (bleActive > blePeak) blePeak = bleActive
        bleHold.push(() => {
          bleActive--
          resolve({
            status: 201,
            json: {
              item: { path: 'benchy.gcode', root: 'gcodes', size: GCODE_BYTES.byteLength },
              print_started: false,
              print_queued: false
            }
          })
        })
      })
    })

    const makeFastLan = () => makeFakeRoute({
      kind: 'lan',
      onStart: () => {
        lanStarted++
        return { status: 200, json: { result: 'ok' } }
      }
    })

    const routes = new Map([
      [b1.entry.key, makeBlockingBle().route],
      [b2.entry.key, makeBlockingBle().route],
      [b3.entry.key, makeBlockingBle().route],
      [l1.entry.key, makeFastLan().route],
      [l2.entry.key, makeFastLan().route],
      [l3.entry.key, makeFastLan().route]
    ])

    const done = sendMany(
      makeJob(),
      [b1, b2, b3, l1, l2, l3],
      { resolveRoute: routeFromMap(routes) },
      () => {}
    )

    // All 3 LAN targets must finish even while BLE-1 is still blocked and BLE-2/BLE-3 wait behind it.
    await vi.waitFor(() => expect(lanStarted).toBe(3))
    expect(blePeak).toBe(1)
    expect(bleHold).toHaveLength(1)

    // Now release the Bluetooth targets one by one.
    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => expect(bleHold.length).toBeGreaterThan(i))
      expect(blePeak).toBe(1)
      bleHold[i]()
    }

    const results = await done
    expect(blePeak).toBe(1)
    expect(results.map(r => r.name)).toEqual(['BLE-1', 'BLE-2', 'BLE-3', 'LAN-1', 'LAN-2', 'LAN-3'])
    expect(results.every(r => r.outcome === 'started')).toBe(true)
  })

  it('prefers the parsed checksum message over generic HTTP 422 text (NIT 7)', async () => {
    const target = makeTarget('1', 'CorruptUpload')
    const fake = makeFakeRoute({
      onUpload: () => ({ status: 422, json: { error: { message: 'Unprocessable Entity' } } })
    })

    const result = await sendOne(
      makeJob(),
      target,
      { resolveRoute: () => fake.route },
      () => {}
    )

    expect(result).toMatchObject({
      outcome: 'failed',
      error: {
        kind: 'refused',
        status: 422,
        message: 'The file the printer wrote does not match its checksum',
        detail: 'Unprocessable Entity'
      }
    })
  })

  it('uses chosenRoute when deciding knownBluetooth so explicit bluetooth serializes resolution and explicit lan stays on the pool', async () => {
    // 1. Explicit chosenRoute === 'bluetooth' without entry.route === 'bluetooth' still serializes route resolution
    //    and never occupies the general concurrency pool.
    const b1 = makeTarget('1', 'ChosenBLE-1')
    const b2 = makeTarget('2', 'ChosenBLE-2')
    const b3 = makeTarget('3', 'ChosenBLE-3')
    const l1 = makeTarget('4', 'ExplicitLAN', {
      route: 'bluetooth',
      lan: {
        host: '192.168.1.40',
        apiUrl: 'http://192.168.1.40',
        name: 'ExplicitLAN',
        endpointId: '4'.padEnd(64, '0'),
        link: { phase: 'linked' }
      }
    })

    let bleResolveActive = 0
    let bleResolvePeak = 0
    const bleResolveHolds: Array<() => void> = []
    let lanStarted = false

    const lanFake = makeFakeRoute({
      kind: 'lan',
      onStart: () => {
        lanStarted = true
        return { status: 200, json: { result: 'ok' } }
      }
    })

    const done = sendMany(
      makeJob(),
      [b1, b2, b3, l1],
      {
        routeDeps: {
          chosenRoute: (entry) => (entry.key === l1.entry.key ? 'lan' : 'bluetooth'),
          lanRoute: () => lanFake.route,
          bluetoothRoute: async () => new Promise<PrintRoute>((resolve) => {
            bleResolveActive++
            if (bleResolveActive > bleResolvePeak) bleResolvePeak = bleResolveActive
            bleResolveHolds.push(() => {
              bleResolveActive--
              resolve(makeFakeRoute({ kind: 'bluetooth' }).route)
            })
          })
        }
      },
      () => {}
    )

    // Explicit LAN target (even though entry.route === 'bluetooth') must not wait behind the BLE lane.
    await vi.waitFor(() => expect(lanStarted).toBe(true))
    expect(bleResolvePeak).toBe(1)
    expect(bleResolveHolds).toHaveLength(1)

    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => expect(bleResolveHolds.length).toBeGreaterThan(i))
      expect(bleResolvePeak).toBe(1)
      bleResolveHolds[i]()
    }

    const results = await done
    expect(bleResolvePeak).toBe(1)
    expect(results.every(r => r.outcome === 'started')).toBe(true)
    expect(results[3].route).toBe('lan')
  })
})

describe('a printer\'s plate and its own queue (KAN-13309)', () => {
  const run = async (options: FakePrinterOptions, intent: SendJob['intent'] = 'print', plateClear = true) => {
    const printer = makeFakeRoute(options)
    const target = { ...makeTarget('1', 'Walnut'), plateClear }
    const result = await sendOne(makeJob({ intent }), target, { resolveRoute: () => printer.route }, () => {})
    const posted = printer.calls.filter(c => c.method === 'POST' && c.path !== '/server/files/upload').map(c => c.path)
    return { result, posted }
  }
  const queue = (queueState: string, jobs: number) => () => ({
    status: 200,
    json: { result: { queue_state: queueState, queued_jobs: Array.from({ length: jobs }, (_, i) => ({ job_id: String(i) })) } }
  })
  const plate = "Uploaded, not started: the plate of Walnut isn't confirmed."
  const running = "Uploaded, not started: Walnut's queue starts prints by itself. Pause the queue first, or add this to it."
  const unread = "Uploaded, not started: Walnut's queue could not be read."

  it('starts nothing without that printer\'s tick, and goes on with the others', async () => {
    const one = makeFakeRoute()
    const two = makeFakeRoute()
    const t1 = { ...makeTarget('1', 'Walnut'), plateClear: false }
    const t2 = makeTarget('2', 'Oak')
    const routes = new Map([[t1.entry.key, one.route], [t2.entry.key, two.route]])
    const results = await sendMany(makeJob(), [t1, t2], { resolveRoute: routeFromMap(routes) }, () => {})
    expect(results[0]).toMatchObject({ outcome: 'uploaded', reason: plate })
    expect(results[1]).toMatchObject({ outcome: 'started' })
  })

  it.each([
    ['a ready queue with a job', queue('ready', 1), running],
    ['a loading queue with a job', queue('loading', 1), running],
    ['a queue that is refused', () => ({ status: 500, json: {} }), unread],
    ['an answer that is not a queue', () => ({ status: 200, json: { result: {} } }), unread]
  ])('does not start past %s', async (_, queueStatus, reason) => {
    const { result, posted } = await run({ queueStatus })
    expect(result).toMatchObject({ outcome: 'uploaded', reason })
    expect(posted).toEqual([])
  })

  it('does not start when the queue does not answer in time', async () => {
    vi.useFakeTimers()
    const pending = run({ queueStatus: () => new Promise(() => {}) })
    await vi.advanceTimersByTimeAsync(5_000)
    expect((await pending).result).toMatchObject({ outcome: 'uploaded', reason: unread })
  })

  it.each([
    ['there is no queue', undefined],
    ['the queue is paused', queue('paused', 2)],
    ['the queue is empty', queue('ready', 0)]
  ])('starts when %s', async (_, queueStatus) => {
    const { result, posted } = await run({ queueStatus })
    expect(result.outcome).toBe('started')
    expect(posted).toEqual(['/printer/print/start'])
  })

  it.each([
    ['the printer Control is on', true, 'uploaded', []],
    ['another printer', false, 'queued', ['/server/job_queue/job']]
  ])('a stop pressed after Retry asked, for %s (KAN-13897)', async (_, open, outcome, added) => {
    const printer = makeFakeRoute({})
    const since = interruptMark()
    notePrintInterrupted()
    const result = await sendOne(makeJob({ intent: 'queue' }), { ...makeTarget('1', 'Walnut'), plateClear: true }, { resolveRoute: () => printer.route, isOpenPrinter: () => open }, () => {}, undefined, since)
    expect(result.outcome).toBe(outcome)
    expect(printer.calls.filter(c => c.method === 'POST' && c.path !== '/server/files/upload').map(c => c.path)).toEqual(added)
  })

  it('still says busy for a printer that started meanwhile', async () => {
    const { result } = await run({ queueStatus: queue('ready', 1), afterUploadState: 'printing' })
    expect(result.reason).toBe('Uploaded, not started: A print is running. Nothing was started.')
  })

  it.each([
    ['preheating is on', { preheat_on_queue: { enable: true } }],
    ['its settings are refused', undefined]
  ])('adds nothing to an idle printer\'s queue without the tick when %s', async (_, config) => {
    const { result, posted } = await run({ config }, 'queue', false)
    expect(result).toMatchObject({ outcome: 'uploaded', reason: plate })
    expect(posted).toEqual([])
  })

  it.each([
    ['preheating is off', { config: { preheat_on_queue: { enable: false } } }, false],
    ['a print is running', { initialState: 'printing', config: { preheat_on_queue: { enable: true } } }, false],
    ['the plate is ticked', {}, true]
  ])('adds to the queue when %s', async (_, options, plateClear) => {
    const { result, posted } = await run(options, 'queue', plateClear)
    expect(result.outcome).toBe('queued')
    expect(posted).toEqual(['/server/job_queue/job'])
  })
})
