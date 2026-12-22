import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEBOUNCE_MS,
  DEFAULT_MAX_LEN,
  KEYBOARD_SUBMIT_PATH,
  KEYBOARD_TEXT_PATH,
  callPrinter,
  clampText,
  createSender,
  failureKind,
  isHostedControl,
  isOpenFor,
  printerIdForEndpoint,
  keyboardFromState,
  readKeyboard,
  readPrinterKeyboard,
  readTarget,
  type PrinterFetch
} from '../index'

const K = 'abcdefghijklmnopqrstuv' // 22 chars
const P = 'a'.repeat(64)

const kb = (over: Record<string, unknown> = {}) => ({ k: K, kind: 'text', label: 'Name', title: 'Printer name', min_len: 1, max_len: 32, length: 0, ...over })

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('the QR link', () => {
  it('reads p and k', () => {
    expect(readTarget({ p: P, k: K })).toEqual({ p: P, k: K })
  })
  it.each([
    [{ p: P }],
    [{ k: K }],
    [{ p: P, k: 'short' }],
    [{ p: P, k: K + 'x' }],
    [{ p: P, k: 'abcdefghijklmnopqrst!!' }],
    [{ p: 'bad p', k: K }],
    [{}]
  ])('refuses %j', (q) => {
    expect(readTarget(q)).toBeNull()
  })
})

describe('the keyboard state', () => {
  it('reads only known fields, and never a value', () => {
    const k = readKeyboard({ ...kb({ kind: 'password' }), value: 'hunter2', text: 'hunter2' })
    expect(k).toEqual({ k: K, kind: 'password', label: 'Name', title: 'Printer name', minLen: 1, maxLen: 32, length: 0 })
    expect(JSON.stringify(k)).not.toContain('hunter2')
  })

  it('caps a keyboard with no max_len at 128', () => {
    expect(readKeyboard(kb({ max_len: undefined }))?.maxLen).toBe(DEFAULT_MAX_LEN)
    expect(readKeyboard(kb({ max_len: 0 }))?.maxLen).toBe(DEFAULT_MAX_LEN)
  })

  it('is closed when null, another shape, or another k', () => {
    expect(keyboardFromState({ keyboard: null })).toBeNull()
    expect(keyboardFromState({ result: { keyboard: null } })).toBeNull()
    expect(keyboardFromState({ keyboard: kb({ kind: 'pin' }) })).toBeNull()
    expect(keyboardFromState(null)).toBeNull()
    const open = keyboardFromState({ result: { keyboard: kb() } })
    expect(isOpenFor(open, K)).toBe(true)
    expect(isOpenFor(open, 'zzzzzzzzzzzzzzzzzzzzzz')).toBe(false)
    expect(isOpenFor(null, K)).toBe(false)
  })

  it('clamps to max_len in characters', () => {
    expect(clampText('abcdef', 4)).toBe('abcd')
    expect(clampText('abc', 4)).toBe('abc')
    expect(clampText('😀😀😀', 2)).toBe('😀😀')
  })
})

describe('error mapping', () => {
  it.each([
    ['keyboard_closed', 'closed'],
    ['forbidden', 'forbidden'],
    ['too_long', 'too_long'],
    ['invalid_text', 'invalid_text'],
    ['too_short', 'too_short'],
    ['busy', 'busy'],
    ['invalid_op', 'generic'],
    ['something_new', 'generic'],
    [undefined, 'generic']
  ])('%s is %s', (code, kind) => {
    expect(failureKind(code)).toBe(kind)
  })

  it('finds the code in a JSON-RPC error object', () => {
    expect(failureKind({ code: -32000, message: 'keyboard_closed' })).toBe('closed')
  })
})

describe('calling the printer', () => {
  it('posts the verb to its own path with the text in the body only', async () => {
    const fetchPrinter = vi.fn<Parameters<PrinterFetch>, ReturnType<PrinterFetch>>(async () => reply({ result: { ok: true, length: 3 } }))
    const result = await callPrinter(fetchPrinter, KEYBOARD_TEXT_PATH, { k: K, text: 'secret pw' })
    expect(result).toEqual({ ok: true })
    const [path, init] = fetchPrinter.mock.calls[0]
    expect(path).toBe('/server/muon/panel/keyboard_text')
    expect(path).not.toContain('secret')
    expect(JSON.parse(String(init?.body))).toEqual({ k: K, text: 'secret pw' })
  })

  it('maps a refusal in the result, in an error, and on a bad status', async () => {
    expect(await callPrinter(async () => reply({ result: { ok: false, error: 'too_long' } }), KEYBOARD_TEXT_PATH, { k: K, text: 'x' })).toEqual({ ok: false, kind: 'too_long' })
    expect(await callPrinter(async () => reply({ error: { code: 1, message: 'forbidden' } }, 403), KEYBOARD_TEXT_PATH, { k: K, text: 'x' })).toEqual({ ok: false, kind: 'forbidden' })
    expect(await callPrinter(async () => reply('nope', 403), KEYBOARD_TEXT_PATH, { k: K, text: 'x' })).toEqual({ ok: false, kind: 'forbidden' })
    expect(await callPrinter(async () => reply({}, 500), KEYBOARD_TEXT_PATH, { k: K, text: 'x' })).toEqual({ ok: false, kind: 'generic' })
    expect(await callPrinter(async () => reply({ result: { ok: false, error: 'invalid_op' } }), KEYBOARD_SUBMIT_PATH, { k: K })).toEqual({ ok: false, kind: 'generic' })
  })

  it('reports an unreachable printer without the text', async () => {
    const result = await callPrinter(async () => { throw new Error('net down for hunter2') }, KEYBOARD_TEXT_PATH, { k: K, text: 'hunter2' })
    expect(result).toEqual({ ok: false, kind: 'unreachable' })
    expect(JSON.stringify(result)).not.toContain('hunter2')
  })

  it('reads the keyboard state', async () => {
    expect(await readPrinterKeyboard(async () => reply({ result: { keyboard: kb() } }))).toMatchObject({ keyboard: { k: K } })
    expect(await readPrinterKeyboard(async () => reply({ result: { keyboard: null } }))).toEqual({ keyboard: null })
    expect(await readPrinterKeyboard(async () => reply({}, 404))).toBeNull()
    expect(await readPrinterKeyboard(async () => { throw new Error('x') })).toBeNull()
  })
})

describe('the sender', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  const setup = () => {
    const calls: Array<{ method: string, params: Record<string, unknown> }> = []
    const fetchPrinter: PrinterFetch = async (_path, init) => {
      calls.push({ method: _path, params: JSON.parse(String(init?.body)) })
      return reply({ result: { ok: true } })
    }
    const results: Array<[unknown, string]> = []
    const sender = createSender({ k: K, fetchPrinter, onResult: (r, w) => results.push([r, w]) })
    return { calls, results, sender }
  }

  it('debounces typing into one send of the whole text', async () => {
    const { calls, sender } = setup()
    sender.setText('a')
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 10)
    sender.setText('ab')
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 10)
    sender.setText('abc')
    expect(calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(calls).toEqual([{ method: KEYBOARD_TEXT_PATH, params: { k: K, text: 'abc' } }])
  })

  it('sends an emptied field too (replace, not append)', async () => {
    const { calls, sender } = setup()
    sender.setText('')
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(calls[0].params).toEqual({ k: K, text: '' })
  })

  it('submit flushes pending text first, then submits', async () => {
    const { calls, sender } = setup()
    sender.setText('pw')
    const done = sender.submit()
    await vi.advanceTimersByTimeAsync(0)
    await done
    expect(calls.map(c => c.method)).toEqual([KEYBOARD_TEXT_PATH, KEYBOARD_SUBMIT_PATH])
    expect(calls[1].params).toEqual({ k: K })
  })

  it('does not submit when the text was refused', async () => {
    const fetchPrinter: PrinterFetch = vi.fn(async () => reply({ result: { ok: false, error: 'keyboard_closed' } }))
    const sender = createSender({ k: K, fetchPrinter, onResult: () => {} })
    sender.setText('pw')
    expect(await sender.submit()).toEqual({ ok: false, kind: 'closed' })
    expect(fetchPrinter).toHaveBeenCalledTimes(1)
  })

  it('does not submit after a debounced edit was refused', async () => {
    const fetchPrinter = vi.fn(async () => reply({ result: { ok: false, error: 'busy' } }))
    const sender = createSender({ k: K, fetchPrinter, onResult: () => {} })
    sender.setText('Shop')
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    expect(await sender.submit()).toEqual({ ok: false, kind: 'busy' })
    expect(fetchPrinter).toHaveBeenCalledTimes(1)
  })

  it('drops queued edits and submit when the keyboard closes', async () => {
    const { sender, calls } = setup()
    sender.setText('Shop')
    const done = sender.submit()
    sender.cancel()
    expect(await done).toEqual({ ok: false, kind: 'closed' })
    expect(calls).toEqual([])
  })

  it('cancel drops pending text', async () => {
    const { calls, sender } = setup()
    sender.setText('secret')
    sender.cancel()
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 3)
    expect(calls).toHaveLength(0)
  })

  it('never logs the text, even when sending fails', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    const sender = createSender({ k: K, fetchPrinter: async () => { throw new Error('boom') }, onResult: () => {} })
    sender.setText('hunter2')
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS)
    await sender.submit()
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
      spy.mockRestore()
    }
  })
})

describe('which origin', () => {
  it.each([
    ['control.muon3d.com', true],
    ['muon3d.com', true],
    ['10.42.0.1', false],
    ['muon3d.local', false],
    ['localhost', false],
    ['evilmuon3d.com', false]
  ])('%s hosted: %s', (host, hosted) => {
    expect(isHostedControl(host)).toBe(hosted)
  })
})

describe('which of the accounts printers the QR names', () => {
  const list = [{ id: 'AAAA' + 'b'.repeat(60) }, { id: 'c'.repeat(64) }, { id: 'u-1', endpoint_id: 'D'.repeat(64) }]
  it('matches the endpoint id against the list, ignoring case', () => {
    expect(printerIdForEndpoint(list, 'c'.repeat(64))).toBe('c'.repeat(64))
    expect(printerIdForEndpoint(list, 'aaaa' + 'b'.repeat(60))).toBe('AAAA' + 'b'.repeat(60))
  })
  it('prefers an endpoint_id field when the list carries one', () => {
    expect(printerIdForEndpoint(list, 'd'.repeat(64))).toBe('u-1')
  })
  it('is null when no printer in the list has that endpoint', () => {
    expect(printerIdForEndpoint(list, 'e'.repeat(64))).toBeNull()
    expect(printerIdForEndpoint([], P)).toBeNull()
  })
})
