/**
 * Runs Diagnostics collector expressions away from Control's origin (KAN-11324).
 *
 * Collectors are text from the Diagnostics layout, which lives in the printer's Moonraker database, so anyone who can
 * write that database writes code that runs here. They used to run in a same-origin frame with no sandbox, where
 * `parent.localStorage` held the cloud tokens.
 *
 * Now there are two walls:
 * - A frame with `sandbox="allow-scripts"` and never `allow-same-origin`: an opaque origin with no Web Storage,
 *   cookies or IndexedDB of Control's, which can't reach into Control's window. Its own policy (a <meta> CSP) gives it
 *   no network, and lets it start only a blob: worker.
 * - The collectors run in that dedicated worker, never in the frame's document. A worker has no DOM, so a collector
 *   can't navigate the frame (`location`, a meta refresh, a link or a form), and it inherits the frame's policy, so it
 *   has no network either. The frame's own script only relays: it makes the worker, passes each request to it and the
 *   answer back, and terminates it when it takes too long.
 *
 * The frame is `srcdoc`, not a URL: a printer's nginx sends `X-Frame-Options: DENY` outside /slicer/, so a URL frame
 * would break Diagnostics on every printer-served Control until a MuonOS release. A srcdoc frame inherits Control's
 * page policy as well as its own, so KAN-11330 (a URL, /embed/eval.html, with its own header) must land before any
 * page policy on Control drops 'unsafe-eval' (KAN-11332 is gated on it; docs/security/embed-csp.md).
 *
 * The handshake. Control names the frame with its own origin (the frame's `name`, so the script and its hash stay the
 * same everywhere). The frame posts ready to that origin only. Control checks the ready came from that frame's window
 * with the opaque origin "null", and hands it one end of a MessageChannel. The frame takes the port only from its
 * parent at that origin. Everything after that goes over the channel, so nothing else can receive the printer status
 * or have an answer applied. A second ready, or a second `load`, ends the frame.
 *
 * What crosses: Control posts `{type, id, printer, collectors}` (structured data; a JSON copy of the printer status
 * and the collector texts, never code built from them, and nothing from Control's storage). The answer is
 * `{type, id, results}`. Control takes it only for the request in flight, and keeps only one value per collector it
 * asked for, of type number, string (at most 1000 characters), boolean or null. At most one request per feature is in
 * flight; a newer one replaces any that is waiting. The worker gets 800 ms per request before the frame terminates it
 * and answers with errors. An answer that hasn't come within a second of being sent (the clock starts once the frame
 * has said it is ready) removes the frame, and so does a second `load`. Anything in flight or waiting is then refused,
 * and the next request makes a new frame, at once after one failure, then after a rest that doubles with each failure
 * in a row. The status tick doesn't run in a background tab, and drops its sandbox there and when Diagnostics is off
 * (store/printer/actions.ts); the collector preview drops its own when it closes.
 *
 * Limit: a collector can still spin its worker until the frame terminates it, which costs CPU but no longer blocks
 * Control's page.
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
export const WORKER_TIMEOUT_MS = 800
export const EVAL_READY_TIMEOUT_MS = 5000
/** After a second failure in a row the sandbox rests before it is rebuilt: 2 s, doubling to at most a minute. */
export const EVAL_BACKOFF_BASE_MS = 2000
export const EVAL_BACKOFF_MAX_MS = 60000
const MAX_ERROR_LENGTH = 200
const MAX_VALUE_LENGTH = 1000

export const REQUEST = 'muon-eval'
export const RESULT = 'muon-eval-result'
export const READY = 'muon-eval-ready'
export const PORT = 'muon-eval-port'

/** The worker: the only place a collector runs. It sees `printer` and the worker's own globals, nothing else. */
export const WORKER_SCRIPT = `'use strict';
var run = new Function('printer', '__collector', 'return eval(__collector)');
function text (err) {
  try { return String(err && err.message ? err.message : err); } catch (_) { return 'The collector failed'; }
}
self.onmessage = function (e) {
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
      results.push({ e: text(err) });
    }
  }
  self.postMessage({ type: '${RESULT}', id: d.id, results: results });
};`

/**
 * The frame's only script: a relay, which never runs a collector. Its SHA-256 is EVALUATOR_HASH (a test keeps the
 * two in step).
 */
export const EVALUATOR_SCRIPT = `(function () {
  'use strict';
  var host = window.parent;
  var expected = window.name;
  if (host === window || !expected) return;
  var url = URL.createObjectURL(new Blob([${JSON.stringify(WORKER_SCRIPT)}], { type: 'text/javascript' }));
  var port = null;
  var worker = null;
  var pending = null;
  var timer = 0;
  function stop (message) {
    clearTimeout(timer);
    if (worker) { worker.terminate(); worker = null; }
    if (!pending) return;
    var d = pending;
    pending = null;
    var results = [];
    for (var i = 0; i < d.count; i++) results.push({ e: message });
    port.postMessage({ type: '${RESULT}', id: d.id, results: results });
  }
  function start () {
    worker = new Worker(url);
    worker.onmessage = function (w) {
      var r = w.data;
      if (!pending || !r || r.id !== pending.id) return;
      clearTimeout(timer);
      pending = null;
      port.postMessage({ type: '${RESULT}', id: r.id, results: r.results });
    };
    worker.onerror = function (ev) {
      ev.preventDefault();
      stop('The collectors could not run');
    };
  }
  function onRequest (m) {
    var d = m.data;
    if (!d || d.type !== '${REQUEST}' || typeof d.id !== 'number' || !Array.isArray(d.collectors)) return;
    if (pending) stop('A newer request replaced this one');
    if (!worker) start();
    pending = { id: d.id, count: d.collectors.length };
    timer = setTimeout(function () { stop('The collectors took too long and were stopped'); }, ${WORKER_TIMEOUT_MS});
    worker.postMessage(d);
  }
  function onPort (e) {
    if (e.source !== host || e.origin !== expected || !e.data || e.data.type !== '${PORT}' || !e.ports || !e.ports[0]) return;
    window.removeEventListener('message', onPort);
    port = e.ports[0];
    port.onmessage = onRequest;
  }
  window.addEventListener('message', onPort);
  host.postMessage({ type: '${READY}' }, expected);
})();`

export const EVALUATOR_HASH = 'sha256-Nfr9Ds5pbJYOc4Ieff4NyyiiLCtVf4XrtPRKRFQZ84Y='

// 'unsafe-eval' is for the worker, which inherits this policy; the frame's own script never evaluates anything.
export const EVALUATOR_POLICY = `default-src 'none'; script-src '${EVALUATOR_HASH}' 'unsafe-eval'; worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'`

export const EVALUATOR_DOCUMENT = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${EVALUATOR_POLICY}"></head><body><script>${EVALUATOR_SCRIPT}</script></body></html>`

interface Job {
  printer: unknown;
  collectors: string[];
  resolve: (outcomes: CollectorOutcome[]) => void;
  reject: (err: unknown) => void;
}

const fromFrame = (e: MessageEvent, win: Window | null): boolean => win !== null && e.source === win && e.origin === 'null'

const resetError = () => new Error('The collector sandbox was reset')

/** Keeps one checked outcome per collector asked for, in order; anything else in the answer is ignored. */
export function readResults (collectors: string[], results: unknown[]): CollectorOutcome[] {
  return collectors.map((_, i): CollectorOutcome => {
    const r = results[i] as { v?: unknown, e?: unknown } | null | undefined
    if (r && typeof r === 'object' && Object.prototype.hasOwnProperty.call(r, 'v')) {
      const v = r.v
      if (typeof v === 'number') return { ok: true, value: Number.isFinite(v) ? v : null }
      if (typeof v === 'string') return { ok: true, value: v.slice(0, MAX_VALUE_LENGTH) }
      if (v === null || typeof v === 'boolean') return { ok: true, value: v }
    }
    if (r && typeof r === 'object' && typeof r.e === 'string') return { ok: false, error: r.e.slice(0, MAX_ERROR_LENGTH) }
    return { ok: false, error: 'The collector gave no usable answer' }
  })
}

class Evaluator {
  private frame: HTMLIFrameElement | null = null
  private opening: Promise<MessagePort> | null = null
  private port: MessagePort | null = null
  private busy = false
  private waiting: Job | null = null
  private nextId = 1
  /** Ends whatever is under way: the open() waiting for ready, or the request in flight. */
  private abort: ((err: Error) => void) | null = null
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
    const port = await this.open()
    // The frame may have been reset while ready was on its way here: never post to a port that is no longer current.
    if (port !== this.port) throw resetError()
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const clock: { timer?: ReturnType<typeof setTimeout> } = {}
      const done = () => {
        clearTimeout(clock.timer)
        port.onmessage = null
        if (this.abort === stop) this.abort = null
      }
      const stop = (err: Error) => {
        done()
        reject(err)
      }
      this.abort = stop
      port.onmessage = (e: MessageEvent) => {
        const d = e.data
        if (!d || d.type !== RESULT || d.id !== id || !Array.isArray(d.results)) return
        done()
        this.failures = 0
        resolve(readResults(job.collectors, d.results))
      }
      try {
        port.postMessage({ type: REQUEST, id, printer: job.printer, collectors: job.collectors })
      } catch (err) {
        // Not structured-cloneable, or the port is gone: nothing was sent, and nothing is left behind.
        return stop(err instanceof Error ? err : new Error(String(err)))
      }
      clock.timer = setTimeout(() => {
        done()
        this.fail()
        reject(new Error('The collectors took too long and were stopped'))
      }, EVAL_TIMEOUT_MS)
    })
  }

  private open (): Promise<MessagePort> {
    if (this.opening) return this.opening
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', EVAL_SANDBOX)
    frame.setAttribute('referrerpolicy', 'no-referrer')
    frame.setAttribute('aria-hidden', 'true')
    frame.setAttribute('data-tid', 'collector-sandbox')
    // The only origin the frame will say ready to, or take a port from.
    frame.name = window.location.origin
    frame.tabIndex = -1
    frame.style.display = 'none'
    frame.srcdoc = EVALUATOR_DOCUMENT
    let loads = 0
    frame.addEventListener('load', () => {
      // The first load is the relay; another means a new document in the frame: never trust it again.
      if (++loads > 1 && this.frame === frame) this.fail()
    })
    this.frame = frame
    let ready = false
    const onReady = (e: MessageEvent) => {
      if (!fromFrame(e, frame.contentWindow) || e.data?.type !== READY) return
      // A second ready is a new document in the frame: never trust it again.
      if (ready) {
        if (this.frame === frame) this.fail()
        return
      }
      ready = true
      settle()
      const channel = new MessageChannel()
      this.port = channel.port1
      // An opaque origin can't be named as a target, so '*': it goes to this frame's window alone, checked above.
      frame.contentWindow?.postMessage({ type: PORT }, '*', [channel.port2])
      resolve(channel.port1)
    }
    let resolve!: (port: MessagePort) => void
    let reject!: (err: Error) => void
    const opening = new Promise<MessagePort>((_resolve, _reject) => {
      resolve = _resolve
      reject = _reject
    })
    const timer = setTimeout(() => {
      cancel(new Error('The collector sandbox did not start'))
      if (this.frame === frame) this.fail()
    }, EVAL_READY_TIMEOUT_MS)
    const settle = () => {
      clearTimeout(timer)
      if (this.abort === cancel) this.abort = null
    }
    const cancel = (err: Error) => {
      settle()
      window.removeEventListener('message', onReady)
      reject(err)
    }
    this.abort = cancel
    // Stays on after ready, to catch a second one; removed when the frame goes (destroy).
    window.addEventListener('message', onReady)
    this.removeReady = () => window.removeEventListener('message', onReady)
    this.opening = opening
    document.body.appendChild(frame)
    return opening
  }

  private removeReady: (() => void) | null = null

  /** A timeout, a frame that never started, or a new document in it: rebuild, resting first after repeated failures. */
  private fail () {
    this.failures++
    const rest = this.failures < 2 ? 0 : Math.min(EVAL_BACKOFF_BASE_MS * 2 ** (this.failures - 2), EVAL_BACKOFF_MAX_MS)
    this.restUntil = Date.now() + rest
    this.destroy()
  }

  /** Removes the frame and refuses whatever was opening, in flight or waiting for it. */
  destroy () {
    const abort = this.abort
    const waiting = this.waiting
    this.abort = null
    this.waiting = null
    this.removeReady?.()
    this.removeReady = null
    this.port?.close()
    this.port = null
    this.frame?.remove()
    this.frame = null
    this.opening = null
    abort?.(resetError())
    waiting?.reject(resetError())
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

/** Removes the sandbox kept for `feature`, refusing anything in flight or waiting; the next call makes a new one. */
export function dropSandbox (feature: string) {
  evaluators.get(feature)?.destroy()
  evaluators.delete(feature)
}

/** Tests only: drops every sandbox. */
export function resetSandboxes () {
  for (const evaluator of evaluators.values()) evaluator.destroy()
  evaluators.clear()
}
