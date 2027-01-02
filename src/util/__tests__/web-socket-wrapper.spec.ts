import { afterEach, describe, expect, it, vi } from 'vitest'
import webSocketWrapper from '../web-socket-wrapper'

vi.mock('consola', () => ({
  consola: { debug: vi.fn() }
}))

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  static nextError: Error | null = null

  onopen: ((event: unknown) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: ((event: unknown) => void) | null = null
  readonly close = vi.fn()

  constructor (readonly url: string) {
    if (FakeWebSocket.nextError) {
      const error = FakeWebSocket.nextError
      FakeWebSocket.nextError = null
      throw error
    }
    FakeWebSocket.instances.push(this)
  }
}

function installFakeWebSocket (): void {
  FakeWebSocket.instances = []
  FakeWebSocket.nextError = null
  vi.stubGlobal('WebSocket', FakeWebSocket)
}

function lastSocket (): FakeWebSocket {
  const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
  if (!socket) throw new Error('no socket was created')
  return socket
}

describe('webSocketWrapper', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves null when the socket opens, and closes the probe socket', async () => {
    installFakeWebSocket()

    const opened = webSocketWrapper('ws://printer.local/websocket')
    const socket = lastSocket()
    socket.onopen?.({ type: 'open' })

    await expect(opened).resolves.toBeNull()
    expect(socket.close).toHaveBeenCalledTimes(1)
  })

  it('passes the url to the WebSocket constructor', async () => {
    installFakeWebSocket()

    const opened = webSocketWrapper('wss://printer.local:7125/websocket?token=abc')
    expect(lastSocket().url).toBe('wss://printer.local:7125/websocket?token=abc')

    lastSocket().onopen?.({})
    await expect(opened).resolves.toBeNull()
  })

  it('rejects with the error event when the socket errors, and closes it', async () => {
    installFakeWebSocket()

    const opened = webSocketWrapper('ws://printer.local/websocket')
    const socket = lastSocket()
    const event = { type: 'error' }
    socket.onerror?.(event)

    await expect(opened).rejects.toBe(event)
    expect(socket.close).toHaveBeenCalledTimes(1)
  })

  it('rejects when abort fires before the socket opens, closing it', async () => {
    installFakeWebSocket()
    const controller = new AbortController()

    const opened = webSocketWrapper('ws://printer.local/websocket', controller.signal)
    const socket = lastSocket()
    controller.abort()

    await expect(opened).rejects.toThrow('AbortError')
    expect(socket.close).toHaveBeenCalledTimes(1)
  })

  it('does not let an abort after opening settle it again or close it twice', async () => {
    installFakeWebSocket()
    const controller = new AbortController()

    const opened = webSocketWrapper('ws://printer.local/websocket', controller.signal)
    const socket = lastSocket()
    socket.onopen?.({})
    await expect(opened).resolves.toBeNull()

    controller.abort()
    expect(socket.close).toHaveBeenCalledTimes(1)
  })

  it('does not let an abort after an error settle it again', async () => {
    installFakeWebSocket()
    const controller = new AbortController()

    const opened = webSocketWrapper('ws://printer.local/websocket', controller.signal)
    const socket = lastSocket()
    const event = { type: 'error' }
    socket.onerror?.(event)
    await expect(opened).rejects.toBe(event)

    controller.abort()
    expect(socket.close).toHaveBeenCalledTimes(1)
  })

  it('rejects if constructing the WebSocket itself throws', async () => {
    installFakeWebSocket()
    const failure = new Error('invalid url')
    FakeWebSocket.nextError = failure

    await expect(webSocketWrapper('not a url')).rejects.toBe(failure)
  })
})
