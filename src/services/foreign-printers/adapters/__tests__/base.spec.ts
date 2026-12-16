import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SocketAdapter, clampProgress, defaultAdapterDeps, emptyStatus, fetchJson, httpUrl, temp } from '../base'
import type { AdapterDeps, ForeignCapabilities } from '../../types'

const lanFetch = vi.hoisted(() => vi.fn(async () => new Response('{}')))

vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch }))

class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  static instances: FakeWebSocket[] = []

  readyState = 0
  onopen: ((event: any) => void) | null = null
  onmessage: ((event: any) => void) | null = null
  onerror: ((event: any) => void) | null = null
  onclose: ((event: any) => void) | null = null
  sent: string[] = []
  close = vi.fn(() => { this.readyState = 3 })

  constructor (readonly url: string, readonly protocols?: string | string[]) {
    FakeWebSocket.instances.push(this)
  }

  send (data: unknown) {
    this.sent.push(String(data))
  }

  open () {
    this.readyState = 1
    this.onopen?.({})
  }

  message (data: unknown) {
    this.onmessage?.({ data })
  }

  fail () {
    this.onerror?.({})
  }

  serverClose () {
    this.readyState = 3
    this.onclose?.({})
  }
}

const CAPABILITIES: ForeignCapabilities = {
  pauseResume: true,
  stop: true,
  camera: false,
  listFiles: false,
  printFromStorage: false,
  upload: false
}

class TestAdapter extends SocketAdapter {
  readonly kind = 'octoprint' as const
  readonly capabilities = CAPABILITIES
  messages: string[] = []
  disconnects = 0
  connectCalls = 0

  async connect (): Promise<void> {
    this.connectCalls++
    return this.openSocket('ws://192.168.1.5/socket')
  }

  protected onMessage (data: string) {
    this.messages.push(data)
    this.setStatus({ message: data })
  }

  protected override onDisconnect () {
    this.disconnects++
  }

  protected sendRaw (data: string) {
    this.send(data)
  }

  pause (): Promise<void> { return Promise.resolve() }
  resume (): Promise<void> { return Promise.resolve() }
  stop (): Promise<void> { return Promise.resolve() }
}

const makeDeps = (fetchMock: any = vi.fn(async () => new Response('{}'))): AdapterDeps => ({
  fetch: fetchMock,
  WebSocket: FakeWebSocket as unknown as typeof WebSocket
})

const fakeResponse = (body: unknown, init: { ok?: boolean, status?: number } = {}) => ({
  ok: init.ok ?? true,
  status: init.status ?? 200,
  json: vi.fn(async () => body)
})

beforeEach(() => {
  FakeWebSocket.instances.length = 0
  lanFetch.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('emptyStatus and httpUrl', () => {
  it('starts connecting with no file, progress, temps or camera', () => {
    expect(emptyStatus()).toEqual({
      state: 'connecting',
      message: null,
      file: null,
      progress: null,
      timeLeft: null,
      temps: [],
      cameraUrl: null
    })
  })

  it('returns a fresh object and temps array each call', () => {
    const first = emptyStatus()
    first.temps.push({ id: 'nozzle', actual: 1, target: null })
    first.message = 'changed'
    expect(emptyStatus().temps).toEqual([])
    expect(emptyStatus().message).toBeNull()
    expect(emptyStatus()).not.toBe(first)
  })

  it('builds http URLs from host and path verbatim', () => {
    expect(httpUrl('192.168.1.5:8080', '/api/job')).toBe('http://192.168.1.5:8080/api/job')
    expect(httpUrl('printer.local', '/')).toBe('http://printer.local/')
  })
})

describe('defaultAdapterDeps', () => {
  it('uses the LAN fetch and the global WebSocket by default', () => {
    const deps = defaultAdapterDeps()
    expect(deps.fetch).toBe(lanFetch)
    expect(deps.WebSocket).toBe(globalThis.WebSocket)
  })
})

describe('temp', () => {
  it('keeps a numeric actual and target', () => {
    expect(temp('nozzle', 209.5, 210)).toEqual({ id: 'nozzle', actual: 209.5, target: 210 })
    expect(temp('bed', 0, 0)).toEqual({ id: 'bed', actual: 0, target: 0 })
  })

  it('drops the reading when actual is not a number', () => {
    for (const actual of ['210', null, undefined, true, {}, []]) {
      expect(temp('nozzle', actual, 210)).toBeNull()
    }
  })

  it('keeps the reading with a null target when target is not a number', () => {
    for (const target of ['210', null, undefined, false, {}]) {
      expect(temp('chamber', 40, target)).toEqual({ id: 'chamber', actual: 40, target: null })
    }
  })
})

describe('clampProgress', () => {
  it('passes through ratios in range', () => {
    expect(clampProgress(0)).toBe(0)
    expect(clampProgress(0.42)).toBe(0.42)
    expect(clampProgress(1)).toBe(1)
  })

  it('clamps ratios outside 0..1', () => {
    expect(clampProgress(-0.5)).toBe(0)
    expect(clampProgress(1.5)).toBe(1)
  })

  it('divides percents by 100 and clamps them', () => {
    expect(clampProgress(42.5, true)).toBe(0.425)
    expect(clampProgress(100, true)).toBe(1)
    expect(clampProgress(140, true)).toBe(1)
    expect(clampProgress(-10, true)).toBe(0)
  })

  it('returns null for non-numbers and non-finite numbers', () => {
    for (const value of ['50', null, undefined, true, {}, [], Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(clampProgress(value)).toBeNull()
      expect(clampProgress(value, true)).toBeNull()
    }
  })
})

describe('fetchJson', () => {
  it('returns parsed JSON and forwards method, body, headers, cache and a signal', async () => {
    const response = fakeResponse({ ok: true })
    const fetchMock = vi.fn(async () => response)
    const result = await fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/api/job', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"x":1}'
    })
    expect(result).toEqual({ ok: true })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://192.168.1.5/api/job')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"x":1}')
    expect(init.cache).toBe('no-store')
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json')
    expect(new Headers(init.headers).get('X-Api-Key')).toBeNull()
  })

  it('adds X-Api-Key only when an api key is given, without dropping other headers', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({}))
    await fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/api/job', { headers: { Accept: 'application/json' } }, 'secret-key')
    const headers = new Headers(fetchMock.mock.calls[0][1].headers)
    expect(headers.get('X-Api-Key')).toBe('secret-key')
    expect(headers.get('Accept')).toBe('application/json')
  })

  it('defaults to a GET with no body when init is omitted', async () => {
    const fetchMock = vi.fn(async () => fakeResponse([]))
    await fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/api/files')
    const init = fetchMock.mock.calls[0][1]
    expect(init.method).toBeUndefined()
    expect(init.body).toBeUndefined()
  })

  it('throws HTTP <status> for a non-ok response without parsing the body', async () => {
    const response = fakeResponse({ ignored: true }, { ok: false, status: 403 })
    const fetchMock = vi.fn(async () => response)
    await expect(fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/api/job')).rejects.toThrow('HTTP 403')
    expect(response.json).not.toHaveBeenCalled()
  })

  it('returns null for 204 and does not parse the body', async () => {
    const response = fakeResponse(null, { status: 204 })
    const fetchMock = vi.fn(async () => response)
    await expect(fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/api/job')).resolves.toBeNull()
    expect(response.json).not.toHaveBeenCalled()
  })

  it('propagates a fetch rejection', async () => {
    const fetchMock = vi.fn(async () => { throw new Error('network down') })
    await expect(fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/api/job')).rejects.toThrow('network down')
  })

  it('propagates a JSON parse failure', async () => {
    const response = { ok: true, status: 200, json: vi.fn(async () => { throw new Error('unexpected token') }) }
    const fetchMock = vi.fn(async () => response)
    await expect(fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/api/job')).rejects.toThrow('unexpected token')
  })

  it('aborts the request when the timeout elapses', async () => {
    vi.useFakeTimers()
    let seenSignal: AbortSignal | undefined
    const fetchMock = vi.fn((_url: string, init: any) => new Promise((_resolve, reject) => {
      seenSignal = init.signal
      init.signal.addEventListener('abort', () => reject(new Error('AbortError')))
    }))
    const promise = fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/slow', {}, undefined, 1000)
    const assertion = expect(promise).rejects.toThrow('AbortError')
    expect(seenSignal?.aborted).toBe(false)
    vi.advanceTimersByTime(999)
    expect(seenSignal?.aborted).toBe(false)
    vi.advanceTimersByTime(1)
    await assertion
    expect(seenSignal?.aborted).toBe(true)
  })

  it('clears the timeout after a fast answer so the signal is never aborted', async () => {
    vi.useFakeTimers()
    let seenSignal: AbortSignal | undefined
    const fetchMock = vi.fn(async (_url: string, init: any) => {
      seenSignal = init.signal
      return fakeResponse({ done: true })
    })
    await expect(fetchJson(makeDeps(fetchMock), 'http://192.168.1.5/fast', {}, undefined, 1000)).resolves.toEqual({ done: true })
    vi.advanceTimersByTime(5000)
    expect(seenSignal?.aborted).toBe(false)
  })
})

describe('SocketAdapter', () => {
  it('starts in the empty connecting status and immediately reports it to a new listener', () => {
    const adapter = new TestAdapter(makeDeps())
    const seen: any[] = []
    adapter.onStatus(status => seen.push(status))
    expect(adapter.status).toEqual(emptyStatus())
    expect(seen).toEqual([emptyStatus()])
  })

  it('notifies listeners of patches and stops after unsubscribe', async () => {
    const adapter = new TestAdapter(makeDeps())
    const seen: any[] = []
    const unsubscribe = adapter.onStatus(status => seen.push({ ...status }))
    const promise = adapter.connect()
    FakeWebSocket.instances[0].open()
    await promise
    unsubscribe()
    FakeWebSocket.instances[0].message('hello')
    expect(seen.map(status => status.state)).toEqual(['connecting', 'connecting', 'idle'])
    expect(adapter.status.message).toBe('hello')
  })

  it('opens the socket at the given URL, resolves on open and goes idle', async () => {
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    expect(socket.url).toBe('ws://192.168.1.5/socket')
    expect(socket.protocols).toBeUndefined()
    expect(adapter.status.state).toBe('connecting')
    socket.open()
    await expect(promise).resolves.toBeUndefined()
    expect(adapter.status.state).toBe('idle')
    adapter.close()
  })

  it('passes subprotocols to the WebSocket constructor when given', async () => {
    class ProtocolAdapter extends TestAdapter {
      async connect (): Promise<void> {
        return this.openSocket('ws://192.168.1.5/socket', ['proto-a', 'proto-b'])
      }
    }
    const adapter = new ProtocolAdapter(makeDeps())
    const promise = adapter.connect()
    expect(FakeWebSocket.instances[0].protocols).toEqual(['proto-a', 'proto-b'])
    FakeWebSocket.instances[0].open()
    await promise
    adapter.close()
  })

  it('routes message data through onMessage as a string', async () => {
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    socket.open()
    await promise
    socket.message('plain text')
    socket.message(42)
    socket.message({ toString: () => 'object text' })
    expect(adapter.messages).toEqual(['plain text', '42', 'object text'])
    adapter.close()
  })

  it('rejects when the socket errors before opening', async () => {
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    const assertion = expect(promise).rejects.toThrow('WebSocket connection failed')
    FakeWebSocket.instances[0].fail()
    await assertion
    expect(adapter.status.state).toBe('offline')
    adapter.close()
  })

  it('rejects when the socket closes before opening', async () => {
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    const assertion = expect(promise).rejects.toThrow('WebSocket closed before connecting')
    FakeWebSocket.instances[0].serverClose()
    await assertion
    expect(adapter.status.state).toBe('offline')
    adapter.close()
  })

  it('reports an opened socket that is no longer OPEN as offline from the default onOpen', async () => {
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    socket.readyState = 3
    socket.onopen?.({})
    await expect(promise).resolves.toBeUndefined()
    expect(adapter.status.state).toBe('offline')
    adapter.close()
  })

  it('goes offline, calls onDisconnect and schedules a single retry when an opened socket drops', async () => {
    vi.useFakeTimers()
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    socket.open()
    await promise
    socket.fail()
    socket.serverClose()
    expect(adapter.status.state).toBe('offline')
    expect(adapter.disconnects).toBeGreaterThan(0)
    vi.advanceTimersByTime(2000)
    expect(FakeWebSocket.instances).toHaveLength(2)
    adapter.close()
  })

  it('ignores a disconnect from a socket that is no longer current', async () => {
    vi.useFakeTimers()
    const adapter = new TestAdapter(makeDeps())
    const first = adapter.connect()
    const firstSocket = FakeWebSocket.instances[0]
    firstSocket.open()
    await first
    adapter.close()
    vi.useRealTimers()
    const second = new TestAdapter(makeDeps())
    const secondPromise = second.connect()
    const secondSocket = FakeWebSocket.instances[1]
    secondSocket.open()
    await secondPromise
    firstSocket.fail()
    expect(second.status.state).toBe('idle')
    expect(second.disconnects).toBe(0)
    second.close()
  })

  it('sends only while the socket is OPEN', async () => {
    const adapter = new TestAdapter(makeDeps())
    expect(() => adapter.sendRaw('before')).toThrow('Printer is offline')
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    expect(() => adapter.sendRaw('connecting')).toThrow('Printer is offline')
    socket.open()
    await promise
    adapter.sendRaw('hello')
    expect(socket.sent).toEqual(['hello'])
    socket.readyState = 2
    expect(() => adapter.sendRaw('closing')).toThrow('Printer is offline')
    adapter.close()
  })

  it('retries after a drop, backing off from 2s, and stops retrying once closed', async () => {
    vi.useFakeTimers()
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    FakeWebSocket.instances[0].open()
    await promise
    FakeWebSocket.instances[0].serverClose()
    expect(FakeWebSocket.instances).toHaveLength(1)
    vi.advanceTimersByTime(1999)
    expect(FakeWebSocket.instances).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(FakeWebSocket.instances).toHaveLength(2)
    // The retry socket fails before opening: the next wait is doubled.
    FakeWebSocket.instances[1].fail()
    vi.advanceTimersByTime(3999)
    expect(FakeWebSocket.instances).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(FakeWebSocket.instances).toHaveLength(3)
    adapter.close()
    vi.advanceTimersByTime(60000)
    expect(FakeWebSocket.instances).toHaveLength(3)
  })

  it('close closes an open socket, clears a pending retry and ignores later disconnects', async () => {
    vi.useFakeTimers()
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    socket.open()
    await promise
    adapter.close()
    expect(socket.close).toHaveBeenCalledTimes(1)
    socket.serverClose()
    vi.advanceTimersByTime(60000)
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(adapter.disconnects).toBe(0)
    expect(adapter.status.state).toBe('idle')
  })

  it('close does not close a socket that is already closing or closed', async () => {
    const adapter = new TestAdapter(makeDeps())
    const promise = adapter.connect()
    const socket = FakeWebSocket.instances[0]
    socket.open()
    await promise
    socket.readyState = 2
    adapter.close()
    expect(socket.close).not.toHaveBeenCalled()
  })

  it('close before any connect is harmless', () => {
    const adapter = new TestAdapter(makeDeps())
    expect(() => adapter.close()).not.toThrow()
    expect(() => adapter.close()).not.toThrow()
  })
})
