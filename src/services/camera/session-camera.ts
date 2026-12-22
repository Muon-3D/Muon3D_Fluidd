/**
 * The camera of a printer open over WebTransport (KAN-9628). An `<img>` cannot use the session, and the session gives a
 * response body only whole, so an MJPEG stream (which never ends) cannot be read. Pictures are asked for one at a time
 * instead: the next only when the last has arrived, so a weak network slows it down by itself and nothing queues.
 */
import type { WebcamConfig } from '@/store/webcams/types'
import { camerasHeld, onCamerasReleased } from '@/services/managed-transport/priority'
import { isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import type { CameraUrlContext } from './secure-url'

export const NO_CAMERA_PATH = "This printer can't send the camera over this connection."
export const CAMERA_SILENT = 'The camera is not answering.'

/** The most pictures a second, on a good network. */
export const MAX_FPS = 10
/** A picture not here after this is given up on (the request itself cannot be cancelled). */
export const ANSWER_MS = 10_000
/** A request that never settles stops counting as under way after this. */
const FORGET_MS = 30_000
const RETRY_MS = [1_000, 2_000, 4_000]
/** Between pictures, at least this share of the last one's time is left to the rest of the session. */
const GAP_SHARE = 0.25

/**
 * The path on the printer that gives this camera's picture, or null: the printer is not open over WebTransport, or the
 * camera is not one of the printer's own `/webcam` addresses. Never a stream: its body would not end.
 */
export function sessionSnapshotPath (camera: Pick<WebcamConfig, 'snapshot_url' | 'stream_url'>, ctx: CameraUrlContext): string | null {
  if (!isWebTransportApiUrl(ctx.apiUrl)) return null
  const own = new URL(ctx.apiUrl as string).host
  const hosts = (ctx.printerHosts ?? []).map(h => h.toLowerCase())
  const stream = camera.stream_url ?? ''
  for (const raw of [camera.snapshot_url, stream.includes('action=stream') ? stream.replace('action=stream', 'action=snapshot') : '']) {
    if (!raw) continue
    let url: URL
    try { url = new URL(raw, ctx.apiUrl as string) } catch { continue }
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    const mine = url.host === own || (url.protocol === 'http:' && url.port === '' && hosts.includes(host))
    if (mine && /^\/webcam[\w-]*(\/|$)/.test(url.pathname) && !url.search.includes('action=stream')) {
      return `${url.pathname}${url.search}`
    }
  }
  return null
}

export interface SnapshotFeedOptions {
  /** Requests under way are counted by this, across viewers that come and go. */
  key: string;
  fetch: () => Promise<Response>;
  /** Draws the picture. The bitmap is closed once this returns. */
  draw: (bitmap: ImageBitmap) => void;
  /** The feed has given up, with the line to show. Only `start` again (Retry) asks again. */
  fail: (line: string) => void;
  decode?: (blob: Blob) => Promise<ImageBitmap>;
  /** The least time between the starts of two requests. */
  intervalMs?: () => number;
}

const underWay = new Map<string, Promise<unknown>>()

export function forgetRequestsUnderWay () {
  underWay.clear()
}

/** One camera's pictures, one request at a time, until `stop`. */
export class SnapshotFeed {
  private run = 0
  private running = false
  private failures = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private unwait: (() => void) | undefined

  private readonly o: SnapshotFeedOptions

  constructor (options: SnapshotFeedOptions) {
    this.o = options
  }

  start () {
    if (this.running) return
    this.running = true
    this.failures = 0
    this.next(++this.run, 0)
  }

  stop () {
    this.running = false
    this.run++
    clearTimeout(this.timer)
    this.unwait?.()
    this.unwait = undefined
  }

  private next (run: number, ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { this.ask(run) }, ms)
  }

  private giveUp (line: string) {
    this.stop()
    this.o.fail(line)
  }

  private async ask (run: number) {
    if (run !== this.run) return
    if (camerasHeld()) {
      this.unwait = onCamerasReleased(() => this.next(run, 0))
      return
    }
    const last = underWay.get(this.o.key)
    if (last) {
      // An earlier viewer's request is still out: wait for it, never ask beside it.
      const again = () => this.next(run, 0)
      last.then(again, again)
      return
    }
    const started = Date.now()
    let silent: ReturnType<typeof setTimeout> | undefined
    try {
      const request = this.o.fetch()
      const forget = setTimeout(() => done(), FORGET_MS)
      const done = () => {
        clearTimeout(forget)
        if (underWay.get(this.o.key) === request) underWay.delete(this.o.key)
      }
      underWay.set(this.o.key, request)
      request.then(done, done)
      silent = setTimeout(() => { if (run === this.run) this.giveUp(CAMERA_SILENT) }, ANSWER_MS)
      const response = await request
      if (run !== this.run) return
      const type = response.headers.get('content-type')
      // An older printer's software: refused (403), unknown (404), or a page where a picture should be.
      if ([403, 404, 405, 501].includes(response.status) || (response.ok && type && !type.startsWith('image/'))) {
        return this.giveUp(NO_CAMERA_PATH)
      }
      if (!response.ok) throw new Error(`camera: ${response.status}`)
      const bitmap = await (this.o.decode ?? createImageBitmap)(await response.blob())
      try {
        if (run !== this.run) return
        this.o.draw(bitmap)
      } finally {
        bitmap.close()
      }
      this.failures = 0
      const took = Date.now() - started
      this.next(run, Math.max((this.o.intervalMs?.() ?? 1000 / MAX_FPS) - took, took * GAP_SHARE))
    } catch {
      if (run !== this.run) return
      if (this.failures >= RETRY_MS.length) return this.giveUp(CAMERA_SILENT)
      this.next(run, RETRY_MS[this.failures++])
    } finally {
      clearTimeout(silent)
    }
  }
}
