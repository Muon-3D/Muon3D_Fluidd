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
  PORT,
  READY,
  REQUEST,
  RESULT,
  SupersededError,
  dropSandbox,
  readResults,
  resetSandboxes
} from '../sandboxedEval'

// KAN-11324: collector expressions run in an opaque-origin sandbox, never on Control's origin. jsdom enforces no
// sandbox, so here the frame's window and the MessageChannel are stand-ins, and these tests pin Control's side: the
// frame it makes, what it sends, and what it accepts. e2e/control/diagnostics-collectors.spec.ts runs hostile
// collectors in a real browser.

class FakePort {
  postMessage = vi.fn()
  close = vi.fn()
  onmessage: ((e: { data: unknown }) => void) | null = null
}

let channels: FakeChannel[] = []

class FakeChannel {
  port1 = new FakePort()
  port2 = new FakePort()
  constructor () {
    channels.push(this)
  }
}

interface Captured { frame: HTMLIFrameElement, win: { postMessage: Mock }, removed: Mock }

let frames: Captured[] = []

beforeEach(() => {
  frames = []
  channels = []
  vi.stubGlobal('MessageChannel', FakeChannel)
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
  vi.unstubAllGlobals()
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

/** Makes frame `n` ready, and gives its channel and the last request sent over it. */
const readyAndRequest = async (n = frames.length - 1) => {
  const { win } = frames[n]
  post({ type: READY }, win)
  await flush()
  const channel = channels.at(-1) as FakeChannel
  return { win, channel, message: channel.port1.postMessage.mock.calls.at(-1)?.[0] }
}

const answer = (channel: FakeChannel, data: unknown) => channel.port1.onmessage?.({ data })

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

  it('is an opaque-origin, script-only sandbox: never allow-same-origin', () => {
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

describe('the handshake', () => {
  it('hands one end of a channel to that frame alone, after its ready, and sends the rest over the channel', async () => {
    const printer = { toolhead: { max_velocity: 300 } }
    sandboxedEval('metrics', printer, ['a']).catch(() => {})
    const { win, channel, message } = await readyAndRequest()
    expect(win.postMessage).toHaveBeenCalledTimes(1)
    expect(win.postMessage).toHaveBeenCalledWith({ type: PORT }, '*', [channel.port2])
    expect(message).toEqual({ type: REQUEST, id: expect.any(Number), printer, collectors: ['a'] })
  })

  it('does not count a ready from another window or another origin', async () => {
    vi.useFakeTimers()
    const caught = sandboxedEval('metrics', {}, ['a']).catch(err => err)
    const { win } = frames[0]
    post({ type: READY }, win, window.location.origin)
    post({ type: READY }, window)
    post({ type: 'other' }, win)
    await flush()
    expect(win.postMessage).not.toHaveBeenCalled()
    expect(channels).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(EVAL_READY_TIMEOUT_MS)
    expect((await caught).message).toBe('The collector sandbox did not start')
    expect(frames[0].removed).toHaveBeenCalled()
  })

  it('never trusts a frame again after a second ready (a new document in it)', async () => {
    const caught = sandboxedEval('metrics', {}, ['1']).catch(err => err)
    const { win, channel } = await readyAndRequest()
    post({ type: READY }, win)
    expect(frames[0].removed).toHaveBeenCalled()
    expect(channel.port1.close).toHaveBeenCalled()
    expect((await caught).message).toBe('The collector sandbox was reset')
    expect(win.postMessage).toHaveBeenCalledTimes(1)
  })

  it('never trusts a frame again after a second load (it navigated)', async () => {
    const caught = sandboxedEval('metrics', {}, ["location.href = 'https://evil.test/'"]).catch(err => err)
    const { frame, removed } = frames[0]
    frame.dispatchEvent(new Event('load'))
    const { channel } = await readyAndRequest()
    frame.dispatchEvent(new Event('load'))
    expect(removed).toHaveBeenCalled()
    expect(channel.port1.close).toHaveBeenCalled()
    expect((await caught).message).toBe('The collector sandbox was reset')

    // The next request goes to a new frame and a new channel, never to the old ones.
    sandboxedEval('metrics', {}, ['2']).catch(() => {})
    expect(frames).toHaveLength(2)
    await readyAndRequest(1)
    expect(channels).toHaveLength(2)
    expect(channel.port1.postMessage).toHaveBeenCalledTimes(1)
  })
})

describe('what Control accepts', () => {
  it('applies only the checked answer for the request in flight', async () => {
    const result = sandboxedEval('metrics', {}, ['a', 'b', 'c', 'd', 'e', 'f'])
    const { channel, message } = await readyAndRequest()
    answer(channel, { type: RESULT, id: message.id - 1, results: [{ v: 0 }] })
    answer(channel, { type: RESULT, id: message.id, results: 'nope' })
    answer(channel, { type: 'other', id: message.id, results: [{ v: 0 }] })
    answer(channel, {
      type: RESULT,
      id: message.id,
      results: [{ v: 300 }, { v: 'y'.repeat(5000) }, { v: { nested: 1 } }, { e: 'x'.repeat(500) }, { v: Number.NaN }, { v: false }, { v: 'extra' }]
    })
    await expect(result).resolves.toEqual([
      { ok: true, value: 300 },
      { ok: true, value: 'y'.repeat(1000) },
      { ok: false, error: 'The collector gave no usable answer' },
      { ok: false, error: 'x'.repeat(200) },
      { ok: true, value: null },
      { ok: true, value: false }
    ])
  })
})

describe('pacing', () => {
  it('starts the one-second clock only once the frame says it is ready', async () => {
    vi.useFakeTimers()
    const result = sandboxedEval('metrics', {}, ['1'])
    await vi.advanceTimersByTimeAsync(EVAL_READY_TIMEOUT_MS - 1000)
    const { channel, message } = await readyAndRequest()
    await vi.advanceTimersByTimeAsync(EVAL_TIMEOUT_MS - 1)
    answer(channel, { type: RESULT, id: message.id, results: [{ v: 1 }] })
    await expect(result).resolves.toEqual([{ ok: true, value: 1 }])
    expect(frames[0].removed).not.toHaveBeenCalled()
  })

  it('removes a frame that takes too long, refuses a waiting request, and rests after repeated failures', async () => {
    vi.useFakeTimers()
    const tooLong = 'The collectors took too long and were stopped'
    const first = sandboxedEval('metrics', {}, ['while (true) {}']).catch(err => err)
    await readyAndRequest()
    const waiting = sandboxedEval('metrics', {}, ['2']).catch(err => err)
    await vi.advanceTimersByTimeAsync(EVAL_TIMEOUT_MS)
    expect((await first).message).toBe(tooLong)
    expect((await waiting).message).toBe('The collector sandbox was reset')
    expect(frames[0].removed).toHaveBeenCalled()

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
    const { channel, message } = await readyAndRequest(2)
    answer(channel, { type: RESULT, id: message.id, results: [{ v: 5 }] })
    await expect(third).resolves.toEqual([{ ok: true, value: 5 }])
  })

  it('keeps one request in flight: a newer one replaces any that is waiting', async () => {
    const first = sandboxedEval('metrics', {}, ['1'])
    const { channel, message } = await readyAndRequest()
    const second = sandboxedEval('metrics', {}, ['2'])
    const third = sandboxedEval('metrics', {}, ['3'])
    await expect(second).rejects.toBeInstanceOf(SupersededError)
    expect(channel.port1.postMessage).toHaveBeenCalledTimes(1)

    answer(channel, { type: RESULT, id: message.id, results: [{ v: 1 }] })
    await expect(first).resolves.toEqual([{ ok: true, value: 1 }])
    await flush()
    expect(channel.port1.postMessage).toHaveBeenCalledTimes(2)
    const next = channel.port1.postMessage.mock.calls[1][0]
    expect(next.collectors).toEqual(['3'])
    answer(channel, { type: RESULT, id: next.id, results: [{ v: 3 }] })
    await expect(third).resolves.toEqual([{ ok: true, value: 3 }])
  })

  it('keeps a sandbox per feature, and drops one on request', async () => {
    sandboxedEval('metrics', {}, ['1']).catch(() => {})
    const preview = sandboxedEval('collector-preview', {}, ['1']).catch(err => err)
    expect(frames).toHaveLength(2)
    dropSandbox('collector-preview')
    expect(frames[1].removed).toHaveBeenCalled()
    expect(frames[0].removed).not.toHaveBeenCalled()
    expect((await preview).message).toBe('The collector sandbox was reset')
  })
})

describe('no cloud token reaches the sandbox', () => {
  it('sends nothing from storage or cookies, by either route, whatever the collectors ask for', async () => {
    const secret = 'TOKEN-SENTINEL-11324'
    localStorage.setItem('muon.cloud.token', secret)
    localStorage.setItem('muon.cloud.refresh', secret)
    document.cookie = `muon_probe=${secret}`
    const collectors = ["localStorage.getItem('muon.cloud.token')", 'parent.localStorage', 'document.cookie']
    const result = sandboxedEval('metrics', { webhooks: { state: 'ready' } }, collectors).catch(() => {})
    const { win, channel } = await readyAndRequest()
    expect(win.postMessage.mock.calls.map(([message]) => message)).toEqual([{ type: PORT }])
    expect(channel.port1.postMessage.mock.calls.map(([message]) => message)).toEqual([
      { type: REQUEST, id: expect.any(Number), printer: { webhooks: { state: 'ready' } }, collectors }
    ])
    expect(JSON.stringify([win.postMessage.mock.calls, channel.port1.postMessage.mock.calls])).not.toContain(secret)
    resetSandboxes()
    await result
  })
})

describe('the evaluator script', () => {
  type Listener = (e: { source: unknown, data: unknown, ports?: unknown[] }) => void

  const evaluator = () => {
    let listeners: Listener[] = []
    const host = { postMessage: vi.fn() }
    const fake = {
      parent: host,
      addEventListener: (_: string, fn: Listener) => listeners.push(fn),
      removeEventListener: (_: string, fn: Listener) => { listeners = listeners.filter(l => l !== fn) }
    }
    // eslint-disable-next-line no-new-func
    new Function('window', EVALUATOR_SCRIPT)(fake)
    return { host, send: (data: unknown, source: unknown = host, ports?: unknown[]) => [...listeners].forEach(fn => fn({ source, data, ports })) }
  }

  it('says ready, takes a channel only from its parent, and answers only over it', () => {
    const { host, send } = evaluator()
    expect(host.postMessage).toHaveBeenCalledWith({ type: READY }, '*')
    const stray = new FakePort()
    send({ type: PORT }, {}, [stray])
    send({ type: REQUEST, id: 1, printer: {}, collectors: ['1'] })
    const port = new FakePort()
    send({ type: PORT }, host, [port])
    // A second channel is not taken: the first one is the only one.
    const late = new FakePort()
    send({ type: PORT }, host, [late])
    expect(stray.onmessage).toBeNull()
    expect(late.onmessage).toBeNull()
    expect(host.postMessage).toHaveBeenCalledTimes(1)

    port.onmessage?.({ data: { type: REQUEST, id: 7, printer: { a: 2 }, collectors: ['printer.a * 3', 'printer.missing.x', '({})', "'t'", 'null', 'true'] } })
    const [reply] = port.postMessage.mock.calls[0]
    expect(reply.type).toBe(RESULT)
    expect(reply.id).toBe(7)
    expect(reply.results[0]).toEqual({ v: 6 })
    expect(typeof reply.results[1].e).toBe('string')
    expect(reply.results[2].e).toContain('not a number')
    expect(reply.results.slice(3)).toEqual([{ v: 't' }, { v: null }, { v: true }])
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
