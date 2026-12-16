/**
 * Runs Diagnostics collector expressions away from Control's origin (KAN-11324).
 *
 * Collectors are text from the Diagnostics layout, which lives in the printer's Moonraker database, so anyone who can
 * write that database writes code that runs here. They used to run in a same-origin frame with no sandbox, where
 * `parent.localStorage` held the cloud tokens. Now they run in a frame with `sandbox="allow-scripts"` and never
 * `allow-same-origin`: an opaque origin with no Web Storage, cookies or IndexedDB of its own, which can't reach into
 * Control's window. Its own policy (a <meta> CSP) also gives it no network.
 *
 * The frame is `srcdoc`, not a URL: a printer's nginx sends `X-Frame-Options: DENY` outside /slicer/, so a URL frame
 * would break Diagnostics on every printer-served Control until a MuonOS release. KAN-11303 moves it to a URL with its
 * own header once both servers send one.
 *
 * What crosses: Control posts `{type, id, printer, collectors}` (structured data; a JSON copy of the printer status
 * and the collector texts, never code built from them, and nothing from Control's storage). The frame answers
 * `{type, id, results}`. Control takes an answer only from that frame's window with the opaque origin "null", only
 * for the request in flight, and keeps only one value per collector it asked for, of type number, string, boolean
 * or null. At most one request per feature is in flight; a newer one replaces any that is waiting. An answer that
 * hasn't come within a second of being sent (the clock starts only once the frame has said it is ready) removes the
 * frame, and so does a second `load` (the frame navigated itself). Any request still waiting is then refused, and the
 * next one makes a new frame, at once after one failure, then after a rest that doubles with each failure in a row.
 * The status tick doesn't run in a background tab (store/printer/actions.ts).
 *
 * Limit: on browsers that run a sandboxed frame on the page's own thread, a collector that never returns still
 * freezes the page; the timeout can't interrupt it (it was so before too).
 */

export type CollectorValue = number | string | boolean | null
export type CollectorOutcome = { ok: true, value: CollectorValue } | { ok: false, error: string }

/** Thrown to a caller whose request was replaced by a newer one before it was sent: nothing to apply. */
export class SupersededError extends Error {
  constructor () {
    super('A newer evaluation replaced this one')
    this.name = 'SupersededError'
  }
}

export const EVAL_SANDBOX = 'allow-scripts'
export const EVAL_TIMEOUT_MS = 1000
export const EVAL_READY_TIMEOUT_MS = 5000
/** After a second failure in a row the sandbox rests before it is rebuilt: 2 s, doubling to at most a minute. */
export const EVAL_BACKOFF_BASE_MS = 2000
export const EVAL_BACKOFF_MAX_MS = 60000
const MAX_ERROR_LENGTH = 200

export const REQUEST = 'muon-eval'
export const RESULT = 'muon-eval-result'
export const READY = 'muon-eval-ready'

/**
 * The frame's only script. Collectors run through a function made here, so they see `printer` and the frame's own
 * globals, never this script's variables. Its SHA-256 is EVALUATOR_HASH (a test keeps the two in step).
 */
export const EVALUATOR_SCRIPT = `(function () {
  'use strict';
  var host = window.parent;
  if (host === window) return;
  var run = new Function('printer', '__collector', 'return eval(__collector)');
  window.addEventListener('message', function (e) {
    if (e.source !== host) return;
    var d = e.data;
    if (!d || d.type !== '${REQUEST}' || typeof d.id !== 'number' || !Array.isArray(d.collectors)) return;
    var results = [];
    for (var i = 0; i < d.collectors.length; i++) {
      try {
        var v = run(d.printer, String(d.collectors[i]));
        var t = typeof v;
        results.push(v === null || t === 'number' || t === 'string' || t === 'boolean'
          ? { v: v }
          : { e: 'The collector gave something that is not a number, text or true/false' });
      } catch (err) {
        results.push({ e: String(err && err.message ? err.message : err) });
      }
    }
    host.postMessage({ type: '${RESULT}', id: d.id, results: results }, '*');
  });
  host.postMessage({ type: '${READY}' }, '*');
})();`

export const EVALUATOR_HASH = 'sha256-w8J5hQTkBoiu7TGlAF0q1JNFtGyfqoMDgBA1PnSGsds='

export const EVALUATOR_POLICY = `default-src 'none'; script-src '${EVALUATOR_HASH}' 'unsafe-eval'; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'`

export const EVALUATOR_DOCUMENT = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${EVALUATOR_POLICY}"></head><body><script>${EVALUATOR_SCRIPT}</script></body></html>`

interface Job {
  printer: unknown;
  collectors: string[];
  resolve: (outcomes: CollectorOutcome[]) => void;
  reject: (err: unknown) => void;
}

const fromFrame = (e: MessageEvent, win: Window | null): boolean => win !== null && e.source === win && e.origin === 'null'

/** Keeps one checked outcome per collector asked for, in order; anything else in the answer is ignored. */
export function readResults (collectors: string[], results: unknown[]): CollectorOutcome[] {
  return collectors.map((_, i): CollectorOutcome => {
    const r = results[i] as { v?: unknown, e?: unknown } | null | undefined
    if (r && typeof r === 'object' && Object.prototype.hasOwnProperty.call(r, 'v')) {
      const v = r.v
      if (typeof v === 'number') return { ok: true, value: Number.isFinite(v) ? v : null }
      if (v === null || typeof v === 'string' || typeof v === 'boolean') return { ok: true, value: v }
    }
    if (r && typeof r === 'object' && typeof r.e === 'string') return { ok: false, error: r.e.slice(0, MAX_ERROR_LENGTH) }
    return { ok: false, error: 'The collector gave no usable answer' }
  })
}

class Evaluator {
  private frame: HTMLIFrameElement | null = null
  private opening: Promise<Window> | null = null
  private busy = false
  private waiting: Job | null = null
  private nextId = 1
  private abortInFlight: ((err: Error) => void) | null = null
  private failures = 0
  private restUntil = 0

  run (printer: unknown, collectors: string[]): Promise<CollectorOutcome[]> {
    return new Promise((resolve, reject) => {
      const rest = this.restUntil - Date.now()
      if (rest > 0) return reject(new Error(`The collector sandbox failed; trying again in ${Math.ceil(rest / 1000)} s`))
      if (this.waiting) this.waiting.reject(new SupersededError())
      this.waiting = { printer, collectors, resolve, reject }
      this.pump().catch(() => {})
    })
  }

  private async pump () {
    if (this.busy || !this.waiting) return
    const job = this.waiting
    this.waiting = null
    this.busy = true
    try {
      job.resolve(await this.send(job))
    } catch (err) {
      job.reject(err)
    } finally {
      this.busy = false
      this.pump().catch(() => {})
    }
  }

  private async send (job: Job): Promise<CollectorOutcome[]> {
    const win = await this.open()
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer)
        window.removeEventListener('message', onMessage)
        this.abortInFlight = null
      }
      const timer = setTimeout(() => {
        done()
        this.fail()
        reject(new Error('The collectors took too long and were stopped'))
      }, EVAL_TIMEOUT_MS)
      const onMessage = (e: MessageEvent) => {
        if (!fromFrame(e, win)) return
        const d = e.data
        if (!d || d.type !== RESULT || d.id !== id || !Array.isArray(d.results)) return
        done()
        this.failures = 0
        resolve(readResults(job.collectors, d.results))
      }
      this.abortInFlight = (err: Error) => {
        done()
        reject(err)
      }
      window.addEventListener('message', onMessage)
      // An opaque origin can't be named as a target, so '*': it goes to this frame's window alone.
      win.postMessage({ type: REQUEST, id, printer: job.printer, collectors: job.collectors }, '*')
    })
  }

  private open (): Promise<Window> {
    if (this.opening) return this.opening
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', EVAL_SANDBOX)
    frame.setAttribute('referrerpolicy', 'no-referrer')
    frame.setAttribute('aria-hidden', 'true')
    frame.setAttribute('data-tid', 'collector-sandbox')
    frame.tabIndex = -1
    frame.style.display = 'none'
    frame.srcdoc = EVALUATOR_DOCUMENT
    let loads = 0
    frame.addEventListener('load', () => {
      // The first load is the evaluator; another means the frame navigated itself: never trust it again.
      if (++loads > 1 && this.frame === frame) this.fail()
    })
    this.frame = frame
    const opening = new Promise<Window>((resolve, reject) => {
      const timer = setTimeout(() => {
        window.removeEventListener('message', onReady)
        if (this.frame === frame) this.fail()
        reject(new Error('The collector sandbox did not start'))
      }, EVAL_READY_TIMEOUT_MS)
      const onReady = (e: MessageEvent) => {
        if (this.frame !== frame || !fromFrame(e, frame.contentWindow) || e.data?.type !== READY) return
        clearTimeout(timer)
        window.removeEventListener('message', onReady)
        resolve(frame.contentWindow as Window)
      }
      window.addEventListener('message', onReady)
    })
    this.opening = opening
    document.body.appendChild(frame)
    return opening
  }

  /** A timeout, a frame that never started, or one that navigated: rebuild, resting first after repeated failures. */
  private fail () {
    this.failures++
    const rest = this.failures < 2 ? 0 : Math.min(EVAL_BACKOFF_BASE_MS * 2 ** (this.failures - 2), EVAL_BACKOFF_MAX_MS)
    this.restUntil = Date.now() + rest
    this.destroy()
  }

  /** Removes the frame and refuses whatever was in flight or waiting for it. */
  destroy () {
    const abort = this.abortInFlight
    const waiting = this.waiting
    this.abortInFlight = null
    this.waiting = null
    this.frame?.remove()
    this.frame = null
    this.opening = null
    const reset = new Error('The collector sandbox was reset')
    abort?.(reset)
    waiting?.reject(reset)
  }
}

const evaluators = new Map<string, Evaluator>()

/**
 * Runs each collector over `printer` (send a plain JSON copy) in the sandbox kept for `feature`, and gives one outcome
 * per collector, in order. Rejects with SupersededError when a newer call for the same feature replaced this one
 * before it was sent, and with an Error when the sandbox failed or timed out.
 */
export default function sandboxedEval (feature: string, printer: unknown, collectors: string[]): Promise<CollectorOutcome[]> {
  if (collectors.length === 0) return Promise.resolve([])
  let evaluator = evaluators.get(feature)
  if (!evaluator) evaluators.set(feature, evaluator = new Evaluator())
  return evaluator.run(printer, collectors)
}

/** Tests only: drops every sandbox. */
export function resetSandboxes () {
  for (const evaluator of evaluators.values()) evaluator.destroy()
  evaluators.clear()
}
