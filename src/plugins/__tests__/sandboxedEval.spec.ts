import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import sandboxedEval, {
  EVAL_BACKOFF_BASE_MS,
  EVAL_READY_TIMEOUT_MS,
  EVAL_SANDBOX,
  EVAL_TIMEOUT_MS,
  EVALUATOR_DOCUMENT,
  EVALUATOR_HASH,
  EVALUATOR_POLICY,
  EVALUATOR_SCRIPT,
  READY,
  REQUEST,
  RESULT,
  SupersededError,
  readResults,
  resetSandboxes
} from '../sandboxedEval'

// KAN-11324: collector expressions run in an opaque-origin sandbox, never on Control's origin. jsdom enforces no
// sandbox, so here the frame's window is a stand-in and these tests pin Control's side: the frame it makes, what it
// sends, and what it accepts. e2e/control/diagnostics-collectors.spec.ts runs hostile collectors in a real browser.

interface Captured { frame: HTMLIFrameElement, win: { postMessage: Mock }, removed: Mock }

let frames: Captured[] = []

beforeEach(() => {
  frames = []
  const append = document.body.appendChild.bind(document.body)
  vi.spyOn(document.body, 'appendChild').mockImplementation(((node: Node) => {
    if (!(node instanceof HTMLIFrameElement)) return append(node)
    // Not attached, so jsdom never runs the frame's script: this stand-in is the frame's window.
    const win = { postMessage: vi.fn() }
    Object.defineProperty(node, 'contentWindow', { get: () => win, configurable: true })
    const removed = vi.spyOn(node, 'remove') as unknown as Mock
    frames.push({ frame: node, win, removed })
    return node
  }) as typeof document.body.appendChild)
})

afterEach(() => {
  resetSandboxes()
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

const post = (data: unknown, source: unknown, origin = 'null') => {
  const event = new MessageEvent('message', { data, origin })
  Object.defineProperty(event, 'source', { value: source })
  window.dispatchEvent(event)
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

/** Makes the frame for the next call ready, and gives the request it was sent. */
const readyAndRequest = async (n = frames.length - 1) => {
  const { win } = frames[n]
  post({ type: READY }, win)
  await flush()
  const sent = win.postMessage.mock.calls.at(-1)
  return { win, message: sent?.[0], target: sent?.[1] }
}

describe('the sandbox frame', () => {
  it('runs only the evaluator script, whose hash its own policy names', () => {
    const hash = 'sha256-' + createHash('sha256').update(EVALUATOR_SCRIPT, 'utf8').digest('base64')
    expect(EVALUATOR_HASH).toBe(hash)
    expect(EVALUATOR_DOCUMENT).toContain(`<script>${EVALUATOR_SCRIPT}</script>`)
    expect(EVALUATOR_DOCUMENT.match(/<script/g)).toHaveLength(1)
    expect(EVALUATOR_DOCUMENT).toContain(`content="${EVALUATOR_POLICY}"`)
  })

  it('gives the evaluator no network, no other script and nothing else to load', () => {
    const directives = Object.fromEntries(EVALUATOR_POLICY.split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]))
    expect(directives['default-src']).toEqual(["'none'"])
    expect(directives['script-src']).toEqual([`'${EVALUATOR_HASH}'`, "'unsafe-eval'"])
    expect(directives['connect-src']).toEqual(["'none'"])
    expect(directives['img-src']).toEqual(["'none'"])
    expect(directives['frame-src']).toEqual(["'none'"])
    expect(directives['form-action']).toEqual(["'none'"])
    expect(EVALUATOR_POLICY).not.toContain('unsafe-inline')
  })

  it('is an opaque-origin, script-only sandbox: never allow-same-origin', async () => {
    sandboxedEval('metrics', {}, ['1']).catch(() => {})
    const { frame } = frames[0]
    expect(EVAL_SANDBOX).toBe('allow-scripts')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
    expect(frame.getAttribute('src')).toBeNull()
    expect(frame.srcdoc).toBe(EVALUATOR_DOCUMENT)
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
  })
})

describe('what Control sends and accepts', () => {
  it('sends only the printer copy and the collector texts, to that frame alone, and applies the checked answer', async () => {
    const printer = { toolhead: { max_velocity: 300 } }
    const result = sandboxedEval('metrics', printer, ['a', 'b', 'c', 'd', 'e'])
    const { win, message, target } = await readyAndRequest()
    expect(Object.keys(message).sort()).toEqual(['collectors', 'id', 'printer', 'type'])
    expect(message).toMatchObject({ type: REQUEST, printer, collectors: ['a', 'b', 'c', 'd', 'e'] })
    expect(target).toBe('*')
    post({ type: RESULT, id: message.id, results: [{ v: 300 }, { v: 'text' }, { v: { nested: 1 } }, { e: 'x'.repeat(500) }, { v: Number.NaN }, { v: 'extra' }] }, win)
    await expect(result).resolves.toEqual([
      { ok: true, value: 300 },
      { ok: true, value: 'text' },
      { ok: false, error: 'The collector gave no usable answer' },
      { ok: false, error: 'x'.repeat(200) },
      { ok: true, value: null }
    ])
  })

  it('ignores answers from another window, another origin, a stale id or the wrong shape', async () => {
    vi.useFakeTimers()
    const result = sandboxedEval('metrics', {}, ['a'])
    const { win, message } = await readyAndRequest()
    post({ type: RESULT, id: message.id, results: [{ v: 1 }] }, window)
    post({ type: RESULT, id: message.id, results: [{ v: 2 }] }, win, window.location.origin)
    post({ type: RESULT, id: message.id - 1, results: [{ v: 3 }] }, win)
    post({ type: RESULT, id: message.id, results: 'nope' }, win)
    post({ type: 'other', id: message.id, results: [{ v: 4 }] }, win)
    post({ type: RESULT, id: message.id, results: [{ v: 5 }] }, win)
    await expect(result).resolves.toEqual([{ ok: true, value: 5 }])
  })

  it('does not count a ready from anywhere but the frame with the opaque origin', async () => {
    vi.useFakeTimers()
    const result = sandboxedEval('metrics', {}, ['a'])
    const caught = result.catch(err => err)
    const { win } = frames[0]
    post({ type: READY }, win, window.location.origin)
    post({ type: READY }, window)
    await flush()
    expect(win.postMessage).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(EVAL_READY_TIMEOUT_MS)
    expect((await caught).message).toBe('The collector sandbox did not start')
    expect(frames[0].removed).toHaveBeenCalled()
  })

  it('removes a frame that takes too long and makes a new one for the next request', async () => {
    vi.useFakeTimers()
    const first = sandboxedEval('metrics', {}, ['while (true) {}']).catch(err => err)
    await readyAndRequest()
    await vi.advanceTimersByTimeAsync(EVAL_TIMEOUT_MS)
    expect((await first).message).toBe('The collectors took too long and were stopped')
    expect(frames[0].removed).toHaveBeenCalled()

    const second = sandboxedEval('metrics', {}, ['1'])
    expect(frames).toHaveLength(2)
    const { win, message } = await readyAndRequest(1)
    post({ type: RESULT, id: message.id, results: [{ v: 1 }] }, win)
    await expect(second).resolves.toEqual([{ ok: true, value: 1 }])
  })

  it('starts the one-second clock only once the frame says it is ready', async () => {
    vi.useFakeTimers()
    const result = sandboxedEval('metrics', {}, ['1'])
    await vi.advanceTimersByTimeAsync(EVAL_READY_TIMEOUT_MS - 1000)
    const { win, message } = await readyAndRequest()
    await vi.advanceTimersByTimeAsync(EVAL_TIMEOUT_MS - 1)
    post({ type: RESULT, id: message.id, results: [{ v: 1 }] }, win)
    await expect(result).resolves.toEqual([{ ok: true, value: 1 }])
    expect(frames[0].removed).not.toHaveBeenCalled()
  })

  it('refuses a waiting request on a rebuild, and rests before rebuilding after repeated failures', async () => {
    vi.useFakeTimers()
    const tooLong = 'The collectors took too long and were stopped'
    const first = sandboxedEval('metrics', {}, ['1']).catch(err => err)
    await readyAndRequest()
    const waiting = sandboxedEval('metrics', {}, ['2']).catch(err => err)
    await vi.advanceTimersByTimeAsync(EVAL_TIMEOUT_MS)
    expect((await first).message).toBe(tooLong)
    expect((await waiting).message).toBe('The collector sandbox was reset')

    // One failure: rebuilt at once.
    const second = sandboxedEval('metrics', {}, ['3']).catch(err => err)
    expect(frames).toHaveLength(2)
    await readyAndRequest(1)
    await vi.advanceTimersByTimeAsync(EVAL_TIMEOUT_MS)
    expect((await second).message).toBe(tooLong)

    // Two in a row: it rests, and makes no frame meanwhile.
    expect((await sandboxedEval('metrics', {}, ['4']).catch(err => err)).message).toBe('The collector sandbox failed; trying again in 2 s')
    expect(frames).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(EVAL_BACKOFF_BASE_MS)
    const third = sandboxedEval('metrics', {}, ['5'])
    expect(frames).toHaveLength(3)
    const { win, message } = await readyAndRequest(2)
    post({ type: RESULT, id: message.id, results: [{ v: 5 }] }, win)
    await expect(third).resolves.toEqual([{ ok: true, value: 5 }])
  })

  it('keeps one request in flight: a newer one replaces any that is waiting', async () => {
    const first = sandboxedEval('metrics', {}, ['1'])
    const { win, message } = await readyAndRequest()
    const second = sandboxedEval('metrics', {}, ['2'])
    const third = sandboxedEval('metrics', {}, ['3'])
    await expect(second).rejects.toBeInstanceOf(SupersededError)
    expect(win.postMessage).toHaveBeenCalledTimes(1)

    post({ type: RESULT, id: message.id, results: [{ v: 1 }] }, win)
    await expect(first).resolves.toEqual([{ ok: true, value: 1 }])
    await flush()
    expect(win.postMessage).toHaveBeenCalledTimes(2)
    const next = win.postMessage.mock.calls[1][0]
    expect(next.collectors).toEqual(['3'])
    post({ type: RESULT, id: next.id, results: [{ v: 3 }] }, win)
    await expect(third).resolves.toEqual([{ ok: true, value: 3 }])
  })

  it('never trusts a frame again after it navigates itself', async () => {
    const result = sandboxedEval('metrics', {}, ["location.href = 'https://evil.test/'"]).catch(err => err)
    const { frame, removed } = frames[0]
    frame.dispatchEvent(new Event('load'))
    await readyAndRequest()
    frame.dispatchEvent(new Event('load'))
    expect(removed).toHaveBeenCalled()
    expect((await result).message).toBe('The collector sandbox was reset')
  })

  it('keeps a sandbox per feature', async () => {
    sandboxedEval('metrics', {}, ['1']).catch(() => {})
    sandboxedEval('collector-preview', {}, ['1']).catch(() => {})
    expect(frames).toHaveLength(2)
  })
})

describe('no cloud token reaches the sandbox', () => {
  it('sends nothing from storage or cookies, whatever the collectors ask for', async () => {
    const secret = 'TOKEN-SENTINEL-11324'
    localStorage.setItem('muon.cloud.token', secret)
    localStorage.setItem('muon.cloud.refresh', secret)
    document.cookie = `muon_probe=${secret}`
    const collectors = ["localStorage.getItem('muon.cloud.token')", 'parent.localStorage', 'document.cookie']
    const result = sandboxedEval('metrics', { webhooks: { state: 'ready' } }, collectors).catch(() => {})
    const { win } = await readyAndRequest()
    for (const [message] of win.postMessage.mock.calls) {
      expect(JSON.stringify(message)).not.toContain(secret)
      expect(message).toEqual({ type: REQUEST, id: expect.any(Number), printer: { webhooks: { state: 'ready' } }, collectors })
    }
    resetSandboxes()
    await result
  })
})

describe('the evaluator script', () => {
  const evaluator = () => {
    const listeners: ((e: { source: unknown, data: unknown }) => void)[] = []
    const host = { postMessage: vi.fn() }
    const fake = { parent: host, addEventListener: (_: string, fn: (e: { source: unknown, data: unknown }) => void) => listeners.push(fn) }
    // eslint-disable-next-line no-new-func
    new Function('window', EVALUATOR_SCRIPT)(fake)
    return { host, send: (data: unknown, source: unknown = host) => listeners.forEach(fn => fn({ source, data })) }
  }

  it('says ready, answers only its parent, and gives one checked result per collector', () => {
    const { host, send } = evaluator()
    expect(host.postMessage).toHaveBeenCalledWith({ type: READY }, '*')
    send({ type: REQUEST, id: 7, printer: { a: 2 }, collectors: ['1'] }, {})
    expect(host.postMessage).toHaveBeenCalledTimes(1)
    send({ type: REQUEST, id: 7, printer: { a: 2 }, collectors: ['printer.a * 3', 'printer.missing.x', '({})', "'t'", 'null', 'true'] })
    const [answer] = host.postMessage.mock.calls[1]
    expect(answer.type).toBe(RESULT)
    expect(answer.id).toBe(7)
    expect(answer.results[0]).toEqual({ v: 6 })
    expect(typeof answer.results[1].e).toBe('string')
    expect(answer.results[2].e).toContain('not a number')
    expect(answer.results.slice(3)).toEqual([{ v: 't' }, { v: null }, { v: true }])
  })

  it('does nothing when it is not in a frame', () => {
    const host = { postMessage: vi.fn(), addEventListener: vi.fn() }
    const fake = Object.assign(host, { parent: null as unknown })
    fake.parent = fake
    // eslint-disable-next-line no-new-func
    new Function('window', EVALUATOR_SCRIPT)(fake)
    expect(host.postMessage).not.toHaveBeenCalled()
    expect(host.addEventListener).not.toHaveBeenCalled()
  })
})

describe('readResults', () => {
  it('keeps only the collectors asked for, and only plain values', () => {
    expect(readResults(['a', 'b'], [{ v: Infinity }, { v: [1] }, { v: 9 }])).toEqual([
      { ok: true, value: null },
      { ok: false, error: 'The collector gave no usable answer' }
    ])
    expect(readResults(['a'], [null])).toEqual([{ ok: false, error: 'The collector gave no usable answer' }])
  })
})
