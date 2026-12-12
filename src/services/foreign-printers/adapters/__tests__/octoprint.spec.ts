import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OctoPrintAdapter, { OCTOPRINT_CAPABILITIES } from '../octoprint'
import type { ForeignCredentials, ForeignPrinterRecord } from '../../types'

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
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) })
  }
}

const adapters: OctoPrintAdapter[] = []

const record = (host = '192.168.1.50'): ForeignPrinterRecord => ({
  id: 'octo-1',
  kind: 'octoprint',
  name: 'Octo printer',
  host,
  via: 'direct',
  formFactor: 'bed-slinger',
  credentialsRef: null,
  addedAt: 1
})

const fakeResponse = (body: unknown, init: { ok?: boolean, status?: number } = {}) => ({
  ok: init.ok ?? true,
  status: init.status ?? 200,
  json: vi.fn(async () => body)
})

const makeAdapter = (fetchMock: any, credentials: ForeignCredentials | null = { apiKey: 'api-key-1' }, host?: string) => {
  const adapter = new OctoPrintAdapter(record(host), credentials, {
    fetch: fetchMock,
    WebSocket: FakeWebSocket as unknown as typeof WebSocket
  })
  adapters.push(adapter)
  return adapter
}

async function flushMicrotasks (times = 50) {
  for (let i = 0; i < times; i++) await Promise.resolve()
}

async function connectViaSocket (adapter: OctoPrintAdapter) {
  const promise = adapter.connect()
  for (let i = 0; i < 100 && FakeWebSocket.instances.length === 0; i++) await Promise.resolve()
  const socket = FakeWebSocket.instances.at(-1)
  if (!socket) throw new Error('adapter never opened a socket')
  socket.open()
  await promise
  return socket
}

const happyFetch = () => vi.fn(async (url: string) => {
  if (url.endsWith('/api/login')) return fakeResponse({ name: 'local', session: 'session-1' })
  if (url.endsWith('/api/settings')) return fakeResponse({ webcam: { streamUrl: '/webcam/?action=stream' } })
  return fakeResponse({})
})

const callsTo = (fetchMock: any, suffix: string) => fetchMock.mock.calls.filter(([url]: any[]) => String(url).endsWith(suffix))

beforeEach(() => {
  FakeWebSocket.instances.length = 0
  adapters.length = 0
})

afterEach(() => {
  for (const adapter of adapters.splice(0)) adapter.close()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('OctoPrintAdapter identity', () => {
  it('reports the octoprint kind and its exact capabilities', () => {
    const adapter = makeAdapter(happyFetch())
    expect(adapter.kind).toBe('octoprint')
    expect(adapter.capabilities).toBe(OCTOPRINT_CAPABILITIES)
    expect(OCTOPRINT_CAPABILITIES).toEqual({
      pauseResume: true,
      stop: true,
      camera: true,
      listFiles: true,
      printFromStorage: true,
      upload: true
    })
    expect(adapter.status).toMatchObject({ state: 'connecting', file: null, temps: [] })
  })
})

describe('OctoPrintAdapter socket connect', () => {
  it('logs in passively with the API key, then opens the sockjs socket and authenticates', async () => {
    const fetchMock = happyFetch()
    const adapter = makeAdapter(fetchMock)
    const socket = await connectViaSocket(adapter)
    expect(socket.url).toBe('ws://192.168.1.50/sockjs/websocket')
    const login = callsTo(fetchMock, '/api/login')
    expect(login).toHaveLength(1)
    const [, init] = login[0]
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ passive: true })
    const headers = new Headers(init.headers)
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('X-Api-Key')).toBe('api-key-1')
    expect(socket.sent).toEqual([
      JSON.stringify({ auth: 'local:session-1' }),
      JSON.stringify({ throttle: 2 })
    ])
  })

  it('sends no X-Api-Key header when there are no credentials', async () => {
    const fetchMock = happyFetch()
    const adapter = makeAdapter(fetchMock, null)
    await connectViaSocket(adapter)
    for (const suffix of ['/api/login', '/api/settings']) {
      const headers = new Headers(callsTo(fetchMock, suffix)[0][1].headers)
      expect(headers.get('X-Api-Key')).toBeNull()
    }
  })

  it('preserves a host port in the login URL and the socket URL', async () => {
    const adapter = makeAdapter(happyFetch(), null, '192.168.1.50:8080')
    const socket = await connectViaSocket(adapter)
    expect(socket.url).toBe('ws://192.168.1.50:8080/sockjs/websocket')
  })

  it('reads the webcam stream URL from settings and makes it local to the printer', async () => {
    const adapter = makeAdapter(happyFetch())
    await connectViaSocket(adapter)
    await flushMicrotasks()
    expect(adapter.status.cameraUrl).toBe('http://192.168.1.50/webcam/?action=stream')
  })

  it('falls back to the snapshot URL when there is no stream URL', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/login')) return fakeResponse({ name: 'local', session: 's' })
      if (url.endsWith('/api/settings')) return fakeResponse({ webcam: { snapshotUrl: '/snapshot.jpg' } })
      return fakeResponse({})
    })
    const adapter = makeAdapter(fetchMock)
    await connectViaSocket(adapter)
    await flushMicrotasks()
    expect(adapter.status.cameraUrl).toBe('http://192.168.1.50/snapshot.jpg')
  })

  it('still connects when the settings request fails or has no usable webcam URL', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/login')) return fakeResponse({ name: 'local', session: 's' })
      if (url.endsWith('/api/settings')) throw new Error('settings down')
      return fakeResponse({})
    })
    const adapter = makeAdapter(fetchMock)
    const socket = await connectViaSocket(adapter)
    await flushMicrotasks()
    expect(adapter.status.state).toBe('idle')
    expect(adapter.status.cameraUrl).toBeNull()
    expect(socket.sent[0]).toContain('auth')
  })
})

describe('OctoPrintAdapter socket status', () => {
  it('maps a current payload: flags, file path, percent progress, time left and newest temps', async () => {
    const adapter = makeAdapter(happyFetch())
    const socket = await connectViaSocket(adapter)
    socket.message({
      current: {
        state: { text: 'Printing', flags: { printing: true } },
        job: { file: { path: 'folder/part.gcode', name: 'part.gcode' } },
        progress: { completion: 60, printTimeLeft: 600 },
        temps: [
          { tool0: { actual: 199, target: 210 }, bed: { actual: 50, target: 60 } },
          { tool0: { actual: 209, target: 210 }, bed: { actual: 59, target: 60 } }
        ]
      }
    })
    expect(adapter.status).toEqual({
      state: 'printing',
      message: 'Printing',
      file: 'folder/part.gcode',
      progress: 0.6,
      timeLeft: 600,
      temps: [
        { id: 'nozzle', actual: 209, target: 210 },
        { id: 'bed', actual: 59, target: 60 }
      ],
      cameraUrl: adapter.status.cameraUrl
    })
    adapter.close()
  })

  it.each([
    [{ paused: true, printing: true, error: true }, 'paused'],
    [{ printing: true, error: true }, 'error'],
    [{ printing: true }, 'printing'],
    [{}, 'idle']
  ])('maps flags %j to %s', async (flags, want) => {
    const adapter = makeAdapter(happyFetch())
    const socket = await connectViaSocket(adapter)
    socket.message({ current: { state: { text: 'Whatever', flags }, progress: {} } })
    expect(adapter.status.state).toBe(want)
    adapter.close()
  })

  it('maps the Offline text to offline when no flag is set', async () => {
    const adapter = makeAdapter(happyFetch())
    const socket = await connectViaSocket(adapter)
    socket.message({ current: { state: { text: 'Offline', flags: {} }, progress: {} } })
    expect(adapter.status.state).toBe('offline')
    expect(adapter.status.message).toBe('Offline')
    adapter.close()
  })

  it('reads a history payload when there is no current payload', async () => {
    const adapter = makeAdapter(happyFetch())
    const socket = await connectViaSocket(adapter)
    socket.message({
      history: {
        state: { text: 'Paused', flags: { paused: true } },
        job: { file: { name: 'only-name.gcode' } },
        progress: { completion: 25, printTimeLeft: 90 },
        temps: { tool0: { actual: 100, target: 110 } }
      }
    })
    expect(adapter.status).toMatchObject({
      state: 'paused',
      file: 'only-name.gcode',
      progress: 0.25,
      timeLeft: 90,
      temps: [{ id: 'nozzle', actual: 100, target: 110 }]
    })
    adapter.close()
  })

  it('keeps the previous temps when a payload has none or an empty list', async () => {
    const adapter = makeAdapter(happyFetch())
    const socket = await connectViaSocket(adapter)
    socket.message({
      current: {
        state: { flags: { printing: true } },
        progress: { completion: 10 },
        temps: [{ tool0: { actual: 200, target: 210 }, bed: { actual: 60, target: 60 } }]
      }
    })
    const expected = adapter.status.temps
    socket.message({ current: { state: { flags: { printing: true } }, progress: { completion: 11 }, temps: [] } })
    expect(adapter.status.progress).toBe(0.11)
    expect(adapter.status.temps).toEqual(expected)
    socket.message({ current: { state: { flags: { printing: true } }, progress: { completion: 12 } } })
    expect(adapter.status.temps).toEqual(expected)
    adapter.close()
  })

  it('clamps completion, and nulls non-numeric completion and time left', async () => {
    const adapter = makeAdapter(happyFetch())
    const socket = await connectViaSocket(adapter)
    socket.message({ current: { state: { flags: { printing: true } }, progress: { completion: 140, printTimeLeft: 5 } } })
    expect(adapter.status.progress).toBe(1)
    socket.message({ current: { state: { flags: { printing: true } }, progress: { completion: 'half', printTimeLeft: 'later' } } })
    expect(adapter.status.progress).toBeNull()
    expect(adapter.status.timeLeft).toBeNull()
    adapter.close()
  })

  it('nulls a non-string state text and a missing file', async () => {
    const adapter = makeAdapter(happyFetch())
    const socket = await connectViaSocket(adapter)
    socket.message({ current: { state: { text: 42, flags: {} }, job: {}, progress: {} } })
    expect(adapter.status.message).toBeNull()
    expect(adapter.status.file).toBeNull()
    adapter.close()
  })

  it('ignores malformed JSON and payloads without current or history', async () => {
    const adapter = makeAdapter(happyFetch())
    const socket = await connectViaSocket(adapter)
    const before = { ...adapter.status }
    socket.message('{not json')
    socket.message({ event: { type: 'PrintStarted' } })
    socket.message({ current: null, history: null })
    expect(adapter.status).toEqual(before)
    adapter.close()
  })
})

describe('OctoPrintAdapter REST polling fallback', () => {
  const pollingFetch = (overrides: {
    loginStatus?: number
    jobBody?: unknown
    printerBody?: unknown
    failJob?: boolean
  } = {}) => vi.fn(async (url: string) => {
    if (url.endsWith('/api/settings')) return fakeResponse({ webcam: {} })
    if (url.endsWith('/api/login')) {
      return overrides.loginStatus
        ? fakeResponse({}, { ok: false, status: overrides.loginStatus })
        : fakeResponse({ name: 'local', session: 's' })
    }
    if (url.endsWith('/api/job')) {
      if (overrides.failJob) throw new Error('job down')
      return fakeResponse(overrides.jobBody ?? {
        job: { file: { path: 'folder/part.gcode', name: 'part.gcode' } },
        progress: { completion: 25, printTimeLeft: 900 }
      })
    }
    if (url.endsWith('/api/printer')) {
      return fakeResponse(overrides.printerBody ?? {
        state: { text: 'Printing', flags: { printing: true } },
        temperature: { tool0: { actual: 209, target: 210 }, bed: { actual: 59, target: 60 } }
      })
    }
    return fakeResponse({})
  })

  it('falls back to /api/job and /api/printer polling when the login fails', async () => {
    const fetchMock = pollingFetch({ loginStatus: 500 })
    const adapter = makeAdapter(fetchMock)
    await adapter.connect()
    expect(FakeWebSocket.instances).toHaveLength(0)
    expect(adapter.status).toMatchObject({
      state: 'printing',
      message: 'Printing',
      file: 'folder/part.gcode',
      progress: 0.25,
      timeLeft: 900,
      temps: [
        { id: 'nozzle', actual: 209, target: 210 },
        { id: 'bed', actual: 59, target: 60 }
      ]
    })
    const headers = new Headers(callsTo(fetchMock, '/api/job')[0][1].headers)
    expect(headers.get('X-Api-Key')).toBe('api-key-1')
    adapter.close()
  })

  it('maps paused and error flags from the polled printer state', async () => {
    for (const [flags, want] of [[{ paused: true }, 'paused'], [{ error: true }, 'error'], [{}, 'idle']] as const) {
      const adapter = makeAdapter(pollingFetch({ loginStatus: 403, printerBody: { state: { text: 'X', flags } } }))
      adapters.push(adapter)
      await adapter.connect()
      expect(adapter.status.state).toBe(want)
      adapter.close()
    }
  })

  it('goes offline but still resolves connect when polling fails', async () => {
    const adapter = makeAdapter(pollingFetch({ loginStatus: 500, failJob: true }))
    await expect(adapter.connect()).resolves.toBeUndefined()
    expect(adapter.status.state).toBe('offline')
    adapter.close()
  })

  it('re-polls every 3 seconds until closed', async () => {
    vi.useFakeTimers()
    const fetchMock = pollingFetch({ loginStatus: 500 })
    const adapter = makeAdapter(fetchMock)
    await adapter.connect()
    const pollsAfterConnect = callsTo(fetchMock, '/api/printer').length
    expect(pollsAfterConnect).toBeGreaterThan(0)
    await vi.advanceTimersByTimeAsync(3000)
    expect(callsTo(fetchMock, '/api/printer').length).toBeGreaterThan(pollsAfterConnect)
    const beforeClose = callsTo(fetchMock, '/api/printer').length
    adapter.close()
    await vi.advanceTimersByTimeAsync(9000)
    expect(callsTo(fetchMock, '/api/printer').length).toBe(beforeClose)
  })
})

describe('OctoPrintAdapter commands and files', () => {
  it.each([
    ['pause', { command: 'pause', action: 'pause' }],
    ['resume', { command: 'pause', action: 'resume' }],
    ['stop', { command: 'cancel' }]
  ] as const)('sends %s to /api/job with the API key', async (method, body) => {
    const fetchMock = vi.fn(async () => fakeResponse(null, { status: 204 }))
    const adapter = makeAdapter(fetchMock)
    await adapter[method]()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://192.168.1.50/api/job')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual(body)
    const headers = new Headers(init.headers)
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('X-Api-Key')).toBe('api-key-1')
    adapter.close()
  })

  it('propagates an HTTP error from a job command', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({}, { ok: false, status: 409 }))
    const adapter = makeAdapter(fetchMock)
    await expect(adapter.pause()).rejects.toThrow('HTTP 409')
  })

  it('lists local files recursively and maps date to modified', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({
      files: [
        { path: 'folder/a.gcode', name: 'a.gcode', size: 1234, date: 1700000000 },
        { path: 'b.gcode', name: 'b.gcode' }
      ]
    }))
    const adapter = makeAdapter(fetchMock)
    await expect(adapter.listFiles()).resolves.toEqual([
      { path: 'folder/a.gcode', name: 'a.gcode', size: 1234, modified: 1700000000 },
      { path: 'b.gcode', name: 'b.gcode', size: undefined, modified: undefined }
    ])
    expect(fetchMock.mock.calls[0][0]).toBe('http://192.168.1.50/api/files/local?recursive=true')
  })

  it('returns an empty list when the files answer has no files', async () => {
    const fetchMock = vi.fn(async () => fakeResponse(null, { status: 204 }))
    const adapter = makeAdapter(fetchMock)
    await expect(adapter.listFiles()).resolves.toEqual([])
  })

  it('prints a file by POSTing select+print to its URL-encoded path', async () => {
    const fetchMock = vi.fn(async () => fakeResponse(null, { status: 204 }))
    const adapter = makeAdapter(fetchMock)
    await adapter.printFile('my folder/a#b.gcode')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://192.168.1.50/api/files/local/my%20folder/a%23b.gcode')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ command: 'select', print: true })
  })

  it('uploads a file as multipart form data, with print=true only when asked', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({ done: true }))
    const adapter = makeAdapter(fetchMock)
    const file = new File(['G28\n'], 'part.gcode')
    await adapter.upload(file, 'part.gcode', true)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://192.168.1.50/api/files/local')
    expect(init.method).toBe('POST')
    expect(init.cache).toBe('no-store')
    expect(init.headers).toEqual({ 'X-Api-Key': 'api-key-1' })
    const form = init.body as FormData
    expect((form.get('file') as File).name).toBe('part.gcode')
    expect(form.get('print')).toBe('true')

    fetchMock.mockClear()
    await adapter.upload(file, 'part.gcode', false)
    const form2 = fetchMock.mock.calls[0][1].body as FormData
    expect(form2.get('print')).toBeNull()
  })

  it('omits the API key header on upload when there are no credentials', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({}))
    const adapter = makeAdapter(fetchMock, null)
    await adapter.upload(new File(['x'], 'a.gcode'), 'a.gcode', false)
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined()
  })

  it('throws HTTP <status> on a failed upload', async () => {
    const fetchMock = vi.fn(async () => fakeResponse({}, { ok: false, status: 413 }))
    const adapter = makeAdapter(fetchMock)
    await expect(adapter.upload(new File(['x'], 'a.gcode'), 'a.gcode', false)).rejects.toThrow('HTTP 413')
  })
})
