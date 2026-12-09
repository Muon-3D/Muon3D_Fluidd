import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrinterSocket } from '@/services/managed-transport'
import { WebSocketClient } from '../socketClient'

const tokens = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { accessOneshotTokenGet: tokens.get } }))

class FakeSocket implements PrinterSocket {
  readyState = 0
  closedByClient = false
  private readonly listeners = new Map<string, Array<(event: any) => void>>()
  sent: any[] = []

  /** Answers every request, as an idle printer does, but never sends a notification by itself. */
  answers = false
  send (data: string) {
    const request = JSON.parse(data)
    this.sent.push(request)
    if (this.answers) queueMicrotask(() => this.emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { ok: true } }) }))
  }

  close () { this.closedByClient = true }
  addEventListener (type: string, listener: (event: any) => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]) }
  emit (type: string, event: any = {}) {
    if (type === 'open') this.readyState = 1
    this.listeners.get(type)?.forEach(listener => listener(event))
  }

  /** A bare result frame: all a quiet printer sends. */
  result () { this.emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id: 1, result: 'ok' }) }) }
}

let client: WebSocketClient
let store: any

beforeEach(() => {
  vi.useFakeTimers()
  tokens.get.mockResolvedValue({ data: { result: 'token' } })
  const state = { socket: { disconnecting: false, connecting: false, open: false, stalled: false }, files: { download: false } }
  store = {
    state,
    dispatch: vi.fn(async (name: string, payload?: any) => { if (name === 'socket/onSocketOpen') state.socket.open = payload }),
    commit: vi.fn((name: string, payload?: any) => {
      if (name === 'socket/setSocketStalled') state.socket.stalled = payload
      if (name === 'socket/setSocketOpen') state.socket.open = payload
    })
  }
  client = new WebSocketClient({ url: 'ws://printer/websocket', store, reconnectEnabled: true, reconnectInterval: 1000 } as never)
})

afterEach(() => {
  client.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function adopt (): FakeSocket {
  const socket = new FakeSocket()
  ;(client as any).bindConnection(socket, async () => new FakeSocket())
  socket.emit('open')
  return socket
}

const closes = () => store.dispatch.mock.calls.filter((c: any[]) => c[0] === 'socket/onSocketClose').length
const stalls = () => store.commit.mock.calls.filter((c: any[]) => c[0] === 'socket/setSocketStalled' && c[1] === true).length

describe('the silence watchdog (KAN-9451)', () => {
  it('a socket that only gets a frame now and then stays connected for 5 minutes, never stalled', async () => {
    const socket = adopt()
    for (let t = 0; t < 300_000; t += 8_000) {
      await vi.advanceTimersByTimeAsync(8_000)
      socket.result()
    }
    expect(socket.closedByClient).toBe(false)
    expect(closes()).toBe(0)
    expect(stalls()).toBe(0)
  })

  it('a frame that arrives right behind the dead timer on a busy thread is life, not silence', async () => {
    const socket = adopt()
    await vi.advanceTimersByTimeAsync(29_000)
    // The frame's own task has not run: the timer is next in line, but a later frame landed (clock moved by it).
    socket.result()
    await vi.advanceTimersByTimeAsync(29_000)
    expect(socket.closedByClient).toBe(false)
    expect(closes()).toBe(0)
  })

  it('a frame that cannot be parsed still counts as life', async () => {
    const socket = adopt()
    await vi.advanceTimersByTimeAsync(25_000)
    expect(() => socket.emit('message', { data: 'not json' })).toThrow()
    await vi.advanceTimersByTimeAsync(25_000)
    expect(closes()).toBe(0)
  })

  it('a reconnect leaves no timer from the old socket', async () => {
    const first = adopt()
    first.result()
    const second = new FakeSocket()
    client.adoptTransportSocket(second, async () => new FakeSocket())
    second.emit('open')
    second.result()
    // One ping clock and one dead clock, none of the first socket's.
    expect(vi.getTimerCount()).toBe(2)
    for (let t = 0; t < 120_000; t += 5_000) {
      await vi.advanceTimersByTimeAsync(5_000)
      second.result()
      first.result()
    }
    expect(first.closedByClient).toBe(false)
    expect(second.closedByClient).toBe(false)
    expect(closes()).toBe(0)
  })

  it('a socket that only answers requests, with no notifications at all, stays connected for 5 minutes', async () => {
    const socket = adopt()
    socket.answers = true
    await vi.advanceTimersByTimeAsync(300_000)
    expect(socket.sent.length).toBeGreaterThan(10)
    expect(socket.sent.every(r => r.method === 'server.info')).toBe(true)
    expect(socket.closedByClient).toBe(false)
    expect(closes()).toBe(0)
    expect(stalls()).toBe(0)
  })

  it('sends no probe while a download is running, or while a disconnect is under way', async () => {
    const socket = adopt()
    store.state.files.download = true
    await vi.advanceTimersByTimeAsync(25_000)
    expect(socket.sent).toHaveLength(0)
    expect(stalls()).toBe(0)
  })

  it('a socket that is truly silent is probed once, then marked stalled, then replaced once', async () => {
    const socket = adopt()
    socket.result()
    await vi.advanceTimersByTimeAsync(11_000)
    expect(socket.sent).toHaveLength(1)
    expect(stalls()).toBe(0)
    await vi.advanceTimersByTimeAsync(18_000)
    // Still one probe in flight, never a second.
    expect(socket.sent).toHaveLength(1)
    expect(socket.closedByClient).toBe(false)
    expect(stalls()).toBe(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(socket.closedByClient).toBe(true)
    expect(closes()).toBe(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(closes()).toBe(1)
  })
})

describe('a keepalive probe that is rejected', () => {
  it('ends the probe, so the next quiet interval can ask again', async () => {
    const socket = adopt()
    socket.result()
    const emit = vi.fn(() => Promise.reject(new Error('refused')))
    ;(client as any).emit = emit
    await vi.advanceTimersByTimeAsync(11_000)
    expect(emit).toHaveBeenCalledTimes(1)
    expect((client as any).probing).toBe(false)
  })
})

describe('a WebSocket the browser will not construct (KAN-9446)', () => {
  it('is a failed try with a backoff, never an open socket', async () => {
    vi.stubGlobal('WebSocket', class { constructor () { throw new Error('SecurityError') } })
    await client.connect('ws://printer/websocket')
    expect(store.dispatch).not.toHaveBeenCalledWith('socket/onSocketOpen', true)
    expect(store.state.socket.open).toBe(false)
    expect(client.retryPending).toBe(true)
  })
})
